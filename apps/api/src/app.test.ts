import { afterAll, describe, expect, it, vi } from 'vitest';

import { createDatabase, type DatabaseClient } from '@maevelle/database';

import { buildApi } from './app.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
let configuredDatabase: DatabaseClient | undefined;

function databaseForConfiguredApi() {
  if (!testDatabaseUrl) throw new Error('Configured API tests require TEST_DATABASE_URL.');
  return (configuredDatabase ??= createDatabase({ connectionString: testDatabaseUrl, maxConnections: 2 }));
}

afterAll(async () => configuredDatabase?.close());

function createDatabaseStub(ping: DatabaseClient['ping']): DatabaseClient {
  const queryBuilder = {
    selectAll: () => queryBuilder,
    select: () => queryBuilder,
    where: () => queryBuilder,
    innerJoin: () => queryBuilder,
    leftJoin: () => queryBuilder,
    limit: () => queryBuilder,
    offset: () => queryBuilder,
    orderBy: () => queryBuilder,
    execute: vi.fn().mockResolvedValue([]),
    executeTakeFirst: vi.fn().mockResolvedValue(undefined),
  };
  return {
    db: {
      selectFrom: () => queryBuilder,
      insertInto: () => queryBuilder,
      updateTable: () => queryBuilder,
      deleteFrom: () => queryBuilder,
    } as unknown as DatabaseClient['db'],
    ping,
    close: vi.fn().mockResolvedValue(undefined),
  };
}

describe('API health endpoints', () => {
  it('reports liveness without calling PostgreSQL', async () => {
    const database = createDatabaseStub(vi.fn().mockResolvedValue(undefined));
    const app = buildApi({ database, logger: false });

    const response = await app.inject({ method: 'GET', url: '/health/live' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
    expect(response.headers['x-request-id']).toBeDefined();
    expect(database.ping).not.toHaveBeenCalled();
    await app.close();
  });

  it('reports readiness when PostgreSQL is available', async () => {
    const database = createDatabaseStub(vi.fn().mockResolvedValue(undefined));
    const app = buildApi({ database, logger: false });

    const response = await app.inject({ method: 'GET', url: '/health/ready' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
    expect(response.headers['x-request-id']).toBeDefined();
    expect(database.ping).toHaveBeenCalledOnce();
    await app.close();
  });

  it('sanitizes PostgreSQL readiness failures', async () => {
    const database = createDatabaseStub(
      vi.fn().mockRejectedValue(new Error('password authentication failed for secret user')),
    );
    const app = buildApi({ database, logger: false });

    const response = await app.inject({ method: 'GET', url: '/health/ready' });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'unavailable' });
    expect(response.body).not.toContain('password authentication failed');
    await app.close();
  });
});

describe('API hardening foundation', () => {
  it('streams local Media proxy content past the ordinary JSON body limit', async () => {
    const database = createDatabaseStub(vi.fn().mockResolvedValue(undefined));
    const app = buildApi({ database, logger: false });
    app.put('/test/stream-media', async (request) => {
      let byteSize = 0;
      for await (const chunk of request.body as NodeJS.ReadableStream) byteSize += Buffer.byteLength(chunk);
      return { byteSize };
    });
    const response = await app.inject({ method: 'PUT', url: '/test/stream-media',
      headers: { 'content-type': 'application/x-maevelle-media-upload' },
      payload: Buffer.alloc(2 * 1024 * 1024),
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ byteSize: 2 * 1024 * 1024 });
    await app.close();
  });
  it('routes storefront-sized product handles without rejecting the path parameter', async () => {
    const database = createDatabaseStub(vi.fn().mockResolvedValue(undefined));
    const app = buildApi({ database, logger: false });
    const handle =
      'flower-hairpin-side-clip-super-fairy-side-hairpin-for-women-2026-new-high-end-artificial-flower-hair-accessory-seaside-hair-ornament-62329587';
    app.get('/test/products/:handle', async (request) => request.params);

    const response = await app.inject({ method: 'GET', url: `/test/products/${handle}` });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ handle });
    await app.close();
  });

  it.skipIf(!testDatabaseUrl)('validates Product overview updates and protects valid requests', async () => {
    const database = databaseForConfiguredApi();
    const app = buildApi({
      database,
      logger: false,
      config: {
        nodeEnv: 'test',
        databaseUrl: 'postgresql://test',
        testDatabaseUrl: 'postgresql://test',
        databasePoolMax: 1,
        apiHost: '127.0.0.1',
        apiPort: 3000,
        logLevel: 'error',
        workerHeartbeatIntervalMs: 1000,
        betterAuthSecret: 'x'.repeat(32),
        authEncryptionKey: Buffer.alloc(32).toString('base64'),
        authBaseUrl: 'https://admin.maevelle.example/api',
        authTrustedOrigins: ['http://localhost:3000'],
        authTotpIssuer: 'Maevelle',
        authTotpChallengeSeconds: 600,
        authTotpMaxFailedAttempts: 10,
        authTotpLockSeconds: 900,
        mediaStorageProvider: 'local',
        mediaStoragePath: 'var/media',
        mediaStorageRegion: 'auto',
        mediaPrivateBucket: 'private',
        mediaPublicBucket: 'public',
        mediaStorageForcePathStyle: true,
        mediaMaxUploadBytes: 1024,
        mediaUploadExpirySeconds: 900,
        storefrontOrganizationCode: 'maevelle',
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
      },
    });
    const productId = '018f1f77-6b10-7cc0-9b11-4fefab124000';
    const empty = await app.inject({
      method: 'PATCH',
      url: `/admin/catalog/products/${productId}`,
      payload: {},
    });
    expect(empty.statusCode).toBe(400);
    expect(empty.json()).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });

    const invalidType = await app.inject({
      method: 'PATCH',
      url: `/admin/catalog/products/${productId}`,
      payload: { productTypeId: 'not-a-product-type' },
    });
    expect(invalidType.statusCode).toBe(400);

    const protectedRequest = await app.inject({
      method: 'PATCH',
      url: `/admin/catalog/products/${productId}`,
      headers: { 'if-match': '"1"' },
      payload: { title: 'Updated Product' },
    });
    expect(protectedRequest.statusCode).toBe(401);

    const invalidCategories = await app.inject({
      method: 'PUT',
      url: `/admin/catalog/products/${productId}/categories`,
      headers: { 'if-match': '"1"' },
      payload: { categoryIds: ['not-a-category'] },
    });
    expect(invalidCategories.statusCode).toBe(400);

    const invalidAttributes = await app.inject({
      method: 'PUT',
      url: `/admin/catalog/products/${productId}/attributes`,
      headers: { 'if-match': '"1"' },
      payload: {
        values: [
          {
            attributeDefinitionId: '018f1f77-6b10-7cc0-9b11-4fefab124001',
            value: { unsafe: true },
          },
        ],
      },
    });
    expect(invalidAttributes.statusCode).toBe(400);

    const invalidContent = await app.inject({
      method: 'PUT',
      url: `/admin/catalog/products/${productId}/content`,
      headers: { 'if-match': '"1"' },
      payload: {
        informationGroups: [{ title: 'Care', items: [] }],
        faqs: [],
        seoTitle: null,
        seoDescription: null,
      },
    });
    expect(invalidContent.statusCode).toBe(400);

    const invalidProductType = await app.inject({
      method: 'PATCH',
      url: '/admin/catalog/product-types/not-a-type',
      payload: { version: 1, name: 'Dress', status: 'ACTIVE' },
    });
    expect(invalidProductType.statusCode).toBe(400);

    const invalidAttribute = await app.inject({
      method: 'POST',
      url: `/admin/catalog/product-types/${productId}/attributes`,
      payload: {
        code: 'Fabric Family',
        name: 'Fabric family',
        valueType: 'REFERENCE',
        scope: 'PRODUCT',
      },
    });
    expect(invalidAttribute.statusCode).toBe(400);

    const protectedDefinitions = await app.inject({
      method: 'GET',
      url: '/admin/catalog/product-type-definitions',
    });
    expect(protectedDefinitions.statusCode).toBe(401);

    const protectedReservations = await app.inject({
      method: 'GET',
      url: '/admin/inventory/reservations',
    });
    expect(protectedReservations.statusCode).toBe(401);

    const protectedReservationRelease = await app.inject({
      method: 'POST',
      url: `/admin/inventory/reservations/${productId}/release`,
      headers: { 'idempotency-key': crypto.randomUUID() },
    });
    expect(protectedReservationRelease.statusCode).toBe(401);

    const protectedPaymentPolicy = await app.inject({
      method: 'PUT',
      url: '/admin/payments/methods/BKASH_MANUAL',
      payload: {
        name: 'bKash',
        status: 'ACTIVE',
        displayOrder: 1,
        paymentWindowMinutes: 60,
      },
    });
    expect(protectedPaymentPolicy.statusCode).toBe(401);

    const invalidMatrix = await app.inject({
      method: 'GET',
      url: '/admin/catalog/products/not-a-product/variant-matrix',
    });
    expect(invalidMatrix.statusCode).toBe(400);

    const protectedMatrix = await app.inject({
      method: 'GET',
      url: `/admin/catalog/products/${productId}/variant-matrix?page=1&pageSize=25`,
    });
    expect(protectedMatrix.statusCode).toBe(401);

    const protectedCategories = await app.inject({
      method: 'PUT',
      url: `/admin/catalog/products/${productId}/categories`,
      headers: { 'if-match': '"1"' },
      payload: { categoryIds: [] },
    });
    expect(protectedCategories.statusCode).toBe(401);
    await app.close();
  });

  it.skipIf(!testDatabaseUrl)('sets browser hardening headers and rejects an untrusted Admin mutation origin', async () => {
    const database = databaseForConfiguredApi();
    const app = buildApi({
      database,
      logger: false,
      config: {
        nodeEnv: 'test',
        databaseUrl: 'postgresql://test',
        testDatabaseUrl: 'postgresql://test',
        databasePoolMax: 1,
        apiHost: '127.0.0.1',
        apiPort: 3000,
        logLevel: 'error',
        workerHeartbeatIntervalMs: 1000,
        betterAuthSecret: 'x'.repeat(32),
        authEncryptionKey: Buffer.alloc(32).toString('base64'),
        authBaseUrl: 'https://admin.maevelle.example/api',
        authTrustedOrigins: ['http://localhost:3000'],
        authTotpIssuer: 'Maevelle',
        authTotpChallengeSeconds: 600,
        authTotpMaxFailedAttempts: 10,
        authTotpLockSeconds: 900,
        mediaStorageProvider: 'local',
        mediaStoragePath: 'var/media',
        mediaStorageRegion: 'auto',
        mediaPrivateBucket: 'private',
        mediaPublicBucket: 'public',
        mediaStorageForcePathStyle: true,
        mediaMaxUploadBytes: 1024,
        mediaUploadExpirySeconds: 900,
        storefrontOrganizationCode: 'maevelle',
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
      },
    });
    const publicResponse = await app.inject({ method: 'GET', url: '/health/live' });
    expect(publicResponse.headers['x-content-type-options']).toBe('nosniff');
    expect(publicResponse.headers['x-frame-options']).toBe('DENY');
    const hostile = await app.inject({
      method: 'POST',
      url: '/admin/catalog/products',
      headers: { origin: 'https://attacker.example' },
      payload: {},
    });
    expect(hostile.statusCode).toBe(403);
    expect(hostile.json()).toMatchObject({ error: { code: 'ORIGIN_REJECTED' } });
    const malformed = await app.inject({
      method: 'GET',
      url: '/storefront/v1/categories?organizationId=',
    });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json()).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
    const notFound = await app.inject({
      method: 'GET',
      url: '/non-existent-api-route',
    });
    expect(notFound.statusCode).toBe(404);
    expect(notFound.json()).toMatchObject({
      error: { code: 'NOT_FOUND', message: expect.stringContaining('not found') },
    });
    await app.close();
  });

  it('bounds abuse-sensitive authentication traffic', async () => {
    const database = createDatabaseStub(vi.fn().mockResolvedValue(undefined));
    const app = buildApi({ database, logger: false });
    let response;
    for (let index = 0; index < 21; index += 1)
      response = await app.inject({ method: 'POST', url: '/auth/sign-in/email', payload: {} });
    expect(response?.statusCode).toBe(429);
    expect(response?.headers['retry-after']).toBeDefined();
    await app.close();
  });

  it.skipIf(!testDatabaseUrl)('rejects Resend webhooks when secret is unconfigured or headers are invalid', async () => {
    const database = databaseForConfiguredApi();
    const baseConfig = {
      nodeEnv: 'test' as const,
      databaseUrl: 'postgresql://test',
      testDatabaseUrl: 'postgresql://test',
      databasePoolMax: 1,
      apiHost: '127.0.0.1',
      apiPort: 3000,
      logLevel: 'error' as const,
      workerHeartbeatIntervalMs: 1000,
      betterAuthSecret: 'x'.repeat(32),
      authEncryptionKey: Buffer.alloc(32).toString('base64'),
      authBaseUrl: 'https://admin.maevelle.example/api',
      authTrustedOrigins: ['http://localhost:3000'],
      authTotpIssuer: 'Maevelle',
      authTotpChallengeSeconds: 600,
      authTotpMaxFailedAttempts: 10,
      authTotpLockSeconds: 900,
      mediaStorageProvider: 'local' as const,
      mediaStoragePath: 'var/media',
      mediaStorageRegion: 'auto',
      mediaPrivateBucket: 'private',
      mediaPublicBucket: 'public',
      mediaStorageForcePathStyle: true,
      mediaMaxUploadBytes: 1024,
      mediaUploadExpirySeconds: 900,
      storefrontOrganizationCode: 'maevelle',
      storefrontBaseUrl: 'http://localhost:3001',
      storefrontInternalApiUrl: 'http://127.0.0.1:3000',
      emailEnabled: true,
      emailProvider: 'resend' as const,
      emailEnvironment: 'test' as const,
      emailFromName: 'Maevelle',
      emailFromAddress: 'orders@maevelle.example',
      emailReplyTo: 'support@example.test',
      emailResendMaxRequestsPerSecond: 2,
      emailAllowedTestRecipients: [],
      smsEnabled: false,
      smsProvider: 'none' as const,
      smsEnvironment: 'test' as const,
      smsTestMode: true,
      smsAllowedTestRecipients: [],
      smsSenderType: 'PROVIDER_DEFAULT' as const,
      smsMaxPerTick: 20,
      metaOAuthScopes: [],
      metaRequestTimeoutMs: 10_000,
    };

    const unconfiguredApp = buildApi({
      database,
      logger: false,
      config: baseConfig,
    });

    const unconfiguredResponse = await unconfiguredApp.inject({
      method: 'POST',
      url: '/webhooks/resend',
      payload: { type: 'email.delivered' },
    });
    expect(unconfiguredResponse.statusCode).toBe(503);
    expect(unconfiguredResponse.json()).toMatchObject({
      error: { code: 'WEBHOOK_NOT_CONFIGURED' },
    });
    await unconfiguredApp.close();

    const configuredApp = buildApi({
      database,
      logger: false,
      config: {
        ...baseConfig,
        resendApiKey: 're_test_key_123',
        resendWebhookSecret: 'whsec_test_secret_12345',
      },
    });

    const missingHeadersResponse = await configuredApp.inject({
      method: 'POST',
      url: '/webhooks/resend',
      payload: { type: 'email.delivered' },
    });
    expect(missingHeadersResponse.statusCode).toBe(400);
    expect(missingHeadersResponse.json()).toMatchObject({
      error: { code: 'INVALID_WEBHOOK', message: 'Webhook signature headers are missing.' },
    });

    const invalidSignatureResponse = await configuredApp.inject({
      method: 'POST',
      url: '/webhooks/resend',
      headers: {
        'svix-id': 'msg_test_123',
        'svix-timestamp': '1700000000',
        'svix-signature': 'v1,invalidsignaturestring',
      },
      payload: { type: 'email.delivered' },
    });
    expect(invalidSignatureResponse.statusCode).toBe(400);
    expect(invalidSignatureResponse.json()).toMatchObject({
      error: { code: 'INVALID_WEBHOOK', message: 'Webhook signature is invalid.' },
    });

    const protectedDiagnostics = await configuredApp.inject({
      method: 'GET',
      url: '/admin/email/diagnostics',
    });
    expect(protectedDiagnostics.statusCode).toBe(401);

    const protectedOperations = await configuredApp.inject({
      method: 'GET',
      url: '/admin/email/operations',
    });
    expect(protectedOperations.statusCode).toBe(401);

    const protectedPolicies = await configuredApp.inject({
      method: 'GET',
      url: '/admin/email/policies',
    });
    expect(protectedPolicies.statusCode).toBe(401);

    const protectedSuppressions = await configuredApp.inject({
      method: 'GET',
      url: '/admin/email/suppressions',
    });
    expect(protectedSuppressions.statusCode).toBe(401);

    await configuredApp.close();
  });
});
