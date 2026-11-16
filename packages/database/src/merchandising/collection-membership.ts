import { merchandisingLimits } from '@maevelle/contracts';
import { sql } from 'kysely';
import { CatalogDomainError } from '../catalog.js';
import {
  recordMerchandisingEvent,
  type MerchandisingActor,
  type MerchandisingDb,
} from './shared.js';

export async function readCollectionProducts(
  db: MerchandisingDb,
  organizationId: string,
  collectionId: string,
  page?: { pageSize: number; offset: number },
) {
  const { rows } = await sql<{ productId: string; title: string; position: number }>`
    select item.product_id "productId", product.title, item.position
    from catalog.product_collections item join catalog.products product
      on product.organization_id = item.organization_id and product.id = item.product_id
    where item.organization_id = ${organizationId} and item.collection_id = ${collectionId}
    order by item.position, item.product_id
    limit ${page?.pageSize ?? null} offset ${page?.offset ?? 0}
  `.execute(db);
  return rows;
}

// Call with the product row already locked. Both editors acquire product locks
// before collection locks, and multi-collection changes lock in UUID order.
export async function assignProductCollections(
  tx: MerchandisingDb,
  input: MerchandisingActor & { productId: string; collectionIds: readonly string[] },
) {
  const { organizationId, productId } = input;
  const desired = new Set(input.collectionIds.map((id) => id.toLowerCase()));
  if ([...desired].some((id) => !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(id))) {
    throw new CatalogDomainError('VALIDATION_FAILED', 'Choose valid collection identifiers.', {
      field: 'collectionIds',
    });
  }
  const current = await sql<{ collection_id: string }>`
    select collection_id from catalog.product_collections
    where organization_id = ${organizationId} and product_id = ${productId}
  `.execute(tx);
  const existing = new Set(current.rows.map(({ collection_id }) => collection_id));
  const added = [...desired].filter((id) => !existing.has(id));
  const removed = [...existing].filter((id) => !desired.has(id));
  const affected = [...added, ...removed];
  if (!affected.length) return;

  const locked = await sql<{ id: string; status: string }>`
    select id, status from catalog.collections where organization_id = ${organizationId}
      and id = any(${affected}::uuid[]) order by id for update
  `.execute(tx);
  const active = new Set(locked.rows.filter((row) => row.status === 'ACTIVE').map(({ id }) => id));
  const invalid = added.filter((id) => !active.has(id));
  if (invalid.length) {
    throw new CatalogDomainError(
      'VALIDATION_FAILED',
      'Select active collections in this organization.',
      {
        field: 'collectionIds',
        collectionIds: invalid,
      },
    );
  }

  const { rows: sizes } = await sql<{ collection_id: string; count: number }>`
    select collection_id, count(*)::int count from catalog.product_collections
    where organization_id = ${organizationId} and collection_id = any(${added}::uuid[])
    group by collection_id
  `.execute(tx);
  if (sizes.some(({ count }) => count >= merchandisingLimits.collectionProducts)) {
    throw new CatalogDomainError(
      'VALIDATION_FAILED',
      'A selected collection has reached its product limit.',
      {
        field: 'collectionIds',
        collectionIds: sizes
          .filter(({ count }) => count >= merchandisingLimits.collectionProducts)
          .map(({ collection_id }) => collection_id),
      },
    );
  }
  await sql`delete from catalog.product_collections where organization_id = ${organizationId}
    and product_id = ${productId} and collection_id = any(${removed}::uuid[])`.execute(tx);
  await sql`
    insert into catalog.product_collections (organization_id, product_id, collection_id, position)
    select ${organizationId}, ${productId}, added.id, coalesce(max(item.position) + 1, 0)
    from unnest(${added}::uuid[]) added(id)
    left join catalog.product_collections item on item.organization_id = ${organizationId}
      and item.collection_id = added.id
    group by added.id
  `.execute(tx);
  const versions = await sql<{ id: string; version: string }>`
    update catalog.collections set version = version + 1, updated_at = now()
    where organization_id = ${organizationId} and id = any(${affected}::uuid[])
    returning id, version
  `.execute(tx);
  for (const { id, version } of versions.rows) {
    await recordMerchandisingEvent(tx, {
      ...input,
      action: 'membership_updated',
      target: 'collection',
      targetId: id,
      version: Number(version),
      summary: { productId, operation: desired.has(id) ? 'added' : 'removed' },
    });
  }
}
