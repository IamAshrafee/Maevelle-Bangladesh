import { afterAll, beforeAll, expect, it } from 'vitest';
import { parseConfig } from '@maevelle/config';
import { createDatabase, sql } from '@maevelle/database';
import { saveCatalogProductWorkspace } from '@maevelle/database/catalog';
import {
  createOrganization,
  createOwnerMembership,
  createStandardMembership,
} from '@maevelle/database/platform';
import { buildApi } from './app.js';
import { createAuth } from './auth/auth.js';

const databaseUrl = process.env.TEST_DATABASE_URL!;
const database = createDatabase({ connectionString: databaseUrl, maxConnections: 8 });
const code = `merchandising-api-${crypto.randomUUID().slice(0, 8)}`;
const config = parseConfig({
  NODE_ENV: 'test',
  BETTER_AUTH_URL: 'http://localhost:3000',
  DATABASE_URL: databaseUrl,
  TEST_DATABASE_URL: databaseUrl,
  BETTER_AUTH_SECRET: 'synthetic-merchandising-test-secret-with-enough-length',
  AUTH_ENCRYPTION_KEY: Buffer.alloc(32, 27).toString('base64'),
  STOREFRONT_ORGANIZATION_CODE: code,
});
const app = buildApi({ database, config, logger: false });
const { db } = database;
const base = '/admin/catalog/merchandising';
const publicBase = '/storefront/v1';
let organizationId: string;
let foreignOrganizationId: string;
let parentId: string;
let childId: string;
let owner: string;
let editor: string;
let foreignOwner: string;
let high: { id: string; variantId: string };
let low: { id: string; variantId: string };
let draft: { id: string; variantId: string };
let foreign: { id: string; variantId: string };
let priceLocation: string;

async function session(tenantId: string, role: 'owner' | 'editor') {
  const auth = createAuth(config, database, true);
  const email = `merch-${crypto.randomUUID()}@test.local`;
  const password = 'synthetic-merchandising-password';
  const signUp = await auth.api.signUpEmail({ body: { email, password, name: 'Test operator' } });
  const userId = signUp?.user?.id;
  if (typeof userId !== 'string') throw new Error('Synthetic operator sign-up failed.');
  if (role === 'owner') await createOwnerMembership(db, tenantId, userId, 'Test owner');
  else {
    await createStandardMembership(db, tenantId, userId, 'Test editor');
    await sql`
      insert into iam.membership_capability_grants (membership_id, capability_code)
      select membership.id, capability.code from iam.organization_memberships membership
      cross join (values ('catalog.view'), ('catalog.manage')) capability(code)
      where membership.organization_id = ${tenantId} and membership.user_id = ${userId}
    `.execute(db);
  }
  const result = await app.inject({
    method: 'POST',
    url: '/auth/sign-in/email',
    payload: { email, password },
  });
  expect(result.statusCode, result.body).toBe(200);
  return [result.headers['set-cookie']]
    .flat()
    .map((cookie) => cookie?.split(';')[0])
    .join('; ');
}

async function product(tenantId: string, handle: string, published = true) {
  const {
    rows: [row],
  } = await sql<{ id: string; variantId: string }>`
    with family as (
      insert into catalog.products
        (organization_id, product_type_id, handle, title, status, publication_status, published_at)
      select ${tenantId}, id, ${handle}, ${handle}, ${published ? 'ACTIVE' : 'DRAFT'},
        ${published ? 'PUBLISHED' : 'UNPUBLISHED'}, case when ${published} then now() end
      from catalog.product_types where organization_id = ${tenantId} and code = 'shirt'
      returning id
    ), variant as (
      insert into catalog.product_variants (organization_id, product_id, sku, sku_normalized, option_signature)
      select ${tenantId}, id, upper(${handle}), upper(${handle}), 'default' from family returning id, product_id
    )
    select product_id id, id "variantId" from variant
  `.execute(db);
  return row!;
}

async function priceAndStock(variantId: string, amount: number, compareAt: number | null) {
  await sql`
    insert into pricing.price_definitions (organization_id, variant_id, currency_code, amount, compare_at_amount)
    values (${organizationId}, ${variantId}, 'BDT', ${amount}, ${compareAt})
  `.execute(db);
  await sql`
    with item as (
      insert into inventory.inventory_items (organization_id, variant_id)
      values (${organizationId}, ${variantId}) returning id
    )
    insert into inventory.inventory_levels (organization_id, inventory_item_id, location_id, sellable_quantity)
    select ${organizationId}, id, ${priceLocation}, 2 from item
  `.execute(db);
}

beforeAll(async () => {
  const tenant = {
    displayName: 'Merchandising test',
    timezone: 'Asia/Dhaka',
    defaultLocale: 'en-BD',
    defaultCurrency: 'BDT',
  };
  organizationId = (await createOrganization(db, { ...tenant, code })).id;
  foreignOrganizationId = (await createOrganization(db, { ...tenant, code: `${code}-private` })).id;
  await sql`insert into catalog.product_types (organization_id, code, name)
    values (${organizationId}, 'shirt', 'Shirt'), (${foreignOrganizationId}, 'shirt', 'Shirt')`.execute(
    db,
  );
  const {
    rows: [categories],
  } = await sql<{ parent: string; child: string }>`
    with parent as (
      insert into catalog.categories (organization_id, handle, name)
      values (${organizationId}, 'clothing', 'Clothing') returning id
    ), child as (
      insert into catalog.categories (organization_id, handle, name, parent_category_id)
      select ${organizationId}, 'tops', 'Tops', id from parent returning id
    ) select parent.id parent, child.id child from parent cross join child
  `.execute(db);
  parentId = categories!.parent;
  childId = categories!.child;
  high = await product(organizationId, 'tailored-shirt');
  low = await product(organizationId, 'everyday-shirt');
  draft = await product(organizationId, 'future-shirt', false);
  foreign = await product(foreignOrganizationId, 'private-shirt');
  const {
    rows: [location],
  } = await sql<{ location_id: string }>`
    with new_location as (
      insert into warehouse.locations (organization_id, code, name, location_type, status)
      values (${organizationId}, 'MERCH', 'Merch stock', 'WAREHOUSE', 'ACTIVE') returning id
    ) insert into warehouse.location_capabilities (organization_id, location_id, capability_code)
      select ${organizationId}, id, 'STOCK_HOLDING' from new_location returning location_id
  `.execute(db);
  priceLocation = location!.location_id;
  await priceAndStock(high.variantId, 1500, 1800);
  await priceAndStock(low.variantId, 900, null);
  await sql`insert into catalog.product_categories (organization_id, product_id, category_id)
    values (${organizationId}, ${high.id}, ${childId}), (${organizationId}, ${low.id}, ${parentId})`.execute(
    db,
  );
  owner = await session(organizationId, 'owner');
  editor = await session(organizationId, 'editor');
  foreignOwner = await session(foreignOrganizationId, 'owner');
}, 20_000);

afterAll(async () => {
  await app.close();
  await database.close();
});

it('saves workspace drafts with retry recovery and enforces separate publication and sizing grants', async () => {
  const productType = await sql<{ id: string }>`
    select id::text from catalog.product_types where organization_id = ${organizationId}::uuid
  `.execute(db);
  const payload = {
    title: 'Workspace Draft',
    handle: 'workspace-draft',
    productTypeId: productType.rows[0]!.id,
    variants: [{ sku: 'WORKSPACE-DRAFT-001' }],
  };
  const key = crypto.randomUUID();
  const create = (body: object, cookie = editor, requestKey = key) => app.inject({
    method: 'POST',
    url: '/admin/catalog/products/workspace',
    headers: { cookie, 'idempotency-key': requestKey },
    payload: body,
  });
  expect((await create({ ...payload, targetStatus: 'ACTIVE' })).statusCode).toBe(403);
  expect((await create({ ...payload, sizing: { sizeGuideMode: 'NONE' } })).statusCode).toBe(403);
  expect((await create({ ...payload, attributes: 'invalid' })).statusCode).toBe(400);
  expect((await create({ ...payload, variants: [{ title: 'Missing SKU' }] })).statusCode).toBe(400);
  const saved = await create({ ...payload, targetStatus: 'DRAFT' });
  expect(saved.statusCode, saved.body).toBe(201);
  const { id, version } = saved.json().data;
  const replayed = await create({ ...payload, targetStatus: 'DRAFT' });
  expect(replayed.statusCode, replayed.body).toBe(201);
  expect(replayed.json().data).toMatchObject({ id, version, publicationStatus: 'UNPUBLISHED' });
  const conflict = await create({ ...payload, title: 'Changed draft' });
  expect(conflict.statusCode, conflict.body).toBe(409);
  expect(conflict.json().error.details).toEqual({ savedProductId: id });
  const update = await app.inject({
    method: 'PUT',
    url: `/admin/catalog/products/${id}/workspace`,
    headers: { cookie: editor },
    payload,
  });
  expect(update.statusCode, update.body).toBe(428);
});

function admin(
  path: string,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' = 'GET',
  payload?: object,
  cookie = owner,
) {
  return app.inject({
    method,
    url: `${base}${path}`,
    headers: { cookie },
    ...(payload ? { payload } : {}),
  });
}

async function createCollection(handle: string) {
  const response = await admin('/collections', 'POST', { name: 'Favourites', handle });
  expect(response.statusCode, response.body).toBe(201);
  return response.json().data as { id: string; version: number };
}

async function listing(path: string) {
  const response = await app.inject(`${publicBase}${path}`);
  expect(response.statusCode, response.body).toBe(200);
  expect(response.headers['cache-control']).toBe('public, max-age=30, stale-while-revalidate=120');
  expect(response.headers.etag).toMatch(/^W\/"[0-9a-f]{24}"$/);
  return response.json().data;
}

function ids(data: { items: { id: string }[] }) {
  return data.items.map(({ id }) => id);
}

it('returns a bounded public suggestion projection for prefixes and exact SKUs', async () => {
  const prefix = await app.inject(`${publicBase}/search/suggestions?q=tail`);
  expect(prefix.statusCode, prefix.body).toBe(200);
  expect(prefix.headers['cache-control']).toBe('public, max-age=30, stale-while-revalidate=120');
  expect(prefix.headers.etag).toMatch(/^W\/"[0-9a-f]{24}"$/);
  expect(prefix.json()).toEqual({
    data: [{ id: high.id, handle: 'tailored-shirt', title: 'tailored-shirt' }],
  });

  const sku = await app.inject(`${publicBase}/search/suggestions?q=EVERYDAY-SHIRT`);
  expect(sku.json().data).toEqual([{ id: low.id, handle: 'everyday-shirt', title: 'everyday-shirt' }]);

  for (const term of ['future', 'private']) {
    const hidden = await app.inject(`${publicBase}/search/suggestions?q=${term}`);
    expect(hidden.json()).toEqual({ data: [] });
  }
  const foreignScope = await app.inject(
    `${publicBase}/search/suggestions?q=private&organizationId=${foreignOrganizationId}`,
  );
  expect(foreignScope.statusCode).toBe(404);
  expect((await app.inject(`${publicBase}/search/suggestions?q=%20%20`)).statusCode).toBe(400);
});

it('keeps edits private, publishes a coherent ordered release, resolves aliases and withdraws immediately', async () => {
  const { id, version } = await createCollection('favourites');
  const path = `/collections/${id}`;
  const draftProducts = await admin(`${path}/products`, 'PUT', {
    version,
    productIds: [high.id, low.id],
  });
  expect(draftProducts.statusCode, draftProducts.body).toBe(200);
  expect((await app.inject(`${publicBase}/collections/favourites`)).statusCode).toBe(404);
  const publish = await admin(`${path}/publish`, 'POST', { version: version + 1 });
  expect(publish.statusCode, publish.body).toBe(200);
  expect((await admin(`${path}/publish`, 'POST', { version: version + 1 })).json()).toEqual(
    publish.json(),
  );
  const legacyArchive = await app.inject({
    method: 'PATCH',
    url: `/admin/catalog/vocabulary/COLLECTION/${id}`,
    headers: { cookie: editor },
    payload: { version: version + 2, handle: 'favourites', name: 'Favourites', status: 'ARCHIVED' },
  });
  expect(legacyArchive.statusCode, legacyArchive.body).toBe(409);
  expect(ids(await listing('/collections/favourites/products'))).toEqual([high.id, low.id]);
  expect(ids(await listing('/collections/favourites/products?sort=PRICE_ASC'))).toEqual([
    low.id,
    high.id,
  ]);
  expect(ids(await listing('/collections/favourites/products?page=2&pageSize=1'))).toEqual([
    low.id,
  ]);

  const updated = await admin(path, 'PATCH', {
    version: version + 2,
    handle: 'new-favourites',
    name: 'New Favourites',
  });
  expect(updated.statusCode, updated.body).toBe(200);
  expect((await app.inject(`${publicBase}/collections/new-favourites`)).statusCode).toBe(404);
  const moved = await admin(`${path}/products`, 'PUT', {
    version: version + 3,
    productIds: [low.id, high.id],
  });
  expect(moved.statusCode, moved.body).toBe(200);
  const preview = await admin(`${path}/preview`, 'GET', undefined, editor);
  expect(preview.statusCode, preview.body).toBe(200);
  expect(preview.headers['cache-control']).toContain('private, no-store');
  expect(preview.headers['x-robots-tag']).toBe('noindex');
  expect(ids(preview.json().data.products)).toEqual([low.id, high.id]);
  expect(ids(await listing('/collections/favourites/products'))).toEqual([high.id, low.id]);
  expect((await listing('/collections/favourites')).collection.name).toBe('Favourites');
  const release = await admin(`${path}/publish`, 'POST', { version: version + 4 });
  expect(release.statusCode, release.body).toBe(200);
  expect(await listing('/collections/favourites')).toMatchObject({
    redirectedFrom: 'favourites',
    collection: { handle: 'new-favourites', name: 'New Favourites' },
  });
  expect(ids(await listing('/collections/new-favourites/products'))).toEqual([low.id, high.id]);
  expect((await admin(`${path}/unpublish`, 'POST', { version: version + 5 })).statusCode).toBe(200);
  expect((await app.inject(`${publicBase}/collections/favourites`)).statusCode).toBe(404);
  expect(
    (await admin(`${path}/archive`, 'POST', { version: version + 6 })).json().data.status,
  ).toBe('ARCHIVED');
  const { rows } = await sql`select aggregate_version::integer version from platform.outbox_events
    where organization_id = ${organizationId} and aggregate_id = ${id} and event_type = 'catalog.merchandising.collection.published'
    order by aggregate_version`.execute(db);
  expect(rows).toEqual([{ version: version + 2 }, { version: version + 5 }]);
});

it('rejects foreign, unauthorized, duplicated and ineligible selections, and serializes stale writes', async () => {
  const { id, version } = await createCollection('guarded');
  const path = `/collections/${id}`;
  expect((await admin(`${path}/preview`, 'GET', undefined, '')).statusCode).toBe(401);
  expect((await admin(path, 'GET', undefined, foreignOwner)).statusCode).toBe(404);
  expect(
    (await admin(`${path}/products`, 'PUT', { version, productIds: [foreign.id] })).statusCode,
  ).toBe(422);
  expect(
    (await admin(`${path}/products`, 'PUT', { version, productIds: [low.id, low.id] })).statusCode,
  ).toBe(400);
  const writes = await Promise.all([
    admin(`${path}/products`, 'PUT', { version, productIds: [draft.id] }),
    admin(path, 'PATCH', { version, name: 'Concurrent edit' }, editor),
  ]);
  expect(writes.map((write) => write.statusCode).sort()).toEqual([200, 409]);
  expect(writes.find((write) => write.statusCode === 409)?.json().error).toMatchObject({
    code: 'STALE_VERSION',
    details: { version: version + 1 },
  });
  const current = (await admin(path)).json().data as { version: number; items: unknown[] };
  if (!current.items.length) {
    expect(
      (await admin(`${path}/products`, 'PUT', { version: current.version, productIds: [draft.id] }))
        .statusCode,
    ).toBe(200);
    current.version++;
  }
  expect(
    (await admin(`${path}/publish`, 'POST', { version: current.version }, editor)).statusCode,
  ).toBe(403);
  const publication = await admin(`${path}/publish`, 'POST', { version: current.version });
  expect(publication.statusCode, publication.body).toBe(422);
  expect(publication.json().error.details.issues).toEqual([
    { field: 'productIds', code: 'INELIGIBLE_PRODUCT', id: draft.id },
  ]);
  expect((await app.inject(`${publicBase}/collections/guarded`)).statusCode).toBe(404);
});

it('preserves retained membership positions when editing from the existing product API', async () => {
  const { id, version } = await createCollection('catalog-edit');
  const products = await admin(`/collections/${id}/products`, 'PUT', {
    version,
    productIds: [high.id, low.id],
  });
  expect(products.statusCode, products.body).toBe(200);
  const {
    rows: [product],
  } = await sql<{
    version: number;
  }>`select version::int from catalog.products where id = ${low.id}`.execute(db);
  const { rows: links } = await sql<{ collection_id: string }>`
    select collection_id from catalog.product_collections where organization_id = ${organizationId} and product_id = ${low.id}
  `.execute(db);
  const result = await app.inject({
    method: 'PUT',
    url: `/admin/catalog/products/${low.id}/vocabulary`,
    headers: { cookie: owner },
    payload: {
      version: product!.version,
      tagIds: [],
      occasionIds: [],
      collectionIds: links.map(({ collection_id }) => collection_id),
    },
  });
  expect(result.statusCode, result.body).toBe(204);
  const {
    rows: [workspace],
  } = await sql<{ version: number; product_type_id: string }>`
    select version::int, product_type_id from catalog.products where id = ${low.id}`.execute(db);
  await saveCatalogProductWorkspace(db, {
    organizationId,
    actorId: crypto.randomUUID(),
    productId: low.id,
    version: workspace!.version,
    productTypeId: workspace!.product_type_id,
    title: 'Everyday shirt with updated details',
    handle: 'everyday-shirt',
    categoryIds: [parentId],
    collectionIds: links.map(({ collection_id }) => collection_id),
    variants: [{ id: low.variantId, sku: 'EVERYDAY-SHIRT' }],
  });
  expect((await admin(`/collections/${id}`)).json().data).toMatchObject({
    version: version + 1,
    items: [
      { productId: high.id, position: 0 },
      { productId: low.id, position: 1 },
    ],
  });
});

it('uses released Shop and exact category rankings before pagination while respecting explicit sorts', async () => {
  const shop = await admin('/ranking', 'PUT', { version: 0, productIds: [high.id] });
  expect(shop.statusCode, shop.body).toBe(200);
  expect(ids(await listing('/merchandising/featured'))).toEqual([]);
  expect((await admin('/ranking/publish', 'POST', { version: 1 })).statusCode).toBe(200);
  expect(ids(await listing('/search?sort=RECOMMENDED&pageSize=1'))).toEqual([high.id]);
  expect(ids(await listing('/search?sort=RECOMMENDED&pageSize=1&page=2'))).toEqual([low.id]);
  expect(ids(await listing('/search?sort=PRICE_ASC'))).toEqual([low.id, high.id]);
  expect(ids(await listing('/merchandising/featured'))).toEqual([high.id]);
  expect((await admin('/ranking', 'PUT', {
    version: 2,
    productIds: [low.id, draft.id],
  })).statusCode).toBe(200);
  const comparison = await admin('/ranking/shop-comparison', 'GET', undefined, editor);
  expect(comparison.statusCode, comparison.body).toBe(200);
  expect(comparison.headers['cache-control']).toContain('private, no-store');
  expect(comparison.json().data).toMatchObject({
    version: 3,
    publication: { version: 2 },
    live: [{ id: high.id }, { id: low.id }],
    draft: [{ id: low.id }, { id: high.id }],
    issues: [{ id: draft.id, code: 'INELIGIBLE_PRODUCT' }],
  });
  expect(ids(await listing('/search?sort=RECOMMENDED'))).toEqual([high.id, low.id]);
  expect((await app.inject(`${base}/ranking/shop-comparison`)).statusCode).toBe(401);
  const foreignComparison = await admin('/ranking/shop-comparison', 'GET', undefined, foreignOwner);
  expect(foreignComparison.statusCode).toBe(200);
  expect(foreignComparison.body).not.toContain(high.id);

  const query = `?categoryId=${parentId}`;
  const unassigned = await admin(`/ranking?categoryId=${childId}`, 'PUT', {
    version: 0,
    productIds: [low.id],
  });
  expect(unassigned.statusCode, unassigned.body).toBe(200);
  expect(
    (await admin(`/ranking/publish?categoryId=${childId}`, 'POST', { version: 1 })).statusCode,
  ).toBe(422);
  expect(
    (await admin(`/ranking${query}`, 'PUT', { version: 0, productIds: [high.id] })).statusCode,
  ).toBe(200);
  const release = await admin(`/ranking/publish${query}`, 'POST', { version: 1 });
  expect(release.statusCode, release.body).toBe(200);
  expect(ids(await listing('/search?sort=RECOMMENDED&categoryPath=clothing'))).toEqual([
    high.id,
    low.id,
  ]);
  expect(ids(await listing('/search?sort=PRICE_ASC&categoryPath=clothing'))).toEqual([
    low.id,
    high.id,
  ]);
  expect(ids(await listing('/merchandising/featured?categoryPath=clothing/tops'))).toEqual([]);
  await sql`update catalog.categories set handle = 'apparel' where id = ${parentId}`.execute(db);
  expect(ids(await listing('/merchandising/featured?categoryPath=apparel'))).toEqual([high.id]);
  expect(ids(await listing('/merchandising/featured?categoryPath=clothing'))).toEqual([high.id]);
});

it('validates homepage sources and exposes only eligible released sections and memberships', async () => {
  const { id, version } = await createCollection('homepage-drop');
  const fallback = await listing('/merchandising/homepage');
  expect(fallback).toMatchObject({ fallback: true, publication: null });
  const idA = crypto.randomUUID();
  const idB = crypto.randomUUID();
  const idC = crypto.randomUUID();
  const saved = await admin('/homepage', 'PUT', {
    version: 0,
    sections: [
      {
        id: idA,
        title: 'Gallery',
        enabled: true,
        productLimit: 10,
        source: { type: 'COLLECTION', collectionId: id },
      },
      {
        id: idB,
        title: 'Sale',
        enabled: true,
        productLimit: 8,
        source: { type: 'AUTOMATIC', source: 'SALE' },
      },
      {
        id: idC,
        title: 'Picks',
        enabled: true,
        productLimit: 5,
        source: { type: 'FEATURED', productIds: [low.id] },
      },
    ],
  });
  expect(saved.statusCode, saved.body).toBe(200);
  expect(await listing('/merchandising/homepage')).toEqual(fallback);
  const invalid = await admin('/homepage/publish', 'POST', { version: 1 });
  expect(invalid.statusCode, invalid.body).toBe(422);
  expect(invalid.json().error.details.issues).toEqual([
    { field: `sections.${idA}.source.collectionId`, code: 'UNPUBLISHED_COLLECTION', id },
  ]);
  const collectionDraft = await admin(`/collections/${id}/products`, 'PUT', {
    version,
    productIds: [high.id],
  });
  expect(collectionDraft.statusCode, collectionDraft.body).toBe(200);
  expect(
    (await admin(`/collections/${id}/publish`, 'POST', { version: version + 1 })).statusCode,
  ).toBe(200);
  const released = await admin('/homepage/publish', 'POST', { version: 1 });
  expect(released.statusCode, released.body).toBe(200);
  const homepage = await listing('/merchandising/homepage');
  expect(homepage.sections.map((section: { id: string }) => section.id)).toEqual([idA, idB, idC]);
  expect(homepage.sections[2].source).toEqual({ type: 'FEATURED' });
  expect(ids(await listing(`/merchandising/homepage/sections/${idA}/products`))).toEqual([high.id]);
  expect(ids(await listing(`/merchandising/homepage/sections/${idC}/products`))).toEqual([low.id]);

  await sql`update catalog.products set publication_status = 'UNPUBLISHED', published_at = null where id = ${high.id}`.execute(
    db,
  );
  expect(ids(await listing('/collections/homepage-drop/products'))).toEqual([]);
  await sql`update catalog.products set publication_status = 'PUBLISHED', published_at = now() where id = ${high.id}`.execute(
    db,
  );
  expect(
    (await admin(`/collections/${id}/unpublish`, 'POST', { version: version + 2 })).statusCode,
  ).toBe(200);
  expect(
    (await listing('/merchandising/homepage')).sections.map(
      (section: { id: string }) => section.id,
    ),
  ).toEqual([idB, idC]);
  expect(
    (await app.inject(`${publicBase}/merchandising/homepage/sections/${idA}/products`)).statusCode,
  ).toBe(404);
});

it('uses first-publication evidence and current effective variant Sale facts, with Best Sellers unavailable', async () => {
  const first = await listing('/merchandising/sources/new-arrivals');
  expect(ids(first)).toEqual([low.id, high.id]);
  const sale = await listing('/merchandising/sources/sale');
  expect(sale.items).toMatchObject([
    {
      id: high.id,
      representative: { variantId: high.variantId },
      pricing: { amount: '1500.0000', compareAtAmount: '1800.0000', onSale: true },
    },
  ]);
  await sql`update pricing.price_definitions set effective_to = now()
    where organization_id = ${organizationId} and variant_id = ${high.variantId}`.execute(db);
  expect(ids(await listing('/merchandising/sources/sale'))).toEqual([]);

  const {
    rows: [type],
  } = await sql<{ id: string }>`select id from catalog.product_types
    where organization_id = ${organizationId} and code = 'shirt'`.execute(db);
  const family = await saveCatalogProductWorkspace(db, {
    organizationId,
    actorId: crypto.randomUUID(),
    productTypeId: type!.id,
    handle: 'mixed-price-family',
    title: 'Mixed price family',
    targetStatus: 'ACTIVE',
    options: [
      {
        name: 'Fit',
        code: 'fit',
        values: [
          { clientRef: 'standard', displayValue: 'Standard', code: 'standard' },
          { clientRef: 'relaxed', displayValue: 'Relaxed', code: 'relaxed' },
        ],
      },
    ],
    variants: [
      {
        sku: 'STANDARD-MERCH',
        optionValueIds: ['standard'],
        priceAmount: '700',
        currency: 'BDT',
        initialStock: [{ locationId: priceLocation, quantity: 2 }],
      },
      {
        sku: 'RELAXED-MERCH',
        optionValueIds: ['relaxed'],
        priceAmount: '1100',
        compareAtAmount: '1300',
        currency: 'BDT',
        initialStock: [{ locationId: priceLocation, quantity: 2 }],
      },
    ],
  });
  const saleVariant = family.variants.find(({ sku }) => sku === 'RELAXED-MERCH')!;
  expect((await listing('/merchandising/sources/sale')).items).toMatchObject([
    {
      id: family.id,
      representative: { variantId: saleVariant.id },
      pricing: { amount: '1100.0000', onSale: true },
    },
  ]);
  await sql`update inventory.inventory_levels set sellable_quantity = 0
    where organization_id = ${organizationId} and inventory_item_id in (
      select id from inventory.inventory_items where organization_id = ${organizationId} and variant_id = ${saleVariant.id}
    )`.execute(db);
  expect(ids(await listing('/merchandising/sources/sale'))).toEqual([]);
  expect((await app.inject(`${publicBase}/merchandising/sources/best-sellers`)).statusCode).toBe(
    404,
  );
  expect(
    (await app.inject(`${publicBase}/collections?organizationId=${foreignOrganizationId}`))
      .statusCode,
  ).toBe(404);
});
