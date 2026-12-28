import { describe, expect, it, vi } from 'vitest';
import fastify from 'fastify';
import { parseConfig } from '@maevelle/config';
import type { DatabaseClient } from '@maevelle/database';
import * as notifications from '@maevelle/database/notifications';
import * as platform from '@maevelle/database/platform';
import * as settings from '@maevelle/database/settings';
import type { createAuth } from '../auth/auth.js';
import { registerNotificationRoutes } from './notifications.js';

const testConfig = parseConfig({
  DATABASE_URL: 'postgres://user:pass@127.0.0.1:5432/maevelle_test',
  BETTER_AUTH_SECRET: 's'.repeat(32),
  AUTH_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
  AUTH_BASE_URL: 'https://api.maevelle.bd',
  STOREFRONT_BASE_URL: 'https://maevelle.bd',
  EMAIL_REPLY_TO: 'support@maevelle.bd',
  EMAIL_UNSUBSCRIBE_BASE_URL: 'https://api.maevelle.bd',
});

describe('admin email preview QA metadata', () => {
  it('attaches category, preheader, size, and RFC 8058 preview headers accurately', async () => {
    const authMock = {
      api: {
        getSession: vi.fn().mockResolvedValue({ user: { id: 'user-1' } }),
      },
    } as unknown as ReturnType<typeof createAuth>;
    const adminCtxSpy = vi.spyOn(platform, 'findActiveAdminContext').mockResolvedValue({
      organizationId: '11111111-1111-4111-8111-111111111111',
      membershipId: 'membership-1',
      membershipType: 'OWNER',
      accessVersion: 1,
      capabilities: ['notifications.view'],
      scopes: [],
    });
    const versionSpy = vi.spyOn(notifications, 'securityEmailVersion').mockResolvedValue({
      id: null,
      version: 1,
      copy: {
        subject: 'Share your Maevelle review',
        heading: 'Share your experience',
        message: 'Tell us what you think.',
        cta: 'Write a review',
      },
    });
    const emailSettingsSpy = vi.spyOn(settings, 'resolveEmailSettings').mockResolvedValue({
      settings: {
        enabled: true,
        provider: 'resend',
        fromName: 'Maevelle',
        fromAddress: 'orders@maevelle.bd',
        replyTo: 'support@maevelle.bd',
        testRecipientOverride: null,
        allowedTestRecipients: [],
      },
      readiness: {
        provider: 'resend',
        environment: 'production',
        enabled: true,
        effectiveEnabled: true,
        providerConfigured: true,
        webhookConfigured: true,
        status: 'ready',
        reasons: [],
      },
    });
    const storefrontSettingsSpy = vi.spyOn(settings, 'resolveStorefrontSettings').mockResolvedValue({
      publicBaseUrl: 'https://maevelle.bd',
      storeName: 'Maevelle',
      supportEmail: 'support@maevelle.bd',
      supportPhone: '',
    });
    const senderSpy = vi.spyOn(settings, 'resolveOrganizationEmailSender').mockResolvedValue({
      senderFrom: 'Maevelle <orders@maevelle.bd>',
      replyTo: 'support@maevelle.bd',
    });

    const app = fastify();
    registerNotificationRoutes(
      app,
      { db: {} as DatabaseClient['db'] } as DatabaseClient,
      authMock,
      testConfig,
    );

    const reviewRes = await app.inject({
      method: 'POST',
      url: '/admin/email/templates/REVIEW_REQUEST/preview',
      payload: {},
    });
    expect(reviewRes.statusCode, reviewRes.body).toBe(200);
    const reviewBody = reviewRes.json().data;
    expect(reviewBody.html).toContain('<!DOCTYPE html>');
    expect(reviewBody.qa).toMatchObject({
      category: 'review',
      unsubscribeEligible: true,
      gmailClipLimitBytes: 104_448,
    });
    expect(reviewBody.qa.preheader).toBeTruthy();
    expect(reviewBody.qa.htmlByteLength).toBeGreaterThan(1000);
    expect(reviewBody.qa.headersPreview['List-Unsubscribe-Post']).toBe(
      'List-Unsubscribe=One-Click',
    );
    expect(reviewBody.qa.headersPreview['List-Unsubscribe']).toContain(
      'https://api.maevelle.bd/public/email/unsubscribe',
    );

    const securityRes = await app.inject({
      method: 'POST',
      url: '/admin/email/templates/SHOPPER_PASSWORD_RESET/preview',
      payload: {},
    });
    expect(securityRes.statusCode, securityRes.body).toBe(200);
    const securityBody = securityRes.json().data;
    expect(securityBody.qa).toMatchObject({
      category: 'security',
      unsubscribeEligible: false,
      headersPreview: {},
    });

    adminCtxSpy.mockRestore();
    versionSpy.mockRestore();
    emailSettingsSpy.mockRestore();
    storefrontSettingsSpy.mockRestore();
    senderSpy.mockRestore();
    await app.close();
  });
});
