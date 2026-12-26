import { describe, expect, it } from 'vitest';

import { ConfigurationError, parseConfig } from './index.js';

const validEnvironment = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://maevelle_dev:development-password@localhost:5434/maevelle_dev',
  TEST_DATABASE_URL: 'postgresql://maevelle_dev:development-password@localhost:5434/maevelle_test',
  BETTER_AUTH_SECRET: 'development-only-test-secret-at-least-32-chars',
  AUTH_ENCRYPTION_KEY: 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=',
};

describe('parseConfig', () => {
  it('accepts only one literal IP for the optional trusted API gateway', () => {
    expect(parseConfig(validEnvironment).apiTrustedGatewayIp).toBeUndefined();
    expect(
      parseConfig({ ...validEnvironment, API_TRUSTED_GATEWAY_IP: '2001:db8::1' }).apiTrustedGatewayIp,
    ).toBe('2001:db8::1');
    for (const value of ['private_ranges', '192.0.2.0/24', '192.0.2.1,192.0.2.2', 'fe80::1%eth0'])
      expect(() => parseConfig({ ...validEnvironment, API_TRUSTED_GATEWAY_IP: value }))
        .toThrow('API_TRUSTED_GATEWAY_IP must be one literal IP address.');
  });
  it('parses valid runtime configuration with safe defaults', () => {
    const config = parseConfig(validEnvironment);

    expect(config).toMatchObject({
      nodeEnv: 'development',
      databaseUrl: validEnvironment.DATABASE_URL,
      testDatabaseUrl: validEnvironment.TEST_DATABASE_URL,
      databasePoolMax: 10,
      apiHost: '127.0.0.1',
      apiPort: 3000,
      logLevel: 'info',
      authTotpIssuer: 'Maevelle',
      authTotpChallengeSeconds: 600,
      authTotpMaxFailedAttempts: 10,
      authTotpLockSeconds: 900,
      storefrontOrganizationCode: 'maevelle',
      emailEnabled: false,
      emailProvider: 'local',
      emailReplyTo: 'support@example.invalid',
      emailResendMaxRequestsPerSecond: 2,
      smsEnabled: false,
      smsProvider: 'none',
      smsTestMode: true,
    });
  });

  it('rejects a production test-recipient override', () => {
    expect(() =>
      parseConfig({
        ...validEnvironment,
        NODE_ENV: 'production',
        EMAIL_ENVIRONMENT: 'production',
        EMAIL_TEST_RECIPIENT_OVERRIDE: 'developer@example.test',
        EMAIL_ALLOWED_TEST_RECIPIENTS: 'developer@example.test',
      }),
    ).toThrow(/EMAIL_TEST_RECIPIENT_OVERRIDE/);
  });

  it('requires Resend secrets when production sending is enabled', () => {
    expect(() =>
      parseConfig({
        ...validEnvironment,
        NODE_ENV: 'production',
        EMAIL_ENVIRONMENT: 'production',
        EMAIL_ENABLED: 'true',
        EMAIL_PROVIDER: 'resend',
        EMAIL_FROM_ADDRESS: 'orders@maevelle.example',
      }),
    ).toThrow(/RESEND_API_KEY/);
  });

  it('rejects .invalid EMAIL_REPLY_TO when production Resend email is enabled', () => {
    expect(() =>
      parseConfig({
        ...validEnvironment,
        NODE_ENV: 'production',
        EMAIL_ENVIRONMENT: 'production',
        EMAIL_ENABLED: 'true',
        EMAIL_PROVIDER: 'resend',
        RESEND_API_KEY: 're_test_key',
        RESEND_WEBHOOK_SECRET: 'whsec_test',
        EMAIL_FROM_ADDRESS: 'orders@maevelle.example',
      }),
    ).toThrow(/EMAIL_REPLY_TO/);
  });

  it('parses EMAIL_RESEND_MAX_REQUESTS_PER_SECOND within bounds', () => {
    const config = parseConfig({
      ...validEnvironment,
      EMAIL_RESEND_MAX_REQUESTS_PER_SECOND: '5',
    });
    expect(config.emailResendMaxRequestsPerSecond).toBe(5);
    expect(() =>
      parseConfig({
        ...validEnvironment,
        EMAIL_RESEND_MAX_REQUESTS_PER_SECOND: '500',
      }),
    ).toThrow(/EMAIL_RESEND_MAX_REQUESTS_PER_SECOND/);
  });

  it('rejects unsafe production SMS test configuration', () => {
    expect(() =>
      parseConfig({
        ...validEnvironment,
        NODE_ENV: 'production',
        SMS_ENVIRONMENT: 'production',
        SMS_TEST_MODE: 'true',
      }),
    ).toThrow(/SMS_TEST_MODE/);
  });

  it('requires an SMS provider when sending is enabled', () => {
    expect(() =>
      parseConfig({ ...validEnvironment, SMS_ENABLED: 'true', SMS_PROVIDER: 'none' }),
    ).toThrow(/SMS_PROVIDER/);
  });

  it('selects the distinct test database when NODE_ENV is test', () => {
    const config = parseConfig({ ...validEnvironment, NODE_ENV: 'test' });

    expect(config.databaseUrl).toBe(validEnvironment.TEST_DATABASE_URL);
  });

  it('rejects unsafe authenticator challenge and lockout configuration', () => {
    expect(() => parseConfig({ ...validEnvironment, AUTH_TOTP_CHALLENGE_SECONDS: '60' })).toThrow(
      /AUTH_TOTP_CHALLENGE_SECONDS/,
    );
    expect(() => parseConfig({ ...validEnvironment, AUTH_TOTP_MAX_FAILED_ATTEMPTS: '2' })).toThrow(
      /AUTH_TOTP_MAX_FAILED_ATTEMPTS/,
    );
    expect(() => parseConfig({ ...validEnvironment, AUTH_TOTP_LOCK_SECONDS: '30' })).toThrow(
      /AUTH_TOTP_LOCK_SECONDS/,
    );
    expect(() => parseConfig({ ...validEnvironment, AUTH_TOTP_ISSUER: 'x'.repeat(65) })).toThrow(
      /AUTH_TOTP_ISSUER/,
    );
  });

  it('fails closed when a required database URL is absent', () => {
    expect(() => parseConfig({ NODE_ENV: 'development' })).toThrow(ConfigurationError);
  });

  it('does not expose invalid secret values in configuration errors', () => {
    const secret = 'this-must-never-appear-in-an-error';

    try {
      parseConfig({
        ...validEnvironment,
        DATABASE_URL: `mysql://user:${secret}@localhost/maevelle`,
      });
      throw new Error('Expected configuration parsing to fail.');
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigurationError);
      expect((error as Error).message).not.toContain(secret);
      expect((error as Error).message).toContain('DATABASE_URL');
    }
  });

  it('populates storefrontInternalApiUrl with fallback when omitted', () => {
    const config = parseConfig(validEnvironment);
    expect(config.storefrontInternalApiUrl).toBe('http://127.0.0.1:3002');
  });

  it('boots cleanly with Category A deployment variables only without requiring business settings', () => {
    const minimalCategoryAEnv = {
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://maevelle_dev:dev@localhost:5434/maevelle_dev',
      BETTER_AUTH_SECRET: 'k'.repeat(32),
      AUTH_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
    };

    const config = parseConfig(minimalCategoryAEnv);
    expect(config.databaseUrl).toBe(minimalCategoryAEnv.DATABASE_URL);
    expect(config.emailEnabled).toBe(false); // safe deployment-wide default
    expect(config.mediaMaxUploadBytes).toBe(10 * 1024 * 1024);
    expect(config.mediaUploadExpirySeconds).toBe(900);
  });

  it('requires complete Meta configuration and keeps it optional by default', () => {
    expect(parseConfig(validEnvironment).metaAppId).toBeUndefined();
    expect(() => parseConfig({ ...validEnvironment, META_APP_ID: '123' })).toThrow(
      /must be configured together/,
    );
    const configured = parseConfig({
      ...validEnvironment,
      META_APP_ID: '123',
      META_APP_SECRET: 'a-secure-meta-app-secret',
      META_GRAPH_API_VERSION: 'v26.0',
      META_WEBHOOK_VERIFY_TOKEN: 'a-long-random-webhook-token',
      META_OAUTH_CALLBACK_URL:
        'https://admin.example.test/integrations/messaging/facebook/oauth/callback',
    });
    expect(configured.metaOAuthScopes).toContain('pages_messaging');
  });

  it('requires complete isolated Instagram configuration', () => {
    expect(parseConfig(validEnvironment).instagramAppId).toBeUndefined();
    expect(() => parseConfig({ ...validEnvironment, INSTAGRAM_APP_ID: '123' })).toThrow(
      /INSTAGRAM_APP_ID.*must be configured together/,
    );
    const configured = parseConfig({
      ...validEnvironment,
      INSTAGRAM_APP_ID: 'instagram-app',
      INSTAGRAM_APP_SECRET: 'a-secure-instagram-app-secret',
      INSTAGRAM_GRAPH_API_VERSION: 'v26.0',
      INSTAGRAM_WEBHOOK_VERIFY_TOKEN: 'a-long-random-instagram-webhook-token',
      INSTAGRAM_OAUTH_CALLBACK_URL:
        'https://admin.example.test/integrations/messaging/instagram/oauth/callback',
    });
    expect(configured.instagramOAuthScopes).toEqual([
      'pages_show_list',
      'pages_manage_metadata',
      'instagram_basic',
      'instagram_manage_messages',
    ]);
  });
});

describe('Wishlist recovery key configuration', () => {
  it('keeps legacy writes by default and accepts an independent active ring with legacy reads', () => {
    expect(parseConfig(validEnvironment).wishlistShareRecovery).toBeUndefined();
    const roots = { 'share-2026': Buffer.alloc(32, 31).toString('base64') };
    expect(
      parseConfig({
        ...validEnvironment,
        WISHLIST_SHARE_ACTIVE_KEY_ID: 'share-2026',
        WISHLIST_SHARE_KEYS: JSON.stringify(roots),
      }).wishlistShareRecovery,
    ).toEqual({ activeId: 'share-2026', roots, readLegacy: true, writeLegacy: false });
  });
  it('rejects partial/malformed configuration without leaking the submitted keys', () => {
    for (const extra of [
      { WISHLIST_SHARE_ACTIVE_KEY_ID: 'missing' },
      { WISHLIST_SHARE_KEYS: 'private-invalid-key-material' },
      { WISHLIST_SHARE_READ_LEGACY: 'false' },
      {
        WISHLIST_SHARE_ACTIVE_KEY_ID: 'legacy',
        WISHLIST_SHARE_KEYS: JSON.stringify({ legacy: validEnvironment.AUTH_ENCRYPTION_KEY }),
      },
    ])
      expect(() => parseConfig({ ...validEnvironment, ...extra })).toThrow();
  });
});
