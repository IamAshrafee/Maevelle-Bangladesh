import { afterAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';

import { createDatabase } from './index.js';
import { createOrganization } from './platform.js';
import {
  listPublicCategories,
  processStorefrontSearchOutbox,
  readStorefrontSearchBacklog,
  rebuildStorefrontSearch,
  resolveStorefrontContext,
  resolvePublicCategory,
  resolveProductRedirect,
  searchStorefront,
} from './storefront.js';
import {
  createCatalogVariant,
  createProductOptionAxis,
  createProductOptionValue,
  moveCatalogCategory,
} from './catalog.js';
import { registerUploadedMedia, syncProductMediaPlacements } from './media.js';

const database = createDatabase({
  connectionString: process.env.TEST_DATABASE_URL!,
  maxConnections: 4,
});

afterAll(async () => database.close());

async function fixture() {
  const organization = await createOrganization(database.db, {
    code: `storefront-${crypto.randomUUID().slice(0, 10)}`,
    displayName: 'Storefront search',
    timezone: 'Asia/Dhaka',
    defaultLocale: 'en',
    defaultCurrency: 'BDT',
  });
  const productType = await sql<{
    id: string;
  }>`insert into catalog.product_types(organization_id,code,name) values(${organization.id},'dress','Dress') returning id`.execute(
    database.db,
  );
  const parent = await sql<{
    id: string;
  }>`insert into catalog.categories(organization_id,handle,name) values(${organization.id},'women','Women') returning id`.execute(
    database.db,
  );
  const child = await sql<{
    id: string;
  }>`insert into catalog.categories(organization_id,parent_category_id,handle,name) values(${organization.id},${parent.rows[0]!.id},'dresses','Dresses') returning id`.execute(
    database.db,
  );
  const leaf = await sql<{
    id: string;
  }>`insert into catalog.categories(organization_id,parent_category_id,handle,name) values(${organization.id},${child.rows[0]!.id},'summer','Summer') returning id`.execute(
    database.db,
  );
  const product = await sql<{
    id: string;
  }>`insert into catalog.products(organization_id,product_type_id,handle,title,description,status,publication_status,published_at,primary_category_id) values(${organization.id},${productType.rows[0]!.id},'sunset-dress','Sunset Linen Dress','Breathable summer dress','ACTIVE','PUBLISHED',now(),${leaf.rows[0]!.id}) returning id`.execute(
    database.db,
  );
  const variant = await sql<{
    id: string;
  }>`insert into catalog.product_variants(organization_id,product_id,sku,sku_normalized,option_signature) values(${organization.id},${product.rows[0]!.id},'SUMMER-01','SUMMER-01','default') returning id`.execute(
    database.db,
  );
  await sql`insert into catalog.product_categories(organization_id,product_id,category_id) values(${organization.id},${product.rows[0]!.id},${leaf.rows[0]!.id})`.execute(
    database.db,
  );
  await sql`insert into pricing.price_definitions(organization_id,variant_id,currency_code,amount) values(${organization.id},${variant.rows[0]!.id},'BDT',1290)`.execute(
    database.db,
  );
  const location = await sql<{
    id: string;
  }>`insert into warehouse.locations(organization_id,code,name,location_type,status) values(${organization.id},'MAIN','Main','WAREHOUSE','ACTIVE') returning id`.execute(
    database.db,
  );
  await sql`insert into warehouse.location_capabilities(organization_id,location_id,capability_code)
    values (${organization.id}, ${location.rows[0]!.id}, 'STOCK_HOLDING')`.execute(database.db);
  const item = await sql<{
    id: string;
  }>`insert into inventory.inventory_items(organization_id,variant_id) values(${organization.id},${variant.rows[0]!.id}) returning id`.execute(
    database.db,
  );
  await sql`insert into inventory.inventory_levels(organization_id,inventory_item_id,location_id,sellable_quantity) values(${organization.id},${item.rows[0]!.id},${location.rows[0]!.id},5)`.execute(
    database.db,
  );
  return {
    organizationId: organization.id,
    productId: product.rows[0]!.id,
    parentId: parent.rows[0]!.id,
    variantId: variant.rows[0]!.id,
    leafId: leaf.rows[0]!.id,
  };
}

describe('public Storefront projection', () => {
  it('resolves the configured active store without asking customers for a tenant identifier', async () => {
    const code = `public-store-${crypto.randomUUID().slice(0, 8)}`;
    const organization = await createOrganization(database.db, {
      code,
      displayName: 'Public Maevelle Store',
      timezone: 'Asia/Dhaka',
      defaultLocale: 'en-BD',
      defaultCurrency: 'BDT',
    });
    await sql`insert into settings.organization_profiles(organization_id,storefront_profile) values(${organization.id},${JSON.stringify({ publicStoreName: 'Maevelle', announcement: 'New collection available' })}::jsonb)`.execute(
      database.db,
    );
    await expect(resolveStorefrontContext(database.db, code)).resolves.toEqual({
      organizationId: organization.id,
      storeName: 'Maevelle',
      currency: 'BDT',
      locale: 'en-BD',
      announcement: 'New collection available',
    });
  });

  it('rebuilds authoritative price/availability and ranks typo, partial-title, and SKU searches', async () => {
    const value = await fixture();
    expect(await rebuildStorefrontSearch(database.db, value.organizationId)).toBe(1);
    for (const query of ['sunst dress', 'Sunset', 'SUMMER-01']) {
      const result = await searchStorefront(database.db, {
        organizationId: value.organizationId,
        query,
      });
      expect(result.items[0]).toMatchObject({
        handle: 'sunset-dress',
        minimumPrice: '1290.0000',
        currency: 'BDT',
        available: true,
      });
    }
    expect(
      (
        await searchStorefront(database.db, {
          organizationId: value.organizationId,
          query: 'totally unrelated hiking boots',
        })
      ).total,
    ).toBe(0);
    expect(
      (
        await searchStorefront(database.db, {
          organizationId: value.organizationId,
          categoryId: value.leafId,
          availability: 'IN_STOCK',
          sort: 'PRICE_ASC',
        })
      ).total,
    ).toBe(1);
    await sql`delete from search.catalog_documents where organization_id=${value.organizationId}`.execute(
      database.db,
    );
    expect(
      (await searchStorefront(database.db, { organizationId: value.organizationId })).total,
    ).toBe(1);
    expect(await rebuildStorefrontSearch(database.db, value.organizationId)).toBe(1);
    expect(
      (await searchStorefront(database.db, { organizationId: value.organizationId })).total,
    ).toBe(1);
  });

  it('includes descendants once, preserves empty-page metadata, and resolves aliases safely', async () => {
    const { organizationId, productId, parentId, leafId } = await fixture();
    await sql`insert into catalog.product_categories(organization_id,product_id,category_id)
      values (${organizationId}, ${productId}, ${parentId})`.execute(database.db);
    const scoped = await searchStorefront(database.db, {
      organizationId,
      categoryPath: 'women',
      page: 20,
      sort: 'RECOMMENDED',
    });
    expect(scoped).toMatchObject({
      total: 1,
      items: [],
      pagination: { outOfRange: true, previousPage: 1 },
      category: { category: { id: parentId } },
    });
    await sql`update catalog.categories set handle = 'fashion' where id = ${parentId}`.execute(
      database.db,
    );
    expect(
      await resolvePublicCategory(database.db, organizationId, { path: 'women/dresses/summer' }),
    ).toMatchObject({
      category: { id: leafId, path: 'fashion/dresses/summer' },
      ancestors: [{ path: 'fashion' }, { path: 'fashion/dresses' }],
      redirectedFrom: 'women/dresses/summer',
    });
    await moveCatalogCategory(database.db, {
      organizationId,
      categoryId: leafId,
      expectedVersion: 1,
    });
    expect(
      await resolvePublicCategory(database.db, organizationId, { path: 'fashion/dresses/summer' }),
    ).toMatchObject({ category: { id: leafId, path: 'summer' } });
    await sql`insert into catalog.categories(organization_id, handle, name, status)
      values (${organizationId}, 'women', 'Reused path', 'INACTIVE')`.execute(database.db);
    expect(await resolvePublicCategory(database.db, organizationId, { path: 'women' })).toBeNull();
  });

  it('uses scheduled prices and publication from current rows while the projection is stale', async () => {
    const { organizationId, productId, variantId } = await fixture();
    await rebuildStorefrontSearch(database.db, organizationId);
    await sql`update pricing.price_definitions set effective_from = now() - interval '2 hours',
      effective_to = now() - interval '1 hour' where variant_id = ${variantId}`.execute(
      database.db,
    );
    await sql`insert into pricing.price_definitions(organization_id,variant_id,currency_code,amount,
      compare_at_amount,effective_from)
      values (${organizationId}, ${variantId}, 'BDT', 999.125, 1290, now() - interval '1 hour')`.execute(
      database.db,
    );
    expect(
      (await searchStorefront(database.db, { organizationId, query: 'Sunset' })).items[0],
    ).toMatchObject({
      pricing: { amount: '999.1250', compareAtAmount: '1290.0000', onSale: true },
    });
    await sql`update catalog.products set publication_status='UNPUBLISHED' where id=${productId}`.execute(
      database.db,
    );
    expect(await searchStorefront(database.db, { organizationId, query: 'Sunset' })).toMatchObject({
      total: 0,
      items: [],
    });
  });

  it('rejects a cycle from concurrent category moves through the database write boundary', async () => {
    const { organizationId, parentId } = await fixture();
    const {
      rows: [other],
    } = await sql<{ id: string }>`insert into catalog.categories
      (organization_id, handle, name) values (${organizationId}, 'accessories', 'Accessories')
      returning id`.execute(database.db);
    const move = (categoryId: string, parentCategoryId: string) =>
      sql`
      update catalog.categories set parent_category_id = ${parentCategoryId}
      where organization_id = ${organizationId} and id = ${categoryId}
    `.execute(database.db);
    const results = await Promise.allSettled([
      move(parentId, other!.id),
      move(other!.id, parentId),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((result) => result.status === 'rejected')?.reason).toMatchObject({
      code: '23514',
      constraint: 'catalog_category_path_cycle',
    });
    expect(await listPublicCategories(database.db, organizationId)).toHaveLength(4);
  });

  it('finds Bangla text and uses stable price and publication ties between pages', async () => {
    const { organizationId, productId, variantId } = await fixture();
    const earlierId = `00000000-${crypto.randomUUID().slice(9)}`;
    await sql`update catalog.products set title='নীল শাড়ি' where id=${productId}`.execute(
      database.db,
    );
    await sql`insert into catalog.products(id,organization_id,product_type_id,handle,title,status,publication_status,published_at)
      select ${earlierId},organization_id,product_type_id,'blue-sari','নীল শাড়ি','ACTIVE','PUBLISHED',published_at
      from catalog.products where id=${productId}`.execute(database.db);
    const {
      rows: [second],
    } = await sql<{ id: string }>`insert into catalog.product_variants
      (organization_id,product_id,sku,sku_normalized,option_signature)
      values (${organizationId},${earlierId},'BLUE-SARI','BLUE-SARI','default') returning id`.execute(
      database.db,
    );
    await sql`insert into pricing.price_definitions(organization_id,variant_id,currency_code,amount)
      select organization_id,${second!.id},currency_code,amount from pricing.price_definitions
      where variant_id=${variantId}`.execute(database.db);
    await rebuildStorefrontSearch(database.db, organizationId);
    const input = { organizationId, query: '  শাড়ি  ', sort: 'PRICE_DESC', pageSize: 1 } as const;
    const first = await searchStorefront(database.db, input);
    const next = await searchStorefront(database.db, { ...input, page: 2 });
    expect(first.items[0]?.id).toBe(earlierId);
    expect(next.items[0]?.id).toBe(productId);
    expect(first.pagination.nextPage).toBe(2);
    expect(next.pagination.nextPage).toBeNull();
  });

  it('resolves deep category paths, canonical product redirects, and outbox replay once', async () => {
    const value = await fixture();
    expect(
      (await listPublicCategories(database.db, value.organizationId)).find(
        (category) => category.id === value.leafId,
      ),
    ).toMatchObject({ path: 'women/dresses/summer', depth: 2 });
    await sql`insert into catalog.product_handle_history(organization_id,product_id,old_handle) values(${value.organizationId},${value.productId},'old-sunset-dress')`.execute(
      database.db,
    );
    expect(
      await resolveProductRedirect(database.db, value.organizationId, 'old-sunset-dress'),
    ).toBe('sunset-dress');
    await sql`insert into platform.outbox_events(organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at) values(${value.organizationId},'catalog.product.updated',1,'catalog.product',${value.productId},1,'{}',now())`.execute(
      database.db,
    );
    expect((await readStorefrontSearchBacklog(database.db)).pendingInSample).toBeGreaterThan(0);
    expect(await processStorefrontSearchOutbox(database.db, 10_000)).toBeGreaterThan(0);
    expect(await readStorefrontSearchBacklog(database.db)).toEqual({ pendingInSample: 0, hasMore: false, oldestAgeSeconds: 0 });
    expect(await processStorefrontSearchOutbox(database.db, 10_000)).toBe(0);
  });

  it('refreshes the Storefront price projection after a committed pricing event', async () => {
    const value = await fixture();
    await rebuildStorefrontSearch(database.db, value.organizationId);
    const price = await sql<{ id: string }>`
      update pricing.price_definitions definition set amount=1490
      from catalog.product_variants variant
      where definition.organization_id=${value.organizationId}
        and variant.organization_id=definition.organization_id
        and variant.id=definition.variant_id and variant.product_id=${value.productId}
      returning definition.id::text
    `.execute(database.db);
    await sql`
      insert into platform.outbox_events(
        organization_id,event_type,event_version,aggregate_type,aggregate_id,
        aggregate_version,payload,occurred_at
      ) values(
        ${value.organizationId},'pricing.price_definition.replaced',1,
        'pricing.price_definition',${price.rows[0]!.id},1,'{}',now()
      )
    `.execute(database.db);

    expect(await processStorefrontSearchOutbox(database.db, 10_000)).toBe(1);
    expect(
      (
        await searchStorefront(database.db, {
          organizationId: value.organizationId,
          query: 'Sunset',
        })
      ).items[0],
    ).toMatchObject({ minimumPrice: '1490.0000' });
  });

  it('refreshes projected availability once for committed inventory lifecycle events', async () => {
    const value = await fixture();
    await rebuildStorefrontSearch(database.db, value.organizationId);
    await sql`update inventory.inventory_levels set sellable_quantity = 0 where organization_id = ${value.organizationId}`.execute(
      database.db,
    );
    const events = [
      'inventory.adjusted',
      'inventory.condition_moved',
      'inventory.reservation.created',
      'inventory.reservation.released',
      'inventory.stocktake.posted',
      'warehouse.transfer.dispatched',
      'warehouse.transfer.partially_received',
      'warehouse.transfer.received',
      'receiving.inbound_receipt.posted',
      'fulfillment.dispatched',
      'returns.received',
    ];
    for (const eventType of events)
      await sql`insert into platform.outbox_events(organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at) values(${value.organizationId},${eventType},1,'inventory.inventory_item',${value.productId},1,'{}',now())`.execute(
        database.db,
      );

    expect(await processStorefrontSearchOutbox(database.db, 10_000)).toBe(events.length);
    expect(
      (
        await searchStorefront(database.db, {
          organizationId: value.organizationId,
          query: 'Sunset',
        })
      ).items[0],
    ).toMatchObject({ available: false });
    expect(await processStorefrontSearchOutbox(database.db, 10_000)).toBe(0);
  });

  it('prioritizes shared product cover photo over default visual option in catalog search when designated as primary', async () => {
    const owner = await createOrganization(database.db, {
      code: `cover-${crypto.randomUUID().slice(0, 8)}`,
      displayName: 'Cover Store',
      timezone: 'Asia/Dhaka',
      defaultLocale: 'en',
      defaultCurrency: 'BDT',
    });
    const productType = await sql<{ id: string }>`insert into catalog.product_types
      (organization_id,code,name) values (${owner.id},'apparel','Apparel') returning id::text`.execute(
      database.db,
    );
    const category = await sql<{ id: string }>`insert into catalog.categories
      (organization_id,handle,name) values (${owner.id},'bandanas','Bandanas') returning id::text`.execute(
      database.db,
    );
    const product = await sql<{ id: string }>`insert into catalog.products
      (organization_id,product_type_id,handle,title,description,status,publication_status,published_at,primary_category_id)
      values (${owner.id},${productType.rows[0]!.id},'bandana-print','Bandana Print','All-weather printed bandana','ACTIVE','UNPUBLISHED',now(),${category.rows[0]!.id})
      returning id::text`.execute(database.db);
    const productId = product.rows[0]!.id;

    // 1. Create a visual axis (e.g. Pattern) with 2 options
    const axis = await createProductOptionAxis(database.db, {
      organizationId: owner.id,
      productId,
      code: 'pattern',
      name: 'Pattern',
      isVisual: true,
    });
    const pattern1 = await createProductOptionValue(database.db, {
      organizationId: owner.id,
      optionAxisId: axis.id,
      code: 'floral',
      displayValue: 'Floral Pattern',
      isPrimary: true,
    });
    const pattern2 = await createProductOptionValue(database.db, {
      organizationId: owner.id,
      optionAxisId: axis.id,
      code: 'geometric',
      displayValue: 'Geometric Pattern',
      isPrimary: false,
    });

    // 2. Create variants with these option values
    const variant1 = await createCatalogVariant(database.db, {
      organizationId: owner.id,
      productId,
      sku: 'BANDANA-FLORAL',
      optionValueIds: [pattern1.id],
    });
    const variant2 = await createCatalogVariant(database.db, {
      organizationId: owner.id,
      productId,
      sku: 'BANDANA-GEOM',
      optionValueIds: [pattern2.id],
    });

    // 3. Set prices and inventory so it is coherent
    for (const vId of [variant1.id, variant2.id]) {
      await sql`insert into pricing.price_definitions(organization_id,variant_id,currency_code,amount)
        values(${owner.id},${vId},'BDT',${vId === variant1.id ? 450 : 800})`.execute(database.db);
      const loc = await sql<{
        id: string;
      }>`insert into warehouse.locations(organization_id,code,name,location_type,status)
        values(${owner.id},${crypto.randomUUID().slice(0, 8)},'Main','WAREHOUSE','ACTIVE') returning id::text`.execute(
        database.db,
      );
      await sql`insert into warehouse.location_capabilities(organization_id,location_id,capability_code)
        values (${owner.id}, ${loc.rows[0]!.id}, 'STOCK_HOLDING')`.execute(database.db);
      const item = await sql<{ id: string }>`select id::text from inventory.inventory_items
        where organization_id=${owner.id} and variant_id=${vId}::uuid`.execute(database.db);
      await sql`insert into inventory.inventory_levels(organization_id,inventory_item_id,location_id,sellable_quantity)
        values(${owner.id},${item.rows[0]!.id},${loc.rows[0]!.id},10)`.execute(database.db);
    }

    // 4. Publish product and build search document
    await sql`update catalog.products set publication_status='PUBLISHED' where id=${productId}`.execute(
      database.db,
    );
    await rebuildStorefrontSearch(database.db, owner.id);

    // 5. Upload 3 assets: Pattern 1 photo, Pattern 2 photo, and Shared group cover photo
    const [pattern1Asset, pattern2Asset, sharedCoverAsset] = await Promise.all(
      ['1', '2', '3'].map((checksum) =>
        registerUploadedMedia(database.db, {
          organizationId: owner.id,
          objectKey: `images/bandana-${checksum}-${crypto.randomUUID()}.webp`,
          mimeType: 'image/webp',
          byteSize: 100,
          checksumSha256: checksum.repeat(64),
          visibility: 'PUBLIC',
        }),
      ),
    );

    const actor = await sql<{ id: string }>`
      insert into iam.users (name,email,email_normalized)
      values ('Sync operator',${`sync-${crypto.randomUUID()}@test.local`},${`sync-${crypto.randomUUID()}@test.local`})
      returning id::text
    `.execute(database.db);
    const actorId = actor.rows[0]!.id;

    // 6. Sync placements:
    // Pattern 1 has lead photo (isPrimary: true in its scope)
    // Pattern 2 has lead photo (isPrimary: true in its scope)
    // Shared product has cover photo (isPrimary: true in product scope)
    await syncProductMediaPlacements(database.db, {
      organizationId: owner.id,
      actorId,
      productId,
      placements: [
        {
          assetId: pattern1Asset!.id,
          optionValueId: pattern1.id,
          role: 'COLOR_GALLERY',
          position: 0,
          isPrimary: true,
        },
        {
          assetId: pattern2Asset!.id,
          optionValueId: pattern2.id,
          role: 'COLOR_GALLERY',
          position: 0,
          isPrimary: true,
        },
        {
          assetId: sharedCoverAsset!.id,
          role: 'GALLERY',
          position: 0,
          isPrimary: true,
          altTextOverride: 'Folded bandana with both prints',
        },
      ],
    });

    // 7. Search storefront catalog
    const searchResult = await searchStorefront(database.db, {
      organizationId: owner.id,
      query: 'Bandana',
    });
    expect(searchResult.items[0]).toBeDefined();
    // Primary media MUST be the shared cover asset (Photo 3)
    expect(searchResult.items[0]?.primaryMediaAssetId).toBe(sharedCoverAsset!.id);
    expect(searchResult.items[0]?.primaryMediaAlt).toBe('Folded bandana with both prints');
    expect(searchResult.items[0]?.representative.matchingOptions).toEqual([]);
    // Secondary media (for hover flip) MUST be Pattern 1 asset
    expect(searchResult.items[0]?.secondaryMediaAssetId).toBe(pattern1Asset!.id);

    // 8. Test fallback: If shared photo is NOT primary, default visual option lead becomes primary
    await syncProductMediaPlacements(database.db, {
      organizationId: owner.id,
      actorId,
      productId,
      placements: [
        {
          assetId: pattern1Asset!.id,
          optionValueId: pattern1.id,
          role: 'COLOR_GALLERY',
          position: 0,
          isPrimary: true,
        },
        {
          assetId: pattern2Asset!.id,
          optionValueId: pattern2.id,
          role: 'COLOR_GALLERY',
          position: 0,
          isPrimary: true,
        },
        {
          assetId: sharedCoverAsset!.id,
          role: 'GALLERY',
          position: 1,
          isPrimary: false,
        },
      ],
    });

    const fallbackResult = await searchStorefront(database.db, {
      organizationId: owner.id,
      query: 'Bandana',
    });
    expect(fallbackResult.items[0]?.primaryMediaAssetId).toBe(pattern1Asset!.id);

    await sql`update inventory.inventory_levels level set reserved_quantity=level.sellable_quantity
      from inventory.inventory_items item
      where item.variant_id=${variant1.id} and item.id=level.inventory_item_id`.execute(
      database.db,
    );
    expect(
      await searchStorefront(database.db, {
        organizationId: owner.id,
        maximumPrice: '600',
        availability: 'IN_STOCK',
      }),
    ).toMatchObject({ total: 0 });
    const filtered = await searchStorefront(database.db, {
      organizationId: owner.id,
      availability: 'IN_STOCK',
      sort: 'PRICE_ASC',
      facets: [{ key: 'option:pattern', values: ['floral', 'geometric'] }],
    });
    expect(filtered.items).toMatchObject([
      {
        minimumPrice: '800.0000',
        available: true,
        representative: {
          variantId: variant2.id,
          optionValueIds: [pattern2.id],
          matchingOptions: [{ name: 'Pattern', value: 'Geometric Pattern' }],
        },
        primaryMediaAssetId: pattern2Asset!.id,
      },
    ]);
    expect(filtered.facets).toMatchObject([
      {
        key: 'option:pattern',
        options: [{ value: 'geometric', count: 1 }],
      },
    ]);
    await expect(
      searchStorefront(database.db, {
        organizationId: owner.id,
        availability: 'OUT_OF_STOCK',
      }),
    ).resolves.toMatchObject({
      total: 0,
      filters: { availabilityCounts: { IN_STOCK: 1, OUT_OF_STOCK: 0 } },
    });
    await expect(
      searchStorefront(database.db, {
        organizationId: owner.id,
        availability: 'OUT_OF_STOCK',
        facets: [{ key: 'option:pattern', values: ['floral'] }],
      }),
    ).resolves.toMatchObject({
      total: 1,
      items: [
        { available: false, minimumPrice: '450.0000', representative: { variantId: variant1.id } },
      ],
      filters: { availabilityCounts: { IN_STOCK: 0, OUT_OF_STOCK: 1 } },
    });

    const {
      rows: [material],
    } = await sql<{ id: string }>`
      insert into catalog.attribute_definitions(organization_id,code,name,value_type,scope,is_filterable)
      values (${owner.id},'material','Material','TEXT','VARIANT',true) returning id
    `.execute(database.db);
    await sql`insert into catalog.product_type_attributes(organization_id,product_type_id,attribute_definition_id)
      values (${owner.id},${productType.rows[0]!.id},${material!.id})`.execute(database.db);
    await sql`insert into catalog.variant_attribute_values(organization_id,variant_id,attribute_definition_id,value_text)
      values (${owner.id},${variant1.id},${material!.id},'Cotton'),
        (${owner.id},${variant2.id},${material!.id},'Linen')`.execute(database.db);
    const crossVariant = await searchStorefront(database.db, {
      organizationId: owner.id,
      facets: [
        { key: 'option:pattern', values: ['floral'] },
        { key: 'attribute:material', values: ['linen'] },
      ],
    });
    expect(crossVariant.total).toBe(0);
    expect(crossVariant.facets).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'attribute:material',
          options: [{ value: 'cotton', label: 'Cotton', count: 1 }],
        }),
        expect.objectContaining({
          key: 'option:pattern',
          options: [{ value: 'geometric', label: 'Geometric Pattern', count: 1 }],
        }),
      ]),
    );
  });
});
