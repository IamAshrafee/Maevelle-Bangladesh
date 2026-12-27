import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { RuntimeConfig } from '@maevelle/config';
import { createShopperAuth } from './auth/shopper-auth.js';
import { createDatabase, sql } from '@maevelle/database';
import { createOrganization } from '@maevelle/database/platform';

import { buildApi } from './app.js';

const databaseUrl = process.env.TEST_DATABASE_URL!;
const database = createDatabase({ connectionString: databaseUrl, maxConnections: 6 });
const organizationCode = `chat-api-${crypto.randomUUID().slice(0, 8)}`;
const config: RuntimeConfig = {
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
  authBaseUrl: 'http://localhost:3000',
  authTrustedOrigins: ['http://localhost:3000', 'http://localhost:3001'],
  authTotpIssuer: 'Maevelle',
  authTotpChallengeSeconds: 600,
  authTotpMaxFailedAttempts: 10,
  authTotpLockSeconds: 900,
  mediaStorageProvider: 'local',
  mediaStoragePath: `/tmp/maevelle-storefront-chat-${crypto.randomUUID()}`,
  mediaStorageRegion: 'auto',
  mediaPrivateBucket: 'private',
  mediaPublicBucket: 'public',
  mediaStorageForcePathStyle: true,
  mediaMaxUploadBytes: 10 * 1024 * 1024,
  mediaUploadExpirySeconds: 900,
  storefrontOrganizationCode: organizationCode,
  storefrontBaseUrl: 'http://localhost:3001',
  storefrontInternalApiUrl: 'http://127.0.0.1:3000',
  emailEnabled: false,
  emailProvider: 'local',
  emailEnvironment: 'test',
  emailFromName: 'Maevelle',
  emailFromAddress: 'notifications@maevelle.example',
  emailReplyTo: 'support@maevelle.example',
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
const app = buildApi({ database, config, logger: false });
const tinyPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

beforeAll(async () => {
  await sql`delete from platform.rate_limit_buckets where bucket_key like 'chat:%'`.execute(
    database.db,
  );
  await createOrganization(database.db, {
    code: organizationCode,
    displayName: 'Storefront Messaging API Test',
    timezone: 'UTC',
    defaultLocale: 'en',
    defaultCurrency: 'USD',
  });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await database.close();
});

function visitorCookie(setCookie: string | string[] | undefined): string {
  if (!setCookie) throw new Error('Expected visitor credential cookie.');
  const value = Array.isArray(setCookie) ? setCookie[0]! : setCookie;
  return value.split(';', 1)[0]!;
}

describe('storefront messaging API', () => {
  it('attaches support context only with both shopper and visitor authority', async () => {
    const origin = config.storefrontBaseUrl;
    const shopperAuth = createShopperAuth(config, database, async () => {});
    const email = `shopper-support-${crypto.randomUUID()}@example.test`;
    const account = await shopperAuth.api.signUpEmail({
      body: {
        email,
        password: 'fixture-password-long-enough-19',
        name: 'Support shopper',
      },
    });
    const user = account.user;
    await sql`update iam.users set email_verified=true where id=${user.id}::uuid`.execute(
      database.db,
    );
    const signed = await app.inject({
      method: 'POST',
      url: '/shopper-auth/sign-in/email',
      headers: { origin },
      payload: { email, password: 'fixture-password-long-enough-19' },
    });
    expect(signed.statusCode, signed.body).toBe(200);
    const cookieValue = signed.cookies.find((cookie) =>
      cookie.name.includes('maevelle-shopper.session_token'),
    );
    expect(cookieValue).toBeDefined();
    const shopperCookie = cookieValue!.name + '=' + cookieValue!.value;
    const current = await app.inject({
      url: '/storefront/v1/shopper/session',
      headers: { cookie: shopperCookie },
    });
    expect(current.statusCode, current.body).toBe(200);
    const session = await app.inject({
      method: 'POST',
      url: '/storefront/v1/chat/session',
      headers: { origin },
      payload: { context: { pageType: 'OTHER', path: '/account' } },
    });
    expect(session.statusCode, session.body).toBe(201);
    const conversation = session.json().data.conversation;
    const path = '/storefront/v1/chat/conversations/' + conversation.id + '/account-support';
    const visitor = visitorCookie(session.headers['set-cookie']);
    const attach = (cookie: string, payload: object = {}) =>
      app.inject({
        method: 'POST',
        url: path,
        headers: { origin, cookie, 'x-shopper-partition': current.json().data.partition },
        payload,
      });
    expect((await attach(visitor)).statusCode).toBe(401);
    expect((await attach(shopperCookie)).statusCode).toBe(401);
    const combined = visitor + '; ' + shopperCookie;
    expect((await attach(combined, { orderId: crypto.randomUUID() })).statusCode).toBe(404);
    const attached = await attach(combined);
    expect(attached.statusCode, attached.body).toBe(200);
    expect((await attach(combined)).statusCode).toBe(200);
    const future = await app.inject({
      url: '/storefront/v1/chat/events?cursor=9223372036854775808',
      headers: { cookie: combined },
    });
    expect(future.statusCode, future.body).toBe(410);
    expect(future.json()).toMatchObject({ error: { code: 'EVENT_CURSOR_EXPIRED' } });

    const otherEmail = `another-shopper-support-${crypto.randomUUID()}@example.test`;
    const other = await shopperAuth.api.signUpEmail({
      body: {
        email: otherEmail,
        password: 'fixture-password-long-enough-19',
        name: 'Other support shopper',
      },
    });
    await sql`update iam.users set email_verified=true where id=${other.user.id}::uuid`.execute(
      database.db,
    );
    const otherLogin = await app.inject({
      method: 'POST',
      url: '/shopper-auth/sign-in/email',
      headers: { origin },
      payload: { email: otherEmail, password: 'fixture-password-long-enough-19' },
    });
    expect(otherLogin.statusCode, otherLogin.body).toBe(200);
    const otherSession = otherLogin.cookies.find((cookie) =>
      cookie.name.includes('maevelle-shopper.session_token'),
    )!;
    const shopperOtherCookie = otherSession.name + '=' + otherSession.value;
    const otherScope = await app.inject({
      url: '/storefront/v1/shopper/session',
      headers: { cookie: shopperOtherCookie },
    });
    expect(otherScope.statusCode, otherScope.body).toBe(200);
    const conflicting = await app.inject({
      method: 'POST',
      url: path,
      headers: {
        origin,
        cookie: visitor + '; ' + shopperOtherCookie,
        'x-shopper-partition': otherScope.json().data.partition,
      },
      payload: {},
    });
    expect(conflicting.statusCode, conflicting.body).toBe(401);
    const privateHistory = '/storefront/v1/chat/conversations/' + conversation.id + '/messages';
    expect(
      (await app.inject({ url: privateHistory, headers: { cookie: visitor } })).statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ url: privateHistory, headers: { cookie: combined } })).statusCode,
    ).toBe(200);
    const newGuest = await app.inject({
      method: 'POST',
      url: '/storefront/v1/chat/session',
      headers: { origin, cookie: visitor },
      payload: {},
    });
    expect(newGuest.statusCode, newGuest.body).toBe(201);
    expect(newGuest.json().data.conversation.id).not.toBe(conversation.id);
    const rows = await sql<{
      count: number;
    }>`select count(*)::int count from customers.shopper_support_cases
      where shopper_user_id=${user.id}::uuid and conversation_id=${conversation.id}::uuid`.execute(
      database.db,
    );
    expect(rows.rows[0]?.count).toBe(1);
  });

  it('creates a protected visitor session and exposes canonical history with conflict semantics', async () => {
    const session = await app.inject({
      method: 'POST',
      url: '/storefront/v1/chat/session',
      headers: { origin: config.storefrontBaseUrl },
      payload: { context: { pageType: 'OTHER', path: '/support' } },
    });
    expect(session.statusCode).toBe(201);
    expect(session.headers['set-cookie']).toContain('HttpOnly');
    expect(session.headers['set-cookie']).toContain('SameSite=Lax');
    const cookie = visitorCookie(session.headers['set-cookie']);
    const conversationId = session.json().data.conversation.id as string;

    const anonymousHistory = await app.inject({
      method: 'GET',
      url: `/storefront/v1/chat/conversations/${conversationId}/messages`,
    });
    expect(anonymousHistory.statusCode).toBe(401);

    const unread = await app.inject({ url: '/storefront/v1/chat/unread', headers: { cookie } });
    expect(unread.json()).toEqual({ data: { unreadCount: 0 } });
    expect(unread.headers['cache-control']).toBe('private, no-store');
    const anonymousUnread = await app.inject({ url: '/storefront/v1/chat/unread' });
    expect(anonymousUnread.json()).toEqual({ data: { unreadCount: 0 } });
    expect(anonymousUnread.headers['set-cookie']).toBeUndefined();

    const idempotencyKey = crypto.randomUUID();
    const clientMessageId = crypto.randomUUID();
    const sent = await app.inject({
      method: 'POST',
      url: `/storefront/v1/chat/conversations/${conversationId}/messages`,
      headers: {
        cookie,
        origin: config.storefrontBaseUrl,
        'idempotency-key': idempotencyKey,
      },
      payload: { clientMessageId, text: 'Hello support' },
    });
    expect(sent.statusCode).toBe(202);

    const replay = await app.inject({
      method: 'POST',
      url: `/storefront/v1/chat/conversations/${conversationId}/messages`,
      headers: {
        cookie,
        origin: config.storefrontBaseUrl,
        'idempotency-key': idempotencyKey,
      },
      payload: { clientMessageId, text: 'Hello support' },
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().data.id).toBe(sent.json().data.id);

    const conflict = await app.inject({
      method: 'POST',
      url: `/storefront/v1/chat/conversations/${conversationId}/messages`,
      headers: {
        cookie,
        origin: config.storefrontBaseUrl,
        'idempotency-key': idempotencyKey,
      },
      payload: { clientMessageId, text: 'Changed input' },
    });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    const history = await app.inject({
      method: 'GET',
      url: `/storefront/v1/chat/conversations/${conversationId}/messages`,
      headers: { cookie },
    });
    expect(history.statusCode).toBe(200);
    expect(history.json().data).toEqual([
      expect.objectContaining({ id: sent.json().data.id, text: 'Hello support' }),
    ]);

    await sql`update messaging.conversations set status='CLOSED',closed_at=now() where id=${conversationId}`.execute(database.db);
    const detail = await app.inject({ url: `/storefront/v1/chat/conversations/${conversationId}`, headers: { cookie } });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().data).toMatchObject({ id: conversationId, status: 'CLOSED' });
    const unauthenticated = await app.inject({ url: `/storefront/v1/chat/conversations/${conversationId}` });
    expect(unauthenticated.statusCode).toBe(401);
    const feedback = await app.inject({
      method: 'POST', url: `/storefront/v1/chat/conversations/${conversationId}/feedback`,
      headers: { cookie, origin: config.storefrontBaseUrl }, payload: { rating: 'NEEDS_FOLLOW_UP' },
    });
    expect(feedback.statusCode).toBe(200);
    const rated = await app.inject({ url: `/storefront/v1/chat/conversations/${conversationId}`, headers: { cookie } });
    expect(rated.json().data.feedback).toMatchObject({ rating: 'NEEDS_FOLLOW_UP' });
  });

  it('rejects cross-origin mutations before creating a visitor credential', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/storefront/v1/chat/session',
      headers: { origin: 'https://attacker.example' },
      payload: {},
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('ORIGIN_REJECTED');
    expect(response.headers['set-cookie']).toBeUndefined();

    const malformed = await app.inject({
      method: 'POST',
      url: '/storefront/v1/chat/session',
      headers: { origin: 'not a valid origin' },
      payload: {},
    });
    expect(malformed.statusCode).toBe(403);
    expect(malformed.json().error.code).toBe('ORIGIN_REJECTED');

    const trustedAlternate = await app.inject({
      method: 'POST',
      url: '/storefront/v1/chat/session',
      headers: { origin: 'http://localhost:3000' },
      payload: {},
    });
    expect(trustedAlternate.statusCode).toBe(201);
    expect(trustedAlternate.json().data.conversation).toBeDefined();
  });

  it('authorizes, verifies, and completes a visitor-owned local image upload', async () => {
    const session = await app.inject({
      method: 'POST',
      url: '/storefront/v1/chat/session',
      headers: { origin: config.storefrontBaseUrl },
      payload: {},
    });
    const cookie = visitorCookie(session.headers['set-cookie']);
    const conversationId = session.json().data.conversation.id as string;
    const checksum = createHash('sha256').update(tinyPng).digest('hex');
    const initialized = await app.inject({
      method: 'POST',
      url: '/storefront/v1/chat/uploads',
      headers: { cookie, origin: config.storefrontBaseUrl },
      payload: {
        conversationId,
        fileName: 'question.png',
        mimeType: 'image/png',
        byteSize: tinyPng.length,
        sha256: checksum,
      },
    });
    expect(initialized.statusCode).toBe(201);
    expect(initialized.json().data.upload).toMatchObject({
      strategy: 'API_PROXY',
      method: 'PUT',
    });
    const uploadId = initialized.json().data.id as string;
    const content = await app.inject({
      method: 'PUT',
      url: `/storefront/v1/chat/uploads/${uploadId}/content`,
      headers: {
        cookie,
        origin: config.storefrontBaseUrl,
        ...initialized.json().data.upload.headers,
      },
      payload: tinyPng,
    });
    expect(content.statusCode, content.body).toBe(204);
    const completed = await app.inject({
      method: 'POST',
      url: `/storefront/v1/chat/uploads/${uploadId}/complete`,
      headers: { cookie, origin: config.storefrontBaseUrl },
    });
    expect(completed.statusCode).toBe(202);
    expect(completed.json().data).toMatchObject({ id: uploadId, status: 'PROCESSING' });
  });

  it('auto-links signed-in shoppers, serves conversation history, and revokes on logout without shopper cookie', async () => {
    const origin = config.storefrontBaseUrl;
    const shopperAuth = createShopperAuth(config, database, async () => {});
    const email = `shopper-history-${crypto.randomUUID()}@example.test`;
    const account = await shopperAuth.api.signUpEmail({
      body: {
        email,
        password: 'fixture-password-long-enough-19',
        name: 'Nadia Islam',
      },
    });
    await sql`update iam.users set email_verified=true where id=${account.user.id}::uuid`.execute(
      database.db,
    );
    const login = await app.inject({
      method: 'POST',
      url: '/shopper-auth/sign-in/email',
      headers: { origin },
      payload: { email, password: 'fixture-password-long-enough-19' },
    });
    expect(login.statusCode, login.body).toBe(200);
    const shopperCookieObj = login.cookies.find((c) =>
      c.name.includes('maevelle-shopper.session_token'),
    )!;
    const shopperCookie = shopperCookieObj.name + '=' + shopperCookieObj.value;

    // Signed-in shopper starts chat -> receives customer summary & linked session
    const chatSession = await app.inject({
      method: 'POST',
      url: '/storefront/v1/chat/session',
      headers: { origin, cookie: shopperCookie },
      payload: { context: { pageType: 'HOME', path: '/' } },
    });
    expect(chatSession.statusCode, chatSession.body).toBe(201);
    const data = chatSession.json().data;
    expect(data.session.isCustomerLinked).toBe(true);
    expect(data.customer).toMatchObject({ firstName: 'Nadia', isVerified: true });

    const chatCookie = visitorCookie(chatSession.headers['set-cookie']);
    const combined = `${chatCookie}; ${shopperCookie}`;

    const sent = await app.inject({
      method: 'POST',
      url: `/storefront/v1/chat/conversations/${data.conversation.id}/messages`,
      headers: { origin, cookie: combined, 'idempotency-key': crypto.randomUUID() },
      payload: { clientMessageId: crypto.randomUUID(), text: 'Hi from logged-in account' },
    });
    expect(sent.statusCode).toBe(202);

    // History endpoint returns the conversation
    const history = await app.inject({
      method: 'GET',
      url: '/storefront/v1/chat/conversations',
      headers: { cookie: combined },
    });
    expect(history.statusCode, history.body).toBe(200);
    expect(history.json().data).toEqual([
      expect.objectContaining({
        id: data.conversation.id,
        lastMessagePreview: 'Hi from logged-in account',
      }),
    ]);

    // Without shopper cookie, reading linked account chat fails closed (401)
    const blocked = await app.inject({
      method: 'GET',
      url: '/storefront/v1/chat/conversations',
      headers: { cookie: chatCookie },
    });
    expect(blocked.statusCode).toBe(401);

    // Logout teardown succeeds even when only the visitor chat cookie is sent
    const ended = await app.inject({
      method: 'DELETE',
      url: '/storefront/v1/chat/session',
      headers: { origin, cookie: chatCookie },
    });
    expect(ended.statusCode).toBe(204);

    // After revocation, the old chat cookie cannot access history even with shopper cookie
    const afterRevoke = await app.inject({
      method: 'GET',
      url: '/storefront/v1/chat/conversations',
      headers: { cookie: combined },
    });
    expect(afterRevoke.statusCode).toBe(401);
  });
});
