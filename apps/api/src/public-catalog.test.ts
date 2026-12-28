import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { parseConfig } from '@maevelle/config';
import { createDatabase, sql } from '@maevelle/database';
import { createOrganization } from '@maevelle/database/platform';
import { buildApi } from './app.js';

const databaseUrl = process.env.TEST_DATABASE_URL!;
const database = createDatabase({ connectionString: databaseUrl, maxConnections: 4 });
const code = `catalog-api-${crypto.randomUUID().slice(0, 8)}`;
const secret = 'synthetic-public-catalog-test-secret-with-sufficient-length';
const app = buildApi({
  database,
  config: parseConfig({
    NODE_ENV: 'test',
    DATABASE_URL: databaseUrl,
    TEST_DATABASE_URL: databaseUrl,
    BETTER_AUTH_SECRET: secret,
    AUTH_ENCRYPTION_KEY: Buffer.alloc(32, 13).toString('base64'),
    STOREFRONT_ORGANIZATION_CODE: code,
  }),
  logger: false,
});

let publicId: string;
let foreignId: string;

beforeAll(async () => {
  const tenant = {
    displayName: 'Synthetic discovery store',
    timezone: 'Asia/Dhaka',
    defaultLocale: 'bn-BD',
    defaultCurrency: 'BDT',
  } as const;
  publicId = (await createOrganization(database.db, { ...tenant, code })).id;
  foreignId = (await createOrganization(database.db, { ...tenant, code: `${code}-private` })).id;
  await sql`
    insert into catalog.categories (organization_id, handle, name)
    values (${publicId}, 'clothing', 'Clothing'), (${foreignId}, 'clothing', 'Private category')
  `.execute(database.db);
});

afterAll(async () => {
  await app.close();
  await database.close();
});

it('uses the configured public tenant on discovery and preserves the legacy envelope', async () => {
  const legacy = await app.inject(`/storefront/v1/search?organizationId=${publicId}&sort=NEWEST`);
  expect(legacy.statusCode).toBe(200);
  expect(legacy.headers['cache-control']).toBe('public, max-age=30, stale-while-revalidate=120');
  expect(legacy.headers.etag).toMatch(/^W\/"[0-9a-f]{24}"$/);
  const notModified = await app.inject({
    url: `/storefront/v1/search?organizationId=${publicId}&sort=NEWEST`,
    headers: { 'if-none-match': String(legacy.headers.etag) },
  });
  expect(notModified.statusCode).toBe(304);
  expect(notModified.body).toBe('');
  expect(legacy.json()).toMatchObject({
    data: { page: 1, pageSize: 24, total: 0, items: [], filters: { availability: [] } },
  });
  const category = await app.inject('/storefront/v1/categories/resolve?path=clothing');
  expect(category.statusCode).toBe(200);
  expect(category.json()).toMatchObject({
    data: { category: { name: 'Clothing' }, ancestors: [] },
  });
  for (const path of [
    'search',
    'categories',
    'categories/resolve',
    'products',
    'products/test',
    'products/test/size-guide',
  ]) {
    const result = await app.inject(
      `/storefront/v1/${path}?organizationId=${foreignId}&path=clothing`,
    );
    expect(result.statusCode).toBe(404);
    expect(result.body).not.toContain('Private category');
  }
});

it('accepts repeated facets and rejects invalid selectors and excessive query cost', async () => {
  const valid = await app.inject(
    '/storefront/v1/search?facet=option:size=m&facet=option:size=l&facet=color=blue&sort=RECOMMENDED',
  );
  expect(valid.statusCode).toBe(200);
  expect(valid.json().data.applied).toMatchObject({
    sort: 'RECOMMENDED',
    facets: [
      { key: 'option:size', values: ['m', 'l'] },
      { key: 'color', values: ['blue'] },
    ],
  });
  const single = await app.inject('/storefront/v1/search?facet=color=blue');
  expect(single.statusCode).toBe(200);
  for (const query of [
    'categoryId=bad',
    'page=501',
    'pageSize=49',
    'minimumPrice=500&maximumPrice=499.9999',
    'facet=cost=100',
    `categoryPath=clothing&categoryId=${publicId}`,
  ]) {
    const result = await app.inject(`/storefront/v1/search?${query}`);
    expect(result.statusCode).toBe(400);
    expect(result.json().error.code).toBe('VALIDATION_FAILED');
  }
});

it('rate limits different search terms without writing a caller bucket to PostgreSQL', async () => {
  const ip = '192.0.2.18';
  const key = createHmac('sha256', secret)
    .update(`shopper-rate:v1:${ip}:/storefront/v1/search`)
    .digest('hex');
  const readLegacyCounter = () => sql`select counter_value, expires_at from iam.auth_kv_store
    where key_hash=${key}`.execute(database.db);
  const { rows: before } = await readLegacyCounter();
  const normal = await app.inject({ url: '/storefront/v1/search?q=standard', remoteAddress: ip });
  expect(normal.statusCode).toBe(200);
  for (let attempt = 0; attempt < 650; attempt++) {
    const result = await app.inject({
      url: '/storefront/v1/search?page=0&q=term-' + attempt,
      remoteAddress: ip,
    });
    if (result.statusCode === 429) break;
    expect(result.statusCode).toBe(400);
  }
  const limited = await app.inject({ url: '/storefront/v1/search?q=new-term', remoteAddress: ip });
  expect(limited.statusCode).toBe(429);
  expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
  expect((await readLegacyCounter()).rows).toEqual(before);
});
