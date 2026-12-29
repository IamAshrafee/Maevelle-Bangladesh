import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RuntimeConfig } from '@maevelle/config';
import { checkoutDeliveryAreas } from '@maevelle/contracts';
import { createDatabase, sql, type DatabaseClient } from '@maevelle/database';
import { runMigrations } from '@maevelle/database/migrate';
import { createOrganization } from '@maevelle/database/platform';
import {
  deliverPendingEmails,
  getEmailNotification,
  type EmailDeliveryRequest,
} from '@maevelle/database/notifications';
import { createShopperAuthEmailSender } from './auth/shopper-email.js';
import { anonymizeCustomer } from '@maevelle/database/customers';
import { createShare } from '@maevelle/database/wishlist-share-lifecycle';
import type { FastifyInstance } from 'fastify';
import { createAuth } from './auth/auth.js';
import { buildApi } from './app.js';
import type { ShopperAuthEmail } from './auth/shopper-auth.js';

const testUrl = process.env.TEST_DATABASE_URL;
const databaseName = `maevelle_shopper_${crypto.randomUUID().replaceAll('-', '')}`;
let admin: DatabaseClient;
let database: DatabaseClient;
let app: FastifyInstance;
let organizationId: string;
const mailbox: ShopperAuthEmail[] = [];
const email = `shopper-${crypto.randomUUID()}@example.test`;
const password = 'correct-horse-battery-staple-123';
const newPassword = 'new-correct-horse-battery-staple-456';
const staffPassword = 'staff-credential-stays-independent-789';
const origin = 'http://localhost:3001';
let customerId: string;
let shopperUserId: string;
let accountShareId: string;

function config(databaseUrl: string, versionedRecovery = false): RuntimeConfig {
  return {
    nodeEnv: 'test',
    databaseUrl,
    testDatabaseUrl: databaseUrl,
    databasePoolMax: 6,
    apiHost: '127.0.0.1',
    apiPort: 3000,
    logLevel: 'error',
    workerHeartbeatIntervalMs: 30_000,
    betterAuthSecret: 'test-only-better-auth-secret-that-is-long-enough',
    authEncryptionKey: 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=',
    ...(versionedRecovery
      ? {
          wishlistShareRecovery: {
            activeId: 'synthetic-2026',
            roots: { 'synthetic-2026': Buffer.alloc(32, 39).toString('base64') },
            readLegacy: true,
          },
        }
      : {}),
    authBaseUrl: 'http://localhost:3000',
    authTrustedOrigins: [origin],
    authTotpIssuer: 'Maevelle',
    authTotpChallengeSeconds: 600,
    authTotpMaxFailedAttempts: 10,
    authTotpLockSeconds: 900,
    mediaStorageProvider: 'local',
    mediaStoragePath: 'var/test-shopper-media',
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
    emailReplyTo: 'test@example.test',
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

function cookie(response: { headers: Record<string, unknown> }, prefix: string): string {
  const value = response.headers['set-cookie'];
  const rows = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
  const pair = rows
    .map((row) => String(row).split(';', 1)[0] ?? '')
    .find((row) => row.includes(prefix));
  if (!pair) throw new Error(`Missing ${prefix} cookie`);
  return pair;
}

async function post(
  path: string,
  body: object,
  cookieValue?: string,
  requestOrigin = origin,
  remoteAddress?: string,
) {
  return app.inject({
    method: 'POST',
    url: path,
    ...(remoteAddress ? { remoteAddress } : {}),
    headers: {
      origin: requestOrigin,
      'content-type': 'application/json',
      ...(cookieValue ? { cookie: cookieValue } : {}),
    },
    payload: body,
  });
}

beforeAll(async () => {
  if (!testUrl || new URL(testUrl).pathname !== '/maevelle_test')
    throw new Error('The isolated maevelle_test URL is required.');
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
    config: config(url.toString(), true),
    logger: false,
    shopperAuthEmailSender: async (message) => {
      mailbox.push(message);
    },
  });
  await app.ready();
});

afterAll(async () => {
  await app?.close();
  await database?.close();
  if (admin) {
    await sql.raw(`drop database if exists "${databaseName}"`).execute(admin.db);
    await admin.close();
  }
});

describe('shopper realm and private Wishlist', () => {
  it('enforces a resend cooldown and real remaining TTL on repeated verification-email requests', async () => {
    const first = await post('/shopper-auth/send-verification-email', {
      email: 'unknown-shopper@example.test',
    });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ data: { accepted: true, cooldownSeconds: 60 } });
    const immediateRepeat = await post('/shopper-auth/send-verification-email', {
      email: 'unknown-shopper@example.test',
    });
    expect(immediateRepeat.statusCode).toBe(429);
    const retryAfter = Number(immediateRepeat.headers['retry-after']);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);
  });

  it('requires verification, isolates Admin cookies, ignores CRM matches and protects writes', async () => {
    const crm = await sql<{ id: string }>`
      insert into customers.customers (organization_id,customer_number,display_name)
      values (${organizationId},'PREEXISTING','Unclaimed contact') returning id::text
    `.execute(database.db);
    await sql`insert into customers.customer_emails
      (organization_id,customer_id,raw_value,normalized_value,is_primary)
      values (${organizationId},${crm.rows[0]!.id}::uuid,${email},${email.toLowerCase()},true)`.execute(
      database.db,
    );

    const registration = await post('/shopper-auth/sign-up/email', {
      name: 'Shopper',
      email,
      password,
      callbackURL: `${origin}/account?verified=1`,
    });
    expect(registration.statusCode).toBe(200);
    expect(mailbox).toHaveLength(1);
    const beforeVerification = await post('/shopper-auth/sign-in/email', { email, password });
    expect(beforeVerification.statusCode).toBe(403);
    const verificationUrl = new URL(mailbox[0]!.text.match(/https?:\/\/\S+/)![0]);
    const landing = await app.inject({
      method: 'GET',
      url: `${verificationUrl.pathname}${verificationUrl.search}`,
    });
    expect(landing.statusCode).toBe(303);
    const landingUrl = new URL(landing.headers.location!);
    expect(landingUrl.pathname).toBe('/account/verify');
    expect(landingUrl.searchParams.has('token')).toBe(false);
    expect((await post('/shopper-auth/sign-in/email', { email, password })).statusCode).toBe(403);
    const linkCookie = cookie(landing, 'maevelle-shopper-verify-link');
    expect(
      (await post('/shopper-auth/verify-email', { request: crypto.randomUUID() }, linkCookie))
        .statusCode,
    ).toBe(400);
    const verified = await post(
      '/shopper-auth/verify-email',
      { request: landingUrl.searchParams.get('request') },
      linkCookie,
    );
    expect(verified.statusCode).toBe(200);

    const staff = await createAuth(config('unused'), database, true).api.signUpEmail({
      body: { email, password: staffPassword, name: 'Staff' },
    });
    const adminLogin = await post('/auth/sign-in/email', { email, password: staffPassword });
    expect(adminLogin.statusCode).toBe(200);
    const adminCookie = cookie(adminLogin, 'better-auth.session_token');
    const adminOnly = await app.inject({
      method: 'GET',
      url: '/storefront/v1/wishlist',
      headers: { cookie: adminCookie },
    });
    expect(adminOnly.statusCode).toBe(401);
    const renamedAdminCookie = adminCookie.replace('better-auth.', 'maevelle-shopper.');
    const copiedAdmin = await app.inject({
      method: 'GET',
      url: '/storefront/v1/wishlist',
      headers: { cookie: renamedAdminCookie },
    });
    expect(copiedAdmin.statusCode).toBe(401);

    const login = await post('/shopper-auth/sign-in/email', { email, password });
    expect(login.statusCode).toBe(200);
    const shopperCookie = cookie(login, 'maevelle-shopper.session_token');
    const session = await app.inject({
      method: 'GET',
      url: '/storefront/v1/shopper/session',
      headers: { cookie: shopperCookie },
    });
    expect(session.statusCode).toBe(200);
    expect(session.json().data.partition).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const orderHistory = '/storefront/v1/account/orders';
    const orderHeaders = {
      cookie: shopperCookie,
      'x-shopper-partition': session.json().data.partition,
    };
    const orderList = await app.inject({ url: orderHistory, headers: orderHeaders });
    expect(orderList.statusCode, orderList.body).toBe(200);
    expect(orderList.json()).toEqual({ data: { orders: [], nextCursor: null } });
    expect(orderList.headers['cache-control']).toBe('private, no-store');
    expect((await app.inject({ url: orderHistory })).statusCode).toBe(401);
    expect(
      (
        await app.inject({
          url: orderHistory,
          headers: { ...orderHeaders, 'x-shopper-partition': 'wrong' },
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (await app.inject({ url: `${orderHistory}/${crypto.randomUUID()}`, headers: orderHeaders }))
        .statusCode,
    ).toBe(404);
    for (const report of [
      'summary',
      'activity',
      'products',
      'categories',
      'sharing',
      'operations',
    ]) {
      const denied = await app.inject({
        method: 'GET',
        url: `/admin/analytics/wishlist/${report}?from=2026-11-01&to=2026-11-01`,
        headers: { cookie: shopperCookie },
      });
      // Separate shopper and staff credentials can use the same email address.
      expect(denied.statusCode).toBe(401);
      expect(denied.json()).toEqual({
        error: { code: 'AUTH_REQUIRED', message: 'Sign in to continue.' },
      });
    }
    const account = await sql<{ customer_id: string; user_id: string }>`
      select customer_id::text,user_id::text from customers.customer_accounts
      where organization_id=${organizationId}
    `.execute(database.db);
    expect(account.rows).toHaveLength(1);
    expect(account.rows[0]!.customer_id).not.toBe(crm.rows[0]!.id);
    customerId = account.rows[0]!.customer_id;
    shopperUserId = account.rows[0]!.user_id;
    const analyticsPath = '/admin/analytics/wishlist/summary?from=2026-11-01&to=2026-11-01';
    expect(
      (await app.inject({ method: 'GET', url: analyticsPath, headers: { cookie: adminCookie } }))
        .statusCode,
    ).toBe(403);
    const membership = await sql<{ id: string }>`insert into iam.organization_memberships
      (organization_id,user_id,membership_type,status,display_name,activated_at)
      values (${organizationId},${staff.user?.id}::uuid,'STANDARD','ACTIVE','Analytics test',now()) returning id::text`.execute(
      database.db,
    );
    await sql`insert into iam.membership_capability_grants(membership_id,capability_code)
      values (${membership.rows[0]!.id}::uuid,'analytics.view'),
        (${membership.rows[0]!.id}::uuid,'customers.view')`.execute(database.db);
    const savedAddress = await app.inject({
      method: 'POST',
      url: '/storefront/v1/account/addresses',
      headers: {
        ...orderHeaders,
        origin,
        'content-type': 'application/json',
        'idempotency-key': crypto.randomUUID(),
      },
      payload: {
        address: {
          recipientName: 'Address Fixture',
          mobile: '01712345678',
          geographyNodeId: checkoutDeliveryAreas.dhaka.id,
          addressLine1: 'Synthetic lane',
          label: 'Home',
        },
      },
    });
    expect(savedAddress.statusCode, savedAddress.body).toBe(201);
    const addressId = savedAddress.json().data.id;
    const staffCustomer = `/admin/customers/${customerId}`;
    const viewed = await app.inject({ url: staffCustomer, headers: { cookie: adminCookie } });
    expect(viewed.statusCode, viewed.body).toBe(200);
    expect(viewed.json().data.addresses).toMatchObject([
      { id: addressId, phone: expect.stringMatching(/^•+5678$/) },
    ]);
    const addressUpdate = {
      recipientName: 'Corrected recipient',
      addressLine1: 'Synthetic lane',
      countryCode: 'BD',
    };
    const staffAddress = `${staffCustomer}/addresses/${addressId}`;
    const updateAddress = (revision: string) =>
      app.inject({
        method: 'PUT',
        url: staffAddress,
        payload: addressUpdate,
        headers: { cookie: adminCookie, origin, 'if-match': `"${revision}"` },
      });
    expect((await updateAddress('1')).statusCode).toBe(403);
    expect(
      (
        await app.inject({
          url: '/storefront/v1/account/addresses',
          headers: { cookie: adminCookie },
        })
      ).statusCode,
    ).toBe(401);
    await sql`insert into iam.membership_capability_grants(membership_id,capability_code)
      values (${membership.rows[0]!.id}::uuid,'customers.manage')`.execute(database.db);
    expect((await updateAddress('1')).statusCode).toBe(200);
    expect((await updateAddress('1')).statusCode).toBe(409);
    const updated = await app.inject({
      url: `/storefront/v1/account/addresses/${addressId}`,
      headers: orderHeaders,
    });
    expect(updated.json().data).toMatchObject({
      recipientName: addressUpdate.recipientName,
      mobile: '+8801712345678',
      geographyNodeId: checkoutDeliveryAreas.dhaka.id,
    });
    for (const report of [
      'summary',
      'activity',
      'products',
      'categories',
      'sharing',
      'operations',
    ]) {
      const authorized = await app.inject({
        method: 'GET',
        url: `/admin/analytics/wishlist/${report}?from=2026-11-01&to=2026-11-01`,
        headers: { cookie: adminCookie },
      });
      expect(authorized.statusCode, authorized.body).toBe(200);
      const shopperDenied = await app.inject({
        method: 'GET',
        url: `/admin/analytics/wishlist/${report}?from=2026-11-01&to=2026-11-01`,
        headers: { cookie: shopperCookie },
      });
      expect(shopperDenied.statusCode).toBe(401);
      expect(shopperDenied.json()).toEqual({
        error: { code: 'AUTH_REQUIRED', message: 'Sign in to continue.' },
      });
    }
    await sql`delete from iam.membership_capability_grants where membership_id=${membership.rows[0]!.id}::uuid`.execute(
      database.db,
    );
    await sql`update iam.organization_memberships set status='DISABLED' where id=${membership.rows[0]!.id}::uuid`.execute(
      database.db,
    );

    const type = await sql<{ id: string }>`
      insert into catalog.product_types (organization_id,code,name)
      values (${organizationId},'wishlist','Wishlist') returning id::text
    `.execute(database.db);
    const product = await sql<{ id: string }>`
      insert into catalog.products
        (organization_id,product_type_id,handle,title,status,publication_status,published_at)
      values (${organizationId},${type.rows[0]!.id}::uuid,'saved','Saved',
        'ACTIVE','PUBLISHED',now()) returning id::text
    `.execute(database.db);
    const path = `/storefront/v1/wishlist/items/${product.rows[0]!.id}`;
    const badOrigin = await app.inject({
      method: 'PUT',
      url: path,
      headers: {
        cookie: shopperCookie,
        origin: 'https://attacker.example',
        'content-type': 'application/json',
      },
      payload: {},
    });
    expect(badOrigin.statusCode).toBe(403);
    const saved = await app.inject({
      method: 'PUT',
      url: path,
      headers: { cookie: shopperCookie, origin, 'content-type': 'application/json' },
      payload: { expectedVersion: 1 },
    });
    expect(saved.statusCode).toBe(200);
    const repeated = await app.inject({
      method: 'PUT',
      url: path,
      headers: { cookie: shopperCookie, origin, 'content-type': 'application/json' },
      payload: {},
    });
    expect(repeated.statusCode).toBe(200);
    expect(repeated.json().data.version).toBe(saved.json().data.version);
    const page = await app.inject({
      method: 'GET',
      url: '/storefront/v1/wishlist',
      headers: { cookie: shopperCookie },
    });
    expect(page.statusCode).toBe(200);
    expect(page.json().data.count).toBe(1);
    const another = await sql<{ id: string }>`
      insert into catalog.products
        (organization_id,product_type_id,handle,title,status,publication_status,published_at)
      values (${organizationId},${type.rows[0]!.id}::uuid,'merged','Merged',
        'ACTIVE','PUBLISHED',now()) returning id::text
    `.execute(database.db);
    const mergeId = crypto.randomUUID();
    const mergeBody = {
      mergeId,
      baseVersion: page.json().data.version,
      items: [product.rows[0]!.id, another.rows[0]!.id].map((productId) => ({
        productId,
        preferredVariantId: null,
        savedAt: new Date().toISOString(),
      })),
    };
    expect((await post('/storefront/v1/wishlist/merges', mergeBody, adminCookie)).statusCode).toBe(
      401,
    );
    expect(
      (
        await post(
          '/storefront/v1/wishlist/merges',
          mergeBody,
          shopperCookie,
          'https://attacker.example',
        )
      ).statusCode,
    ).toBe(403);
    const merged = await post('/storefront/v1/wishlist/merges', mergeBody, shopperCookie);
    expect(merged.statusCode).toBe(200);
    expect(merged.json().data.acceptedProductIds).toEqual([another.rows[0]!.id]);
    expect(merged.json().data.alreadyPresentProductIds).toEqual([product.rows[0]!.id]);
    const replayed = await post('/storefront/v1/wishlist/merges', mergeBody, shopperCookie);
    expect(replayed.statusCode).toBe(200);
    expect(replayed.json().data.previouslyApplied).toBe(true);
    expect(
      (
        await post(
          '/storefront/v1/wishlist/merges',
          {
            ...mergeBody,
            items: mergeBody.items.slice(0, 1),
          },
          shopperCookie,
        )
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await post(
          '/storefront/v1/wishlist/merges',
          {
            ...mergeBody,
            mergeId: crypto.randomUUID(),
          },
          shopperCookie,
        )
      ).statusCode,
    ).toBe(409);
    const unrelated = await app.inject({
      method: 'GET',
      url: '/storefront/v1/wishlist',
      headers: {
        cookie: adminCookie,
        'x-organization-id': organizationId,
        'x-customer-id': account.rows[0]!.customer_id,
      },
    });
    expect(unrelated.statusCode).toBe(401);
    const signOut = await post('/shopper-auth/sign-out', {}, shopperCookie);
    expect(signOut.statusCode).toBe(200);
    const afterLogout = await app.inject({
      method: 'GET',
      url: '/storefront/v1/wishlist',
      headers: { cookie: shopperCookie },
    });
    expect(afterLogout.statusCode).toBe(401);
  }, 15_000);

  it('returns alreadyVerified on repeated verification without issuing or transferring sessions', async () => {
    const link = new URL(mailbox[0]!.text.match(/https?:\/\/\S+/)![0]);
    const results = await Promise.all(
      [1, 2].map(() =>
        post('/shopper-auth/verify-email', { token: link.searchParams.get('token') }),
      ),
    );
    for (const result of results) {
      expect(result.statusCode).toBe(200);
      expect(result.json()).toEqual({ data: { success: true, alreadyVerified: true } });
      expect(JSON.stringify(result.headers['set-cookie'] ?? '')).not.toContain('session_token');
    }
    const token = link.searchParams.get('token')!;
    link.searchParams.set('token', `${token.slice(0, -8)}AAAAAAAA`);
    const modified = await post('/shopper-auth/verify-email', {
      token: link.searchParams.get('token'),
    });
    expect(modified.json().error.code).toBe('INVALID_TOKEN');
    expect((await app.inject({ method: 'GET', url: '/storefront/v1/wishlist' })).statusCode).toBe(
      401,
    );
  });

  it('rejects read and mutation after the configured 30-day session TTL without shortening settings', async () => {
    const login = await post('/shopper-auth/sign-in/email', { email, password });
    const activeCookie = cookie(login, 'maevelle-shopper.session_token');
    const product = (
      await sql<{
        id: string;
      }>`select id::text from catalog.products where organization_id=${organizationId} and handle='saved'`.execute(
        database.db,
      )
    ).rows[0]!;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 30 * 24 * 60 * 60 * 1000 + 1000);
    try {
      expect(
        (
          await app.inject({
            method: 'GET',
            url: '/storefront/v1/wishlist',
            headers: { cookie: activeCookie },
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'PUT',
            url: `/storefront/v1/wishlist/items/${product.id}`,
            headers: { cookie: activeCookie, origin, 'content-type': 'application/json' },
            payload: {},
          })
        ).statusCode,
      ).toBe(401);
    } finally {
      vi.useRealTimers();
    }
  });

  it('resets a password with a single-use capability and invalidates earlier sessions', async () => {
    const login = await post('/shopper-auth/sign-in/email', { email, password });
    expect(login.statusCode).toBe(200);
    const oldCookie = cookie(login, 'maevelle-shopper.session_token');
    const request = await post('/shopper-auth/request-password-reset', {
      email,
      redirectTo: `${origin}/account?view=reset`,
    });
    expect(request.statusCode).toBe(200);
    const link = new URL(mailbox.at(-1)!.text.match(/https?:\/\/\S+/)![0]);
    const token = link.pathname.split('/').at(-1)!;
    // Respect the 60s per-email resend cooldown before requesting a replacement link.
    await sql`update iam.auth_kv_store set expires_at = now() - interval '1 second'
      where encrypted_value is null and counter_value = 1`.execute(database.db);
    expect((await post('/shopper-auth/request-password-reset', { email })).statusCode).toBe(200);
    const unusedToken = new URL(mailbox.at(-1)!.url).pathname.split('/').at(-1)!;
    expect(unusedToken).not.toBe(token);
    const callback = await app.inject({ method: 'GET', url: `${link.pathname}${link.search}` });
    expect(callback.statusCode).toBe(303);
    const callbackUrl = new URL(callback.headers.location!);
    expect(callbackUrl.pathname).toBe('/account/reset-password');
    const changed = await post(
      '/shopper-auth/reset-password',
      { newPassword, request: callbackUrl.searchParams.get('request') },
      cookie(callback, 'maevelle-shopper-reset-link'),
    );
    expect(changed.statusCode).toBe(200);
    expect(
      (await post('/shopper-auth/reset-password', { token: unusedToken, newPassword })).statusCode,
    ).toBe(400);
    expect((await post('/shopper-auth/reset-password', { token, newPassword })).statusCode).toBe(
      400,
    );
    expect((await post('/shopper-auth/sign-in/email', { email, password })).statusCode).not.toBe(
      200,
    );
    const expiredSession = await app.inject({
      method: 'GET',
      url: '/storefront/v1/wishlist',
      headers: { cookie: oldCookie },
    });
    expect(expiredSession.statusCode).toBe(401);
    const expiredSignOut = await post('/shopper-auth/sign-out', {}, oldCookie);
    expect(expiredSignOut.statusCode).toBe(200);
    expect(expiredSignOut.headers['set-cookie']).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^maevelle-shopper\.session_token=;.*Max-Age=0/),
      ]),
    );
    expect((await post('/auth/sign-in/email', { email, password: staffPassword })).statusCode).toBe(
      200,
    );
    expect((await post('/auth/sign-in/email', { email, password: newPassword })).statusCode).toBe(
      401,
    );
    expect(
      (await post('/shopper-auth/sign-in/email', { email, password: newPassword })).statusCode,
    ).toBe(200);
  });

  it('rejects expired verification and password-reset capabilities without changing the password', async () => {
    const verificationUrl = new URL(mailbox[0]!.text.match(/https?:\/\/\S+/)![0]);
    await sql`update iam.auth_kv_store set expires_at = now() - interval '1 second'
      where encrypted_value is null and counter_value = 1`.execute(database.db);
    const requested = await post('/shopper-auth/request-password-reset', {
      email,
      redirectTo: `${origin}/account?view=reset`,
    });
    expect(requested.statusCode).toBe(200);
    const resetUrl = new URL(mailbox.at(-1)!.text.match(/https?:\/\/\S+/)![0]);
    const token = resetUrl.pathname.split('/').at(-1)!;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 16 * 60 * 1000);
    try {
      const verification = await post('/shopper-auth/verify-email', {
        token: verificationUrl.searchParams.get('token'),
      });
      expect(verification.statusCode).toBe(400);
      expect(verification.json().error.code).toBe('INVALID_TOKEN');
      const reset = await post('/shopper-auth/reset-password', {
        token,
        newPassword: 'Should-never-be-accepted-123!',
      });
      expect(reset.statusCode).toBe(400);
    } finally {
      vi.useRealTimers();
    }
    expect(
      (await post('/shopper-auth/sign-in/email', { email, password: newPassword })).statusCode,
    ).toBe(200);
  });

  it('authorizes guest and account sharing routes through real shopper sessions', async () => {
    const login = await post('/shopper-auth/sign-in/email', { email, password: newPassword });
    expect(login.statusCode).toBe(200);
    const shopperCookie = cookie(login, 'maevelle-shopper.session_token');
    const product = await sql<{ id: string; handle: string; title: string }>`
      select id::text,handle,title from catalog.products where organization_id=${organizationId} and handle='saved'
    `.execute(database.db);
    const productId = product.rows[0]!.id;
    await sql`insert into search.catalog_documents
      (organization_id,product_id,handle,title,search_text,published_at)
      values (${organizationId},${productId}::uuid,'saved','Saved','Saved',now())
      on conflict (organization_id,product_id) do nothing`.execute(database.db);
    const operationId = () =>
      Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
    const expiresAt = new Date(Date.now() + 30 * 86400_000).toISOString();
    const guestBody = { productIds: [productId], operationId: operationId(), expiresAt };
    expect(
      (
        await post(
          '/storefront/v1/wishlist/shares',
          guestBody,
          undefined,
          'https://attacker.example',
        )
      ).statusCode,
    ).toBe(403);
    const guestResponse = await post('/storefront/v1/wishlist/shares', guestBody);
    expect(guestResponse.statusCode).toBe(200);
    const guest = guestResponse.json().data as {
      id: string;
      viewToken: string;
      manageToken: string;
    };
    expect(guest.viewToken).not.toBe(guest.manageToken);
    expect((await post('/storefront/v1/wishlist/shares', guestBody)).json().data).toEqual(
      guestResponse.json().data,
    );
    expect(
      (await post('/storefront/v1/wishlist/shares', { ...guestBody, productIds: [] })).statusCode,
    ).toBe(400);
    const opened = await post('/storefront/v1/wishlist/shares/open', { token: guest.viewToken });
    expect(opened.statusCode).toBe(200);
    expect(opened.headers['cache-control']).toContain('no-store');
    expect(opened.headers['referrer-policy']).toBe('no-referrer');
    expect(opened.json().data.products.map((item: { id: string }) => item.id)).toEqual([productId]);
    expect(JSON.stringify(opened.json())).not.toContain(guest.manageToken);
    expect(JSON.stringify(opened.json())).not.toContain(customerId);
    expect(JSON.stringify(opened.json())).not.toContain(email);
    expect(
      (
        await post('/storefront/v1/wishlist/shares/manage', {
          token: guest.viewToken,
          action: 'revoke',
        })
      ).statusCode,
    ).toBe(404);
    const renewedAt = new Date(Date.now() + 40 * 86400_000).toISOString();
    const renewed = await post('/storefront/v1/wishlist/shares/manage', {
      token: guest.manageToken,
      action: 'renew',
      expiresAt: renewedAt,
    });
    expect(renewed.statusCode).toBe(200);
    const renewedAgain = await post('/storefront/v1/wishlist/shares/manage', {
      token: guest.manageToken,
      action: 'renew',
      expiresAt: renewedAt,
    });
    expect(renewedAgain.json().data.version).toBe(renewed.json().data.version);
    const accountBody = {
      operationId: operationId(),
      expiresAt,
      selection: 'selected',
      items: [{ productId }],
    };
    expect((await post('/storefront/v1/wishlist/account-shares', accountBody)).statusCode).toBe(
      401,
    );
    expect(
      (
        await post(
          '/storefront/v1/wishlist/account-shares',
          accountBody,
          shopperCookie,
          'https://attacker.example',
        )
      ).statusCode,
    ).toBe(403);
    const created = await post(
      '/storefront/v1/wishlist/account-shares',
      accountBody,
      shopperCookie,
    );
    expect(created.statusCode).toBe(200);
    const accountShare = created.json().data as {
      id: string;
      viewToken: string;
      itemCount: number;
    };
    accountShareId = accountShare.id;
    expect(accountShare.itemCount).toBe(1);
    expect(
      (await post('/storefront/v1/wishlist/account-shares', accountBody, shopperCookie)).json()
        .data,
    ).toEqual(accountShare);
    const all = await post(
      '/storefront/v1/wishlist/account-shares',
      { operationId: operationId(), expiresAt, selection: 'all', items: [] },
      shopperCookie,
    );
    expect(all.statusCode).toBe(200);
    expect(all.json().data.itemCount).toBe(1);
    const otherEmail = `other-share-${crypto.randomUUID()}@example.test`;
    expect(
      (
        await post('/shopper-auth/sign-up/email', {
          name: 'Other shopper',
          email: otherEmail,
          password,
          callbackURL: `${origin}/account?verified=1`,
        })
      ).statusCode,
    ).toBe(200);
    const verificationUrl = new URL(mailbox.at(-1)!.text.match(/https?:\/\/\S+/)![0]);
    expect(
      (
        await post('/shopper-auth/verify-email', {
          token: verificationUrl.searchParams.get('token'),
        })
      ).statusCode,
    ).toBe(200);
    const otherLogin = await post('/shopper-auth/sign-in/email', { email: otherEmail, password });
    expect(otherLogin.statusCode).toBe(200);
    const otherCookie = cookie(otherLogin, 'maevelle-shopper.session_token');
    expect(
      (
        await post(
          '/storefront/v1/wishlist/account-shares',
          { operationId: operationId(), expiresAt, selection: 'selected', items: [{ productId }] },
          otherCookie,
        )
      ).statusCode,
    ).toBe(422);
    expect(
      (
        await post(
          `/storefront/v1/wishlist/account-shares/${accountShare.id}/link`,
          {},
          otherCookie,
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await post(
          `/storefront/v1/wishlist/account-shares/${guest.id}/claim`,
          { manageToken: guest.viewToken },
          otherCookie,
        )
      ).statusCode,
    ).toBe(404);
    const listed = await app.inject({
      method: 'GET',
      url: '/storefront/v1/wishlist/account-shares',
      headers: { cookie: shopperCookie },
    });
    expect(listed.statusCode).toBe(200);
    expect(
      listed.json().data.items.some((share: { id: string }) => share.id === accountShare.id),
    ).toBe(true);
    expect(JSON.stringify(listed.json())).not.toContain(accountShare.viewToken);
    const session = await app.inject({
      method: 'GET',
      url: '/storefront/v1/shopper/session',
      headers: { cookie: shopperCookie },
    });
    const partition = session.json().data.partition as string;
    const scopedHistory = '/storefront/v1/wishlist/account-shares';
    const scoped = await app.inject({
      method: 'GET',
      url: scopedHistory,
      headers: { cookie: shopperCookie, 'x-shopper-partition': partition },
    });
    expect(scoped.statusCode).toBe(200);
    expect(scoped.json().data.partition).toBe(partition);
    const switched = await app.inject({
      method: 'GET',
      url: scopedHistory,
      headers: { cookie: otherCookie, 'x-shopper-partition': partition },
    });
    expect(switched.statusCode).toBe(409);
    expect(switched.json()).toEqual({
      error: { code: 'SHOPPER_SCOPE_CHANGED', message: 'Your account session changed.' },
    });
    expect(switched.headers['cache-control']).toBe('private, no-store');
    const detail = await app.inject({
      method: 'GET',
      url: `/storefront/v1/wishlist/account-shares/${accountShare.id}`,
      headers: { cookie: shopperCookie },
    });
    expect(detail.statusCode).toBe(200);
    expect(
      (
        await post(
          `/storefront/v1/wishlist/account-shares/${accountShare.id}/link`,
          {},
          shopperCookie,
        )
      ).json().data.viewToken,
    ).toBe(accountShare.viewToken);
    const rotated = await post(
      `/storefront/v1/wishlist/account-shares/${accountShare.id}/rotate-link`,
      { expectedVersion: detail.json().data.version },
      shopperCookie,
    );
    expect(rotated.statusCode).toBe(200);
    expect(
      (await post('/storefront/v1/wishlist/shares/open', { token: accountShare.viewToken }))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await post(
          `/storefront/v1/wishlist/account-shares/${accountShare.id}/rotate-link`,
          { expectedVersion: detail.json().data.version },
          shopperCookie,
        )
      ).statusCode,
    ).toBe(409);
    const claimed = await post(
      `/storefront/v1/wishlist/account-shares/${guest.id}/claim`,
      { manageToken: guest.manageToken },
      shopperCookie,
    );
    expect(claimed.statusCode).toBe(200);
    expect(
      (
        await post('/storefront/v1/wishlist/shares/manage', {
          token: guest.manageToken,
          action: 'inspect',
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await post('/storefront/v1/wishlist/shares/open', { token: guest.viewToken })).statusCode,
    ).toBe(200);
    const revoke = await app.inject({
      method: 'DELETE',
      url: `/storefront/v1/wishlist/account-shares/${accountShare.id}`,
      headers: { cookie: shopperCookie, origin },
    });
    expect(revoke.statusCode).toBe(415);
    const revoked = await app.inject({
      method: 'DELETE',
      url: `/storefront/v1/wishlist/account-shares/${accountShare.id}`,
      headers: { cookie: shopperCookie, origin, 'content-type': 'application/json' },
      payload: {},
    });
    expect(revoked.statusCode).toBe(200);
    expect(
      (await post('/storefront/v1/wishlist/shares/open', { token: rotated.json().data.viewToken }))
        .statusCode,
    ).toBe(404);
  });

  it('rejects a share capability from another storefront organization', async () => {
    const other = await createOrganization(database.db, {
      code: `other-${crypto.randomUUID().slice(0, 8)}`,
      displayName: 'Other store',
      timezone: 'Asia/Dhaka',
      defaultLocale: 'en',
      defaultCurrency: 'BDT',
    });
    const type = await sql<{
      id: string;
    }>`insert into catalog.product_types(organization_id,code,name)
      values (${other.id},'other','Other') returning id::text`.execute(database.db);
    const product = await sql<{ id: string }>`insert into catalog.products
      (organization_id,product_type_id,handle,title,status,publication_status,published_at)
      values (${other.id},${type.rows[0]!.id}::uuid,'other-product','Other product','ACTIVE','PUBLISHED',now())
      returning id::text`.execute(database.db);
    await sql`insert into search.catalog_documents(organization_id,product_id,handle,title,search_text,published_at)
      values (${other.id},${product.rows[0]!.id}::uuid,'other-product','Other product','Other product',now())`.execute(
      database.db,
    );
    const share = await createShare(database.db, other.id, [{ productId: product.rows[0]!.id }], {
      key: Buffer.alloc(32, 7),
      operationId: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url'),
      expiresAt: new Date(Date.now() + 30 * 86400_000).toISOString(),
    });
    expect(
      (await post('/storefront/v1/wishlist/shares/open', { token: share.viewToken })).statusCode,
    ).toBe(404);
    expect(
      (
        await post('/storefront/v1/wishlist/shares/manage', {
          token: share.manageToken,
          action: 'inspect',
        })
      ).statusCode,
    ).toBe(404);
  });

  it('purges account Wishlist data on authorized CRM anonymization without deleting guest shares', async () => {
    const login = await post('/shopper-auth/sign-in/email', { email, password: newPassword });
    expect(login.statusCode).toBe(200);
    const activeCookie = cookie(login, 'maevelle-shopper.session_token');
    const guest = await sql<{ id: string }>`
      insert into wishlist.shares
        (organization_id,view_token_digest,manage_token_digest,expires_at)
      values (${organizationId},${Buffer.from(crypto.randomUUID())},
        ${Buffer.from(crypto.randomUUID())},now()+interval '30 days')
      returning id::text
    `.execute(database.db);
    const before = await sql<{ count: string }>`
      select count(*)::text as count from wishlist.account_items
      where organization_id=${organizationId}
    `.execute(database.db);
    expect(Number(before.rows[0]!.count)).toBe(2);
    const version = await sql<{ version: string }>`
      select version::text from customers.customers
      where organization_id=${organizationId} and id=${customerId}::uuid
    `.execute(database.db);
    await anonymizeCustomer(database.db, {
      organizationId,
      actorId: shopperUserId,
      customerId,
      expectedVersion: Number(version.rows[0]!.version),
      reasonCode: 'PRIVACY_REQUEST',
      idempotencyKey: crypto.randomUUID(),
    });
    const after = await sql<{ count: string }>`
      select count(*)::text as count from wishlist.account_lists
      where organization_id=${organizationId}
    `.execute(database.db);
    expect(Number(after.rows[0]!.count)).toBe(0);
    const removedShare = await sql<{
      count: number;
    }>`select count(*)::int as count from wishlist.shares
      where organization_id=${organizationId} and id=${accountShareId}::uuid`.execute(database.db);
    expect(removedShare.rows[0]!.count).toBe(0);
    const preserved = await sql<{ count: string }>`
      select count(*)::text as count from wishlist.shares
      where organization_id=${organizationId} and id=${guest.rows[0]!.id}::uuid
    `.execute(database.db);
    expect(Number(preserved.rows[0]!.count)).toBe(1);
    const denied = await app.inject({
      method: 'GET',
      url: '/storefront/v1/wishlist',
      headers: { cookie: activeCookie },
    });
    expect(denied.statusCode).toBe(401);
  });
  it('rate-limits repeated invalid guest management attempts with PostgreSQL counters', async () => {
    const invalid = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
    let blocked: Awaited<ReturnType<typeof post>> | undefined;
    for (let attempt = 0; attempt < 35; attempt += 1) {
      const response = await post('/storefront/v1/wishlist/shares/manage', {
        token: invalid,
        action: 'inspect',
      });
      if (response.statusCode === 429) {
        blocked = response;
        break;
      }
      expect(response.statusCode).toBe(404);
    }
    expect(blocked?.statusCode).toBe(429);
    expect(blocked?.headers['retry-after']).toBe('3600');
  });
  it('rate limits consented Wishlist observations through the existing API limiter', async () => {
    const payload = {
      schemaVersion: 1,
      eventId: crypto.randomUUID(),
      name: 'WISHLIST_PAGE_VIEWED',
      origin: 'BROWSER',
      sessionId: crypto.randomUUID(),
      occurredAt: new Date().toISOString(),
      consent: {
        necessary: 'GRANTED',
        analytics: 'GRANTED',
        marketing: 'DENIED',
        preferences: 'UNKNOWN',
        recordedAt: new Date().toISOString(),
      },
      data: { mode: 'GUEST' },
    };
    expect(
      (
        await post(
          '/storefront/v1/analytics/events',
          payload,
          undefined,
          'https://untrusted.example.test',
        )
      ).statusCode,
    ).toBe(403);
    for (let index = 0; index < 120; index++)
      expect((await post('/storefront/v1/analytics/events', payload)).statusCode).toBe(202);
    const blocked = await post('/storefront/v1/analytics/events', payload);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
  });
  it('shows pending registrations and enforces audited shopper controls in Admin', async () => {
    const operatorEmail = 'account-operator@example.test';
    const operator = await createAuth(config('unused'), database, true).api.signUpEmail({
      body: { email: operatorEmail, password: staffPassword, name: 'Account operator' },
    });
    const operatorId = operator.user?.id;
    const operatorMembership = await sql<{ id: string }>`insert into iam.organization_memberships
      (organization_id,user_id,membership_type,status,display_name,activated_at)
      values (${organizationId},${operatorId}::uuid,'STANDARD','ACTIVE','Account operator',now())
      returning id::text`.execute(database.db);
    const membershipId = operatorMembership.rows[0]!.id;
    await sql`insert into iam.membership_capability_grants(membership_id,capability_code)
      values (${membershipId}::uuid,'customers.view'),(${membershipId}::uuid,'customers.sensitive.view')`.execute(
      database.db,
    );
    const staffSession = cookie(
      await post('/auth/sign-in/email', { email: operatorEmail, password: staffPassword }),
      'better-auth.session_token',
    );
    const pending = 'pending-admin-review@example.test';
    expect(
      (
        await post('/shopper-auth/sign-up/email', {
          name: 'Pending review',
          email: pending,
          password,
        })
      ).statusCode,
    ).toBe(200);
    const list = async (email: string) =>
      app.inject({
        url: `/admin/shopper-accounts?search=${encodeURIComponent(email)}`,
        headers: { cookie: staffSession },
      });
    const matching = await list(pending);
    expect(matching.statusCode, matching.body).toBe(200);
    const shopper = matching.json().data.items[0];
    expect(shopper).toMatchObject({ status: 'PENDING_VERIFICATION', customerId: null });
    const action = (account: { id: string; version: string }, name: string) =>
      post(
        `/admin/shopper-accounts/${account.id}/actions`,
        { action: name, version: account.version, reason: 'Support fixture' },
        staffSession,
      );
    expect((await action(shopper, 'SUSPEND')).statusCode).toBe(403);
    await sql`insert into iam.membership_capability_grants(membership_id,capability_code)
      values (${membershipId}::uuid,'customers.shopper.access.manage'),(${membershipId}::uuid,'customers.shopper.security.view')`.execute(
      database.db,
    );
    const resend = await action(shopper, 'SEND_VERIFICATION');
    expect(resend.statusCode, resend.body).toBe(200);
    expect((await action(shopper, 'SUSPEND')).statusCode).toBe(200);
    expect((await action(shopper, 'RESTORE')).statusCode).toBe(409);
    const suspended = (await list(pending)).json().data.items[0];
    expect(suspended.status).toBe('SUSPENDED');
    expect((await action(suspended, 'RESTORE')).statusCode).toBe(200);
    const link = new URL(mailbox.find((entry) => entry.to === pending)!.url);
    expect(
      (await post('/shopper-auth/verify-email', { token: link.searchParams.get('token') }))
        .statusCode,
    ).toBe(200);
    const shopperLogin = await post('/shopper-auth/sign-in/email', { email: pending, password });
    const shopperSession = cookie(shopperLogin, 'maevelle-shopper.session_token');
    const verified = (await list(pending)).json().data.items[0];
    expect(verified.status).toBe('VERIFIED');
    expect(verified.verifiedAt).toBeTruthy();
    expect((await action(verified, 'REVOKE_SESSIONS')).statusCode).toBe(200);
    const stale = await app.inject({
      url: '/storefront/v1/shopper/session',
      headers: { cookie: shopperSession },
    });
    expect(stale.statusCode).toBe(401);
    const activity = await sql<{
      action: string;
    }>`select action from audit.audit_events where target_id=${shopper.id}`.execute(database.db);
    expect(activity.rows.map((row) => row.action)).toContain('shopper.account.revoke_sessions');
    const history = await app.inject({
      url: `/admin/shopper-accounts/${shopper.id}/activity`,
      headers: { cookie: staffSession },
    });
    expect(history.statusCode, history.body).toBe(200);
    expect(history.json().data[0]).toMatchObject({
      action: 'REVOKE_SESSIONS',
      reason: 'Support fixture',
    });
    const freshLogin = await post(
      '/shopper-auth/sign-in/email',
      { email: pending, password },
      undefined,
      origin,
      '198.51.100.39',
    );
    const freshSession = cookie(freshLogin, 'maevelle-shopper.session_token');
    const provisioned = await app.inject({
      url: '/storefront/v1/shopper/session',
      headers: { cookie: freshSession },
    });
    expect(provisioned.statusCode, provisioned.body).toBe(200);
    const linked = (await list(pending)).json().data.items[0];
    const get = (path: string) => app.inject({ url: path, headers: { cookie: staffSession } });
    const detailPath = '/admin/customers/' + linked.customerId + '/shopper-account';
    const detail = await get(detailPath);
    expect(detail.statusCode, detail.body).toBe(200);
    expect(detail.json().data.sessions).toHaveLength(1);
    expect(detail.json().data.lastSignInAt).toBeTruthy();
    const detailData = detail.json().data;
    const targeted = await post(
      '/admin/shopper-accounts/' + linked.id + '/actions',
      {
        action: 'REVOKE_SESSION',
        version: detailData.account.version,
        reason: 'Investigated fixture session',
        sessionId: detailData.sessions[0].id,
      },
      staffSession,
    );
    expect(targeted.statusCode, targeted.body).toBe(200);

    await sql`delete from iam.membership_capability_grants where membership_id=${membershipId}::uuid and capability_code='customers.sensitive.view'`.execute(
      database.db,
    );
    const restricted = await get(detailPath);
    expect(restricted.statusCode, restricted.body).toBe(200);
    expect(restricted.json().data.account.email).toContain('•••');
    expect(restricted.body).not.toContain(pending);
    const customerDetail = await get('/admin/customers/' + linked.customerId);
    expect(customerDetail.body).not.toContain(pending);
    const newCase = {
      requestId: crypto.randomUUID(),
      category: 'LOST_INBOX',
      reason: 'Customer reports no inbox access',
    };
    const caseRoot = '/admin/shopper-accounts/' + linked.id + '/support-cases';
    expect((await post(caseRoot, newCase, staffSession)).statusCode).toBe(403);
    await sql`insert into iam.membership_capability_grants(membership_id,capability_code)
      values (${membershipId}::uuid,'customers.relationship.manage')`.execute(database.db);
    const opened = await post(caseRoot, newCase, staffSession);
    expect(opened.statusCode, opened.body).toBe(200);
    expect((await post(caseRoot, newCase, staffSession)).json()).toEqual(opened.json());
    const caseList = await get(caseRoot);
    expect(caseList.json().data.items).toHaveLength(1);
    const operationQueue = await get('/admin/shopper-accounts?queue=OPEN_CASE');
    expect(operationQueue.statusCode, operationQueue.body).toBe(200);
    expect(operationQueue.json().data.items.map((row: { id: string }) => row.id)).toContain(
      linked.id,
    );
    const decide = () =>
      app.inject({
        method: 'PATCH',
        url: caseRoot + '/' + newCase.requestId,
        headers: { cookie: staffSession, 'content-type': 'application/json' },
        payload: {
          version: '1',
          status: 'DECLINED',
          resolution: 'Independent verified proof is unavailable',
        },
      });
    expect((await decide()).statusCode).toBe(403);
    await sql`insert into iam.membership_capability_grants(membership_id,capability_code)
      values (${membershipId}::uuid,'customers.shopper.recovery.review')`.execute(database.db);
    expect((await decide()).statusCode).toBe(200);
    expect((await decide()).statusCode).toBe(409);
    const associationCase = async (decision: 'UNLINK' | 'RESTORE_PREVIOUS_LINK') => {
      const requestId = crypto.randomUUID();
      const created = await post(
        caseRoot,
        { requestId, category: 'ASSOCIATION', reason: 'Review the original association' },
        staffSession,
      );
      expect(created.statusCode, created.body).toBe(200);
      const reviewing = await app.inject({
        method: 'PATCH',
        url: caseRoot + '/' + requestId,
        headers: { cookie: staffSession, 'content-type': 'application/json' },
        payload: { version: '1', status: 'IN_REVIEW' },
      });
      expect(reviewing.statusCode, reviewing.body).toBe(200);
      const decisionResult = await post(
        caseRoot + '/' + requestId + '/association-decision',
        { version: '2', decision, reason: 'Approved original association review' },
        staffSession,
      );
      expect(decisionResult.statusCode, decisionResult.body).toBe(200);
    };
    await associationCase('UNLINK');
    expect((await get(detailPath)).json().data.associationStatus).toBe('UNLINKED');
    await associationCase('RESTORE_PREVIOUS_LINK');
    expect((await get(detailPath)).json().data.associationStatus).toBe('ACTIVE');
    expect(
      (
        await post(
          '/admin/customers/' + linked.customerId + '/account/link',
          { userId: operatorId },
          staffSession,
        )
      ).statusCode,
    ).toBe(404);
    const timeline = await get(
      '/admin/customers/' + linked.customerId + '/timeline?eventTypes=SHOPPER_SECURITY',
    );
    expect(timeline.statusCode, timeline.body).toBe(200);
    expect(timeline.json().data.items).toEqual(
      expect.arrayContaining([expect.objectContaining({ title: 'Case Closed' })]),
    );
  });

  it('queues a private verification link and delivers it through the existing Worker contract', async () => {
    const recipient = 'mail-pipeline@example.test';
    const registration = await post('/shopper-auth/sign-up/email', {
      name: 'Mail fixture',
      email: recipient,
      password,
    });
    expect(registration.statusCode, registration.body).toBe(200);
    const message = mailbox.find((entry) => entry.to === recipient)!;
    const hosted = {
      ...config('unused'),
      storefrontBaseUrl: 'https://shop.example.test',
      emailEnvironment: 'production' as const,
    };
    const enqueue = createShopperAuthEmailSender(hosted, database);
    await Promise.all([enqueue(message), enqueue(message)]);
    const key = { id: 'runtime-auth-key', value: Buffer.from(hosted.authEncryptionKey, 'base64') };
    const queued = await sql<{
      id: string;
      rendered_body: string;
      rendered_html: string;
      encrypted_link: string;
    }>`
      select n.id::text,n.rendered_body,n.rendered_html,p.encrypted_link
      from notifications.notifications n join notifications.shopper_auth_email_payloads p on p.notification_id=n.id
      where n.organization_id=${organizationId} and n.intended_recipient=${recipient}`.execute(
      database.db,
    );
    expect(queued.rows).toHaveLength(1);
    const notification = queued.rows[0]!;
    const token = new URL(message.url).searchParams.get('token')!;
    expect(JSON.stringify(notification)).not.toContain(token);
    const outbound: EmailDeliveryRequest[] = [];
    await deliverPendingEmails(
      database.db,
      {
        name: 'resend',
        effectiveRecipient: (email) => email,
        async send(request) {
          outbound.push(request);
          return { status: 'SENT', providerReference: 'email-fixture' };
        },
      },
      20,
      organizationId,
      key,
    );
    const verificationMessages = outbound.filter((entry) => entry.recipient === recipient);
    expect(verificationMessages).toHaveLength(1);
    expect(verificationMessages[0]?.text).toContain(
      'https://shop.example.test/api/shopper-auth/verify-email?token=',
    );
    expect(verificationMessages[0]?.text).toContain(token);
    const detail = await getEmailNotification(database.db, organizationId, notification.id);
    expect(detail.status).toBe('SENT');
    expect(JSON.stringify(detail)).not.toContain(token);
    expect(detail).toMatchObject({ availableActions: { canResend: false } });
  });

  it('updates profile and credentials, fences sessions, and consumes a private email change once', async () => {
    const oldEmail = 'profile-old@example.test';
    const newEmail = 'profile-new@example.test';
    const base = '/storefront/v1/account/profile';
    const cookieName = 'maevelle-shopper.session_token';
    const session = (value: string) =>
      app.inject({ url: '/storefront/v1/shopper/session', headers: { cookie: value } });
    async function signIn(email: string, credential: string) {
      const result = await post(
        '/shopper-auth/sign-in/email',
        { email, password: credential },
        undefined,
        origin,
        '198.51.100.77',
      );
      expect(result.statusCode, result.body).toBe(200);
      return cookie(result, cookieName);
    }
    async function scope(value: string) {
      const result = await session(value);
      expect(result.statusCode, result.body).toBe(200);
      return {
        origin,
        cookie: value,
        'x-shopper-partition': result.json().data.partition as string,
      };
    }
    expect(
      (
        await post(
          '/shopper-auth/sign-up/email',
          { name: 'Profile fixture', email: oldEmail, password },
          undefined,
          origin,
          '198.51.100.77',
        )
      ).statusCode,
    ).toBe(200);
    const verification = mailbox.find((entry) => entry.to === oldEmail)!;
    expect(
      (
        await post('/shopper-auth/verify-email', {
          token: new URL(verification.url).searchParams.get('token'),
        })
      ).statusCode,
    ).toBe(200);

    const original = await signIn(oldEmail, password);
    const other = await signIn(oldEmail, password);
    const third = await signIn(oldEmail, password);
    let headers = await scope(original);
    const read = (suffix = '') => app.inject({ url: base + suffix, headers });
    const write = (
      method: 'PATCH' | 'POST' | 'DELETE',
      suffix: string,
      payload: object = {},
      link?: string,
    ) =>
      app.inject({
        method,
        url: base + suffix,
        payload,
        headers: {
          ...headers,
          'content-type': 'application/json',
          ...(link ? { cookie: headers.cookie + '; ' + link } : {}),
        },
      });
    const profile = await read();
    expect(profile.statusCode, profile.body).toBe(200);
    expect(profile.json().data).toMatchObject({
      email: oldEmail,
      contactMobile: null,
      emailChangeAvailable: true,
    });
    const input = {
      name: 'Updated shopper',
      contactMobile: '০১৭১২৩৪৫৬৭৮',
      revision: profile.json().data.revision,
    };
    const updated = await write('PATCH', '', input);
    expect(updated.statusCode, updated.body).toBe(200);
    expect(updated.json().data).toMatchObject({
      name: input.name,
      contactMobile: '+8801712345678',
    });
    expect((await write('PATCH', '', input)).statusCode).toBe(409);
    const listed = await read('/sessions');
    expect(listed.statusCode, listed.body).toBe(200);
    expect(listed.json().data).toMatchObject([
      { current: true },
      { current: false },
      { current: false },
    ]);
    expect(listed.body).not.toContain(original.split('=')[1]!);
    expect((await write('DELETE', '/sessions/' + listed.json().data[1].id)).statusCode).toBe(200);
    const externalSessions = await Promise.all([session(other), session(third)]);
    expect(externalSessions.map((item) => item.statusCode).sort()).toEqual([200, 401]);
    expect((await write('DELETE', '/sessions/others')).statusCode).toBe(200);
    headers = await scope(original);
    expect((await read('/sessions')).json().data).toMatchObject([{ current: true }]);
    expect((await session(other)).statusCode).toBe(401);
    expect((await session(third)).statusCode).toBe(401);

    const prior = await signIn(oldEmail, password);
    expect(
      (await write('POST', '/password', { currentPassword: 'wrong', newPassword })).statusCode,
    ).toBe(400);
    const changed = await write('POST', '/password', { currentPassword: password, newPassword });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(changed.json().data).toEqual({ signedIn: true });
    expect((await session(prior)).statusCode).toBe(401);
    expect((await session(original)).statusCode).toBe(401);
    const current = cookie(changed, cookieName);
    headers = await scope(current);

    const cancelledAddress = 'profile-cancelled@example.test';
    expect(
      (
        await write('POST', '/email-change', {
          email: cancelledAddress,
          currentPassword: newPassword,
        })
      ).statusCode,
    ).toBe(200);
    const cancelledMessage = mailbox.find((entry) => entry.to === cancelledAddress)!;
    const cancelledUrl = new URL(cancelledMessage.url);
    const cancelledLanding = await app.inject({
      url: cancelledUrl.pathname.slice(4) + cancelledUrl.search,
    });
    expect((await write('DELETE', '/email-change')).statusCode).toBe(200);
    expect(
      (
        await write(
          'POST',
          '/email-change/confirmation',
          { request: cancelledUrl.searchParams.get('request') },
          cookie(cancelledLanding, 'maevelle-shopper-change-link'),
        )
      ).statusCode,
    ).toBe(404);

    const requested = await write('POST', '/email-change', {
      email: newEmail,
      currentPassword: newPassword,
    });
    expect(requested.statusCode, requested.body).toBe(200);
    expect((await read()).json().data).toMatchObject({
      email: oldEmail,
      pendingEmailChange: { email: newEmail },
    });
    const message = mailbox.find(
      (entry) => entry.kind === 'email-change' && entry.to === newEmail,
    )!;
    const url = new URL(message.url);
    const request = url.searchParams.get('request')!;
    const token = url.searchParams.get('token')!;
    const landing = await app.inject({ url: url.pathname.slice(4) + url.search });
    expect(landing.statusCode, landing.body).toBe(303);
    expect(landing.headers.location).toBe(origin + '/account/profile/email?request=' + request);
    const link = cookie(landing, 'maevelle-shopper-change-link');
    expect((await write('POST', '/email-change/confirmation', { request })).statusCode).toBe(404);
    const delivered: EmailDeliveryRequest[] = [];
    const provider = {
      name: 'resend' as const,
      effectiveRecipient: (value: string) => value,
      async send(message: EmailDeliveryRequest) {
        delivered.push(message);
        return { status: 'SENT' as const, providerReference: 'profile-' + delivered.length };
      },
    };
    const key = {
      id: 'runtime-auth-key',
      value: Buffer.from(config('unused').authEncryptionKey, 'base64'),
    };
    await deliverPendingEmails(database.db, provider, 20, organizationId, key);
    expect(delivered.find((entry) => entry.recipient === newEmail)?.text).toContain(token);
    expect(delivered.some((entry) => entry.recipient === cancelledAddress)).toBe(false);
    const concurrent = await Promise.all([
      write('POST', '/email-change/confirmation', { request }, link),
      write('POST', '/email-change/confirmation', { request }, link),
    ]);
    expect(concurrent.filter((item) => item.statusCode === 200)).toHaveLength(1);
    expect((await session(current)).statusCode).toBe(401);
    headers = await scope(await signIn(newEmail, newPassword));
    expect((await read()).json().data).toMatchObject({
      email: newEmail,
      name: input.name,
      pendingEmailChange: null,
    });
    expect((await write('POST', '/email-change/confirmation', { request }, link)).statusCode).toBe(
      404,
    );
    const beforeConfirmationDelivery = delivered.length;
    await deliverPendingEmails(database.db, provider, 20, organizationId, key);
    const oldInboxNotices = delivered
      .slice(beforeConfirmationDelivery)
      .filter((entry) => entry.recipient === oldEmail);
    expect(oldInboxNotices).toHaveLength(1);
    expect(oldInboxNotices[0]?.text).toContain('sign-in email');
    const queued = await sql<{ id: string; source_id: string }>`
      select id,source_id from notifications.notifications where shopper_email_change_id=${request}::uuid
    `.execute(database.db);
    expect(queued.rows).toHaveLength(2);
    const shopper = queued.rows[0]!.source_id;
    expect(queued.rows.every((item) => item.source_id === shopper)).toBe(true);
    const audit = await sql<{ action: string }>`select action from audit.audit_events
      where target_id=${shopper}::uuid and organization_id=${organizationId}::uuid and metadata->>'source'='SHOPPER'`.execute(
      database.db,
    );
    expect(audit.rows.map((item) => item.action)).toEqual(
      expect.arrayContaining([
        'shopper.account.profile_updated',
        'shopper.account.session_revoked',
        'shopper.account.other_sessions_revoked',
        'shopper.account.password_changed',
        'shopper.account.email_change_cancelled',
        'shopper.account.email_changed',
      ]),
    );
    for (const item of queued.rows) {
      const detail = await getEmailNotification(database.db, organizationId, item.id);
      expect(detail).toMatchObject({ status: 'SENT', availableActions: { canResend: false } });
      expect(JSON.stringify(detail)).not.toContain(token);
    }
  }, 20_000);

  it('allows sign-in and sign-out with hosted email disabled', async () => {
    const email = 'email-disabled@example.test';
    expect(
      (await post('/shopper-auth/sign-up/email', { name: 'Existing shopper', email, password }))
        .statusCode,
    ).toBe(200);
    const link = new URL(mailbox.find((entry) => entry.to === email)!.url);
    expect(
      (await post('/shopper-auth/verify-email', { token: link.searchParams.get('token') }))
        .statusCode,
    ).toBe(200);
    const disabled = buildApi({ database, config: config('unused', true), logger: false });
    try {
      const send = (path: string, body: object, session?: string) =>
        disabled.inject({
          method: 'POST',
          url: `/shopper-auth/${path}`,
          payload: body,
          headers: {
            origin,
            'content-type': 'application/json',
            ...(session ? { cookie: session } : {}),
          },
          remoteAddress: '198.51.100.40',
        });
      expect((await send('request-password-reset', { email })).statusCode).toBe(503);
      const login = await send('sign-in/email', { email, password });
      expect(login.statusCode, login.body).toBe(200);
      const session = cookie(login, 'maevelle-shopper.session_token');
      expect((await send('sign-out', {}, session)).statusCode).toBe(200);
      const lookup = await disabled.inject({
        url: '/storefront/v1/shopper/session',
        headers: { cookie: session },
      });
      expect(lookup.statusCode).toBe(401);
    } finally {
      await disabled.close();
    }
  });

  it('fails closed when the guest capability limiter database is unavailable', async () => {
    const unavailableUrl = new URL(testUrl!);
    unavailableUrl.port = '1';
    const unavailableDatabase = createDatabase({
      connectionString: unavailableUrl.toString(),
      maxConnections: 1,
    });
    const unavailableApp = buildApi({
      database: unavailableDatabase,
      config: config(unavailableUrl.toString()),
      logger: false,
    });
    try {
      await unavailableApp.ready();
      const response = await unavailableApp.inject({
        method: 'POST',
        url: '/storefront/v1/wishlist/shares/manage',
        headers: { origin, 'content-type': 'application/json' },
        payload: {
          token: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url'),
          action: 'inspect',
        },
      });
      expect(response.statusCode).toBe(503);
      expect(response.json()).toEqual({
        error: { code: 'UNAVAILABLE', message: 'Request protection is temporarily unavailable.' },
      });
    } finally {
      await unavailableApp.close();
      await unavailableDatabase.close();
    }
  });
});
