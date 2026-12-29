import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { RuntimeConfig } from '@maevelle/config';
import { createDatabase, sql, type DatabaseClient } from '@maevelle/database';
import { runMigrations } from '@maevelle/database/migrate';
import { createOrganization } from '@maevelle/database/platform';
import { renderShopperAuthEmail } from '@maevelle/database/notifications';
import { buildApi } from './app.js';
import { createAuth } from './auth/auth.js';
import type { ShopperAuthEmail } from './auth/shopper-auth.js';

const testUrl = process.env.TEST_DATABASE_URL;
const databaseName = `maevelle_otp_funnel_${crypto.randomUUID().replaceAll('-', '')}`;
let admin: DatabaseClient;
let database: DatabaseClient;
let app: FastifyInstance;
let organizationId: string;
let adminCookie: string;
const origin = 'http://localhost:3001';
const mailbox: ShopperAuthEmail[] = [];

function buildConfig(databaseUrl: string): RuntimeConfig {
  return {
    nodeEnv: 'test',
    databaseUrl,
    testDatabaseUrl: databaseUrl,
    databasePoolMax: 6,
    apiHost: '127.0.0.1',
    apiPort: 3000,
    logLevel: 'error',
    workerHeartbeatIntervalMs: 30_000,
    betterAuthSecret: 'test-only-otp-funnel-secret-with-adequate-length-123',
    authEncryptionKey: 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=',
    authBaseUrl: 'http://localhost:3000',
    authTrustedOrigins: [origin],
    authTotpIssuer: 'Maevelle',
    authTotpChallengeSeconds: 600,
    authTotpMaxFailedAttempts: 10,
    authTotpLockSeconds: 900,
    mediaStorageProvider: 'local',
    mediaStoragePath: 'var/test-otp-media',
    mediaStorageRegion: 'auto',
    mediaPrivateBucket: 'private',
    mediaPublicBucket: 'public',
    mediaStorageForcePathStyle: true,
    mediaMaxUploadBytes: 10 * 1024 * 1024,
    mediaUploadExpirySeconds: 900,
    storefrontOrganizationCode: 'maevelle',
    storefrontBaseUrl: origin,
    storefrontInternalApiUrl: 'http://localhost:3000',
    emailEnabled: false,
    emailProvider: 'local',
    emailEnvironment: 'test',
    emailFromName: 'Maevelle',
    emailFromAddress: 'test@example.test',
    emailReplyTo: 'support@example.test',
    emailAllowedTestRecipients: [],
    emailResendMaxRequestsPerSecond: 2,
    smsEnabled: false,
    smsProvider: 'none',
    smsEnvironment: 'test',
    smsTestMode: true,
    smsAllowedTestRecipients: [],
    smsSenderType: 'PROVIDER_DEFAULT',
    smsMaxPerTick: 20,
    metaOAuthScopes: [],
    metaRequestTimeoutMs: 10_000,
  };
}

function extractCookie(response: { headers: Record<string, unknown> }, prefix: string): string {
  const value = response.headers['set-cookie'];
  const rows = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
  const pair = rows
    .map((row) => String(row).split(';', 1)[0] ?? '')
    .find((row) => row.includes(prefix));
  if (!pair) throw new Error(`Missing ${prefix} cookie`);
  return pair;
}

async function post(path: string, body: object, userAgent?: string, remoteAddress?: string) {
  return app.inject({
    method: 'POST',
    url: path,
    ...(remoteAddress ? { remoteAddress } : {}),
    headers: {
      origin,
      'content-type': 'application/json',
      ...(userAgent ? { 'user-agent': userAgent } : {}),
    },
    payload: body,
  });
}

function toBengaliDigits(code: string): string {
  const map = '০১২৩৪৫৬৭৮৯';
  return code.replace(/\d/g, (digit) => map[Number(digit)]!);
}

beforeAll(async () => {
  if (!testUrl || new URL(testUrl).pathname !== '/maevelle_test') {
    throw new Error('The isolated maevelle_test URL is required.');
  }
  const adminUrl = new URL(testUrl);
  adminUrl.pathname = '/postgres';
  admin = createDatabase({ connectionString: adminUrl.toString(), maxConnections: 1 });
  await sql.raw(`create database "${databaseName}"`).execute(admin.db);
  const url = new URL(testUrl);
  url.pathname = `/${databaseName}`;
  database = createDatabase({ connectionString: url.toString(), maxConnections: 6 });
  await runMigrations(database.db);
  organizationId = (
    await createOrganization(database.db, {
      code: 'maevelle',
      displayName: 'Maevelle',
      timezone: 'Asia/Dhaka',
      defaultLocale: 'en',
      defaultCurrency: 'BDT',
    })
  ).id;
  app = buildApi({
    database,
    config: buildConfig(url.toString()),
    logger: false,
    shopperAuthEmailSender: async (message) => {
      mailbox.push(message);
    },
  });
  await app.ready();

  const staffEmail = `staff-${crypto.randomUUID()}@example.test`;
  const staffPassword = 'staff-password-long-enough-123';
  const staff = await createAuth(buildConfig(url.toString()), database, true).api.signUpEmail({
    body: { email: staffEmail, password: staffPassword, name: 'Ops Reviewer' },
  });
  const membership = (
    await sql<{ id: string }>`
      insert into iam.organization_memberships
        (organization_id,user_id,membership_type,status,display_name,activated_at)
      values (${organizationId},${staff.user?.id}::uuid,'STANDARD','ACTIVE','Ops Reviewer',now())
      returning id::text
    `.execute(database.db)
  ).rows[0]!;
  await sql`
    insert into iam.membership_capability_grants(membership_id,capability_code)
    values
      (${membership.id}::uuid,'customers.view'),
      (${membership.id}::uuid,'customers.shopper.security.view'),
      (${membership.id}::uuid,'analytics.view')
  `.execute(database.db);
  const login = await post('/auth/sign-in/email', { email: staffEmail, password: staffPassword });
  expect(login.statusCode).toBe(200);
  adminCookie = extractCookie(login, 'better-auth.session_token');
});

afterAll(async () => {
  await app?.close();
  await database?.close();
  if (admin) {
    await sql.raw(`drop database if exists "${databaseName}"`).execute(admin.db);
    await admin.close();
  }
});

describe('shopper OTP verification, security notices, bounce visibility, and auth funnel', () => {
  it('enforces 5-attempt OTP lockout, accepts Bengali digits after resend, records funnel & new-device alerts, and surfaces bounces', async () => {
    const shopperEmail = `otp-${crypto.randomUUID()}@example.test`;
    const password = 'correct-horse-battery-staple-999';

    // Post-checkout signup generates a 6-digit OTP alongside the fallback link.
    const signup = await post(
      '/shopper-auth/sign-up/email',
      { name: 'Rima Akter', email: shopperEmail, password, source: 'POST_CHECKOUT' },
      'Mozilla/5.0 (Linux; Android 14) Chrome/126.0 Mobile Safari/537.36',
      '10.10.10.1',
    );
    expect(signup.statusCode).toBe(200);
    const firstCode = mailbox.at(-1)!.verificationCode!;
    expect(firstCode).toMatch(/^\d{6}$/);

    // 4 wrong attempts return remaining count; 5th locks the code.
    const wrongCode = firstCode === '000000' ? '111111' : '000000';
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const res = await post('/shopper-auth/verify-email-code', {
        email: shopperEmail,
        code: wrongCode,
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('INVALID_CODE');
      expect(res.json().error.details.attemptsRemaining).toBe(5 - attempt);
    }
    const locked = await post('/shopper-auth/verify-email-code', {
      email: shopperEmail,
      code: wrongCode,
    });
    expect(locked.statusCode).toBe(429);
    expect(locked.json().error.code).toBe('CODE_LOCKED');

    // Resend issues a fresh code; verify using Bengali digits.
    const resend = await post('/shopper-auth/send-verification-email', { email: shopperEmail });
    expect(resend.statusCode).toBe(200);
    const freshCode = mailbox.at(-1)!.verificationCode!;
    expect(freshCode).toMatch(/^\d{6}$/);
    const verified = await post('/shopper-auth/verify-email-code', {
      email: shopperEmail,
      code: toBengaliDigits(freshCode),
    });
    expect(verified.statusCode).toBe(200);
    expect(verified.json()).toEqual({ data: { success: true } });

    // Repeating returns alreadyVerified without error.
    const repeatVerify = await post('/shopper-auth/verify-email-code', {
      email: shopperEmail,
      code: freshCode,
    });
    expect(repeatVerify.statusCode).toBe(200);
    expect(repeatVerify.json()).toEqual({ data: { success: true, alreadyVerified: true } });

    // First sign-in records FIRST_SIGN_IN without sending a noisy new-device alert.
    const firstLogin = await post(
      '/shopper-auth/sign-in/email',
      { email: shopperEmail, password },
      'Mozilla/5.0 (Linux; Android 14) Chrome/126.0 Mobile Safari/537.36',
      '10.10.10.1',
    );
    expect(firstLogin.statusCode).toBe(200);

    // Same device again does not trigger a new-device notice.
    const sameDeviceLogin = await post(
      '/shopper-auth/sign-in/email',
      { email: shopperEmail, password },
      'Mozilla/5.0 (Linux; Android 14) Chrome/126.0 Mobile Safari/537.36',
      '10.10.10.1',
    );
    expect(sameDeviceLogin.statusCode).toBe(200);

    // Different browser/OS triggers a deduplicated new-device security notice email.
    const newDeviceLogin = await post(
      '/shopper-auth/sign-in/email',
      { email: shopperEmail, password },
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605.1.15',
      '10.20.30.4',
    );
    expect(newDeviceLogin.statusCode).toBe(200);

    // Give fire-and-forget security notice & funnel writes a brief tick.
    await new Promise((resolve) => setTimeout(resolve, 150));

    const userRow = (
      await sql<{ id: string }>`
        select id::text from iam.shopper_login_users where email_normalized = ${shopperEmail}
      `.execute(database.db)
    ).rows[0]!;
    const notices = (
      await sql<{ notification_type: string }>`
        select notification_type from notifications.notifications
        where organization_id = ${organizationId}::uuid
          and source_domain = 'shopper_auth'
          and source_id = ${userRow.id}::uuid
      `.execute(database.db)
    ).rows;
    expect(notices.map((row) => row.notification_type)).toContain(
      'SHOPPER_NEW_DEVICE_SIGN_IN_NOTICE',
    );
    expect(
      notices.filter((row) => row.notification_type === 'SHOPPER_NEW_DEVICE_SIGN_IN_NOTICE'),
    ).toHaveLength(1);

    // Simulate a bounced notification and verify Admin listing surfaces latestEmailIssue.
    await sql`
      insert into notifications.notifications(
        organization_id,notification_type,recipient_type,channel,template_key,template_version,
        rendered_subject,rendered_body,intended_recipient,category,priority,status,
        trigger_type,idempotency_key,queued_at,source_domain,source_id,failure_code
      ) values (
        ${organizationId}::uuid,'SHOPPER_ACCOUNT_VERIFICATION','CUSTOMER','EMAIL',
        'shopper-account-verification',1,'Your Maevelle verification code','Test',
        ${shopperEmail},'SECURITY','HIGH','BOUNCED','AUTOMATIC',
        ${`bounce-test-${crypto.randomUUID()}`},now(),'shopper_auth',${userRow.id}::uuid,
        'HARD_BOUNCE'
      )
    `.execute(database.db);
    const adminList = await app.inject({
      method: 'GET',
      url: '/admin/shopper-accounts?queue=EMAIL_FAILURE',
      headers: { cookie: adminCookie },
    });
    expect(adminList.statusCode, adminList.body).toBe(200);
    const flagged = adminList
      .json()
      .data.items.find((item: { id: string }) => item.id === userRow.id);
    expect(flagged.latestEmailIssue).toMatchObject({
      status: 'BOUNCED',
      failureCode: 'HARD_BOUNCE',
    });

    // Verify aggregate auth funnel metrics contain counts with zero PII.
    const funnel = await app.inject({
      method: 'GET',
      url: '/admin/shopper-accounts/funnel?days=30',
      headers: { cookie: adminCookie },
    });
    expect(funnel.statusCode, funnel.body).toBe(200);
    expect(funnel.json().data).toMatchObject({
      days: 30,
      signupsCreated: 1,
      postCheckoutSignups: 1,
      verificationSent: 1,
      verificationResent: 1,
      verifiedByOtp: 1,
      verifiedTotal: 1,
      firstSignIns: 1,
      verificationRatePercent: 100,
    });
    expect(JSON.stringify(funnel.json())).not.toContain(shopperEmail);

    // Verify rendered OTP email stays crisp, has plain-text parity, and stays well under Gmail 102 KB cap.
    const otpDoc = renderShopperAuthEmail(
      'SHOPPER_ACCOUNT_VERIFICATION',
      'https://maevelle.bd/api/shopper-auth/verify-email?token=abc',
      undefined,
      {
        verificationCode: freshCode,
        storefrontUrl: 'https://maevelle.bd',
        supportEmail: 'support@maevelle.bd',
      },
    );
    expect(otpDoc.html).toContain(freshCode);
    expect(otpDoc.text).toContain(freshCode);
    expect(Buffer.byteLength(otpDoc.html, 'utf8')).toBeLessThan(55_000);
  });
});
