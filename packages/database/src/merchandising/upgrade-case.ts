import assert from 'node:assert/strict';
import { sql } from 'kysely';
import type { UpgradeCase } from '../upgrade-cases.js';

export const merchandisingUpgradeCase: UpgradeCase = {
  async before(db, organizationId) {
    await sql`
      with type as (
        insert into catalog.product_types (organization_id, code, name)
        values (${organizationId}, 'merch-upgrade', 'Merch upgrade') returning id
      ), product as (
        insert into catalog.products (organization_id, product_type_id, handle, title, status, publication_status, published_at)
        select ${organizationId}, id, 'existing-merch-product', 'Existing product', 'ACTIVE', 'PUBLISHED', now() from type
        returning id
      ), collection as (
        insert into catalog.collections (organization_id, handle, name)
        values (${organizationId}, 'existing-merch-collection', 'Existing collection') returning id
      )
      insert into catalog.product_collections (organization_id, product_id, collection_id, position)
      select ${organizationId}, product.id, collection.id, 18 from product cross join collection
    `.execute(db);
  },

  async after(db, organizationId) {
    const {
      rows: [legacy],
    } = await sql`
      select draft.position, snapshot.position snapshot_position, product.first_publication_known,
        product.first_published_at, publication.version published_version
      from catalog.product_collections draft
      join catalog.collection_publication_products snapshot using (organization_id, collection_id, product_id)
      join catalog.collection_publications publication using (organization_id, collection_id)
      join catalog.products product on product.organization_id = draft.organization_id and product.id = draft.product_id
      where product.organization_id = ${organizationId} and product.handle = 'existing-merch-product'
    `.execute(db);
    assert.deepEqual(legacy, {
      position: 18,
      snapshot_position: 0,
      first_publication_known: false,
      first_published_at: null,
      published_version: null,
    });

    await sql`
      update catalog.products set publication_status = 'UNPUBLISHED', published_at = null
      where organization_id = ${organizationId} and handle = 'existing-merch-product'
    `.execute(db);
    const {
      rows: [republished],
    } = await sql`
      update catalog.products set publication_status = 'PUBLISHED', published_at = now()
      where organization_id = ${organizationId} and handle = 'existing-merch-product'
      returning first_published_at
    `.execute(db);
    assert.deepEqual(republished, { first_published_at: null });
  },
};
