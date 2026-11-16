import {
  merchandisingLimits,
  type CollectionDetailDto,
  type CollectionMetadataInput,
  type CollectionSummaryDto,
} from '@maevelle/contracts';
import { sql } from 'kysely';
import { CatalogDomainError } from '../catalog.js';
import { readCollectionProducts } from './collection-membership.js';
import {
  expectVersion,
  isPublishReplay,
  lockProducts,
  merchandisingRead,
  paginated,
  productIssues,
  publicationDto,
  recordMerchandisingEvent,
  requireNoIssues,
  requireOwnedProducts,
  validateProductOrder,
  withinMerchandisingTransaction,
  type MerchandisingActor,
  type MerchandisingDb,
  type PublicationAction,
} from './shared.js';

type CollectionStatus = CollectionSummaryDto['status'];
type CollectionTarget = MerchandisingActor & { collectionId: string; version: number };
type CollectionRow = {
  id: string;
  handle: string;
  name: string;
  description: string | null;
  position: number;
  status: CollectionStatus;
  version: string;
  updated_at: Date;
  published_version: string | null;
  published_at: Date | null;
  product_count: number;
};

const collectionColumns = sql`
  collection.*, released.version published_version, released.published_at,
  (select count(*)::int from catalog.product_collections item
    where item.organization_id = collection.organization_id and item.collection_id = collection.id) product_count
`;
const publicationJoin = sql`
  left join catalog.collection_publications released
    on released.organization_id = collection.organization_id and released.collection_id = collection.id
`;

function summary(row: CollectionRow): CollectionSummaryDto {
  return {
    id: row.id,
    name: row.name,
    handle: row.handle,
    description: row.description,
    position: row.position,
    status: row.status,
    productCount: row.product_count,
    version: Number(row.version),
    updatedAt: row.updated_at.toISOString(),
    publication: publicationDto(row.published_version, row.published_at),
  };
}

async function readCollection(db: MerchandisingDb, organizationId: string, collectionId: string) {
  const {
    rows: [row],
  } = await sql<CollectionRow>`
    select ${collectionColumns} from catalog.collections collection ${publicationJoin}
    where collection.organization_id = ${organizationId} and collection.id = ${collectionId}
  `.execute(db);
  if (!row) throw new CatalogDomainError('NOT_FOUND', 'Collection was not found.');
  return row;
}

async function lockCollection(db: MerchandisingDb, input: CollectionTarget) {
  // At READ COMMITTED the lock statement can have waited behind another writer.
  // Read publication metadata using a fresh statement after the lock is held.
  await sql`select id from catalog.collections where organization_id = ${input.organizationId}
    and id = ${input.collectionId} for update`.execute(db);
  return readCollection(db, input.organizationId, input.collectionId);
}

export function listMerchandisingCollections(
  db: MerchandisingDb,
  input: {
    organizationId: string;
    page: number;
    pageSize: number;
    q?: string;
    status?: CollectionStatus;
  },
) {
  const { organizationId, page, pageSize } = input;
  const q = input.q?.trim() || null;
  const filters = sql`collection.organization_id = ${organizationId}
    and (${input.status ?? null}::text is null or collection.status = ${input.status ?? null})
    and (${q}::text is null or strpos(lower(collection.name), lower(${q})) > 0
      or strpos(collection.handle, lower(${q})) > 0)`;
  return merchandisingRead(db, async (tx) => {
    const {
      rows: [count],
    } = await sql<{ total: number }>`
      select count(*)::int total from catalog.collections collection where ${filters}
    `.execute(tx);
    const { rows } = await sql<CollectionRow>`
      select ${collectionColumns} from catalog.collections collection ${publicationJoin}
      where ${filters} order by collection.position, collection.name, collection.id
      limit ${pageSize} offset ${(page - 1) * pageSize}
    `.execute(tx);
    return paginated(rows.map(summary), page, pageSize, count?.total ?? 0);
  });
}

export function getMerchandisingCollection(
  db: MerchandisingDb,
  organizationId: string,
  collectionId: string,
  memberPage = 1,
) {
  return merchandisingRead(db, async (tx): Promise<CollectionDetailDto> => {
    const row = await readCollection(tx, organizationId, collectionId);
    const pageSize = merchandisingLimits.collectionProducts;
    const items = await readCollectionProducts(tx, organizationId, collectionId, {
      pageSize,
      offset: (memberPage - 1) * pageSize,
    });
    const { pagination } = paginated(items, memberPage, pageSize, row.product_count);
    return { ...summary(row), items, membershipPagination: pagination };
  });
}

function normalizeMetadata(input: CollectionMetadataInput) {
  const name = input.name.trim();
  const handle = input.handle.trim().toLowerCase();
  const description = input.description?.trim() || null;
  if (!name || name.length > merchandisingLimits.title) {
    throw new CatalogDomainError('VALIDATION_FAILED', 'Enter a valid collection name.', {
      field: 'name',
    });
  }
  if (handle.length > merchandisingLimits.handle || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(handle)) {
    throw new CatalogDomainError('VALIDATION_FAILED', 'Use lowercase words separated by hyphens.', {
      field: 'handle',
    });
  }
  if (description && description.length > merchandisingLimits.description) {
    throw new CatalogDomainError('VALIDATION_FAILED', 'The description is too long.', {
      field: 'description',
    });
  }
  return { name, handle, description, position: input.position ?? 0 };
}

async function checkHandle(
  db: MerchandisingDb,
  organizationId: string,
  handle: string,
  collectionId: string | null,
) {
  const {
    rows: [conflict],
  } = await sql`
    select 1 from catalog.collection_public_handles where organization_id = ${organizationId}
      and handle = ${handle} and collection_id is distinct from ${collectionId}::uuid
    union all
    select 1 from catalog.collections where organization_id = ${organizationId}
      and handle = ${handle} and id is distinct from ${collectionId}::uuid
  `.execute(db);
  if (conflict)
    throw new CatalogDomainError('CONFLICT', 'That collection handle is already in use.', {
      field: 'handle',
    });
}

export function createMerchandisingCollection(
  db: MerchandisingDb,
  input: MerchandisingActor & CollectionMetadataInput & { legacyStatus?: CollectionStatus },
) {
  return withinMerchandisingTransaction(db, async (tx) => {
    const { name, handle, description, position } = normalizeMetadata(input);
    await checkHandle(tx, input.organizationId, handle, null);
    const {
      rows: [created],
    } = await sql<{ id: string }>`
      insert into catalog.collections (organization_id, name, handle, description, position, status)
      values (${input.organizationId}, ${name}, ${handle}, ${description}, ${position}, ${input.legacyStatus ?? input.status ?? 'ACTIVE'})
      returning id
    `.execute(tx);
    if (!created) throw new Error('Collection was not inserted.');
    const { id } = created;
    await recordMerchandisingEvent(tx, {
      ...input,
      action: 'created',
      target: 'collection',
      targetId: id,
      version: 1,
      summary: { handle },
    });
    return getMerchandisingCollection(tx, input.organizationId, id);
  });
}

export function saveCollectionMetadata(
  db: MerchandisingDb,
  input: CollectionTarget & Partial<CollectionMetadataInput> & { legacyStatus?: CollectionStatus },
) {
  return withinMerchandisingTransaction(db, async (tx) => {
    const row = await lockCollection(tx, input);
    expectVersion(Number(row.version), input.version);
    if (row.status === 'ARCHIVED')
      throw new CatalogDomainError('CONFLICT', 'This collection is archived.');
    if (input.legacyStatus === 'ARCHIVED' && row.published_version) {
      throw new CatalogDomainError(
        'CONFLICT',
        'Use the collection publication controls to archive.',
      );
    }
    const { name, handle, description, position } = normalizeMetadata({
      name: input.name ?? row.name,
      handle: input.handle ?? row.handle,
      description: input.description === undefined ? row.description : input.description,
      position: input.position ?? row.position,
    });
    await checkHandle(tx, input.organizationId, handle, input.collectionId);
    await sql`
      update catalog.collections set name = ${name}, handle = ${handle}, description = ${description},
        position = ${position}, status = ${input.legacyStatus ?? input.status ?? row.status}, version = version + 1, updated_at = now()
      where organization_id = ${input.organizationId} and id = ${input.collectionId}
    `.execute(tx);
    if (input.legacyStatus === 'ARCHIVED') await removeRelease(tx, input);
    await recordMerchandisingEvent(tx, {
      ...input,
      action: input.legacyStatus === 'ARCHIVED' ? 'archived' : 'metadata_updated',
      target: 'collection',
      targetId: input.collectionId,
      version: input.version + 1,
      summary: { handle },
      release: input.legacyStatus === 'ARCHIVED',
    });
    return getMerchandisingCollection(tx, input.organizationId, input.collectionId);
  });
}

export function saveCollectionProducts(
  db: MerchandisingDb,
  input: CollectionTarget & { productIds: readonly string[] },
) {
  const desired = validateProductOrder(input.productIds, merchandisingLimits.collectionProducts);
  return withinMerchandisingTransaction(db, async (tx) => {
    const before = await readCollection(tx, input.organizationId, input.collectionId);
    expectVersion(Number(before.version), input.version);
    const current = await readCollectionProducts(tx, input.organizationId, input.collectionId);
    const currentIds = new Set(current.map(({ productId }) => productId));
    const desiredIds = new Set(desired);
    const added = desired.filter((id) => !currentIds.has(id));
    const removed = current
      .filter((item) => !desiredIds.has(item.productId))
      .map((item) => item.productId);
    // A membership edit also invalidates product workspaces carrying the old assignments.
    const affected = [...added, ...removed];
    await lockProducts(tx, input.organizationId, affected, 'draft');
    const row = await lockCollection(tx, input);
    expectVersion(Number(row.version), input.version);
    if (row.status === 'ARCHIVED')
      throw new CatalogDomainError('CONFLICT', 'This collection is archived.');
    await requireOwnedProducts(tx, input.organizationId, added);
    if (
      affected.length === 0 &&
      current.every((item, index) => item.productId === desired[index] && item.position === index)
    ) {
      return getMerchandisingCollection(tx, input.organizationId, input.collectionId);
    }
    await sql`
      delete from catalog.product_collections where organization_id = ${input.organizationId}
        and collection_id = ${input.collectionId} and product_id = any(${removed}::uuid[])
    `.execute(tx);
    await sql`
      insert into catalog.product_collections (organization_id, collection_id, product_id, position)
      select ${input.organizationId}, ${input.collectionId}, item.id, item.ordinality - 1
      from unnest(${desired}::uuid[]) with ordinality item(id, ordinality)
      on conflict (organization_id, product_id, collection_id) do update set position = excluded.position
      where catalog.product_collections.position <> excluded.position
    `.execute(tx);
    if (affected.length) {
      await sql`update catalog.products set version = version + 1, updated_at = now()
        where organization_id = ${input.organizationId} and id = any(${affected}::uuid[])`.execute(
        tx,
      );
    }
    await bumpCollection(tx, input);
    await recordMerchandisingEvent(tx, {
      ...input,
      action: affected.length ? 'membership_updated' : 'reordered',
      target: 'collection',
      targetId: input.collectionId,
      version: input.version + 1,
      summary: { products: desired.length, added: added.length, removed: removed.length },
    });
    return getMerchandisingCollection(tx, input.organizationId, input.collectionId);
  });
}

async function bumpCollection(
  db: MerchandisingDb,
  input: CollectionTarget,
  status?: CollectionStatus,
) {
  await sql`update catalog.collections set version = version + 1, updated_at = now(), status = coalesce(${status ?? null}, status)
    where organization_id = ${input.organizationId} and id = ${input.collectionId}`.execute(db);
}

async function removeRelease(db: MerchandisingDb, input: CollectionTarget) {
  await sql`delete from catalog.collection_publications
    where organization_id = ${input.organizationId} and collection_id = ${input.collectionId}`.execute(
    db,
  );
}

export function changeCollectionPublication(
  db: MerchandisingDb,
  input: CollectionTarget & {
    action: PublicationAction | 'archive';
  },
) {
  return withinMerchandisingTransaction(db, async (tx) => {
    const { organizationId, collectionId, action } = input;
    const draft =
      action === 'publish' ? await readCollection(tx, organizationId, collectionId) : null;
    const items =
      action === 'publish'
        ? await readCollectionProducts(tx, organizationId, collectionId, {
            pageSize: merchandisingLimits.collectionProducts + 1,
            offset: 0,
          })
        : [];
    const productIds = items.map(({ productId }) => productId);
    if (action === 'publish') await lockProducts(tx, organizationId, productIds, 'publish');
    const row = await lockCollection(tx, input);
    const version = Number(row.version);
    if (action === 'publish' && isPublishReplay(version, row.published_version, input.version)) {
      return getMerchandisingCollection(tx, organizationId, collectionId);
    }
    expectVersion(version, input.version);
    if (row.status === 'ARCHIVED') {
      if (action === 'archive') return getMerchandisingCollection(tx, organizationId, collectionId);
      throw new CatalogDomainError('CONFLICT', 'This collection is archived.');
    }

    if (action === 'publish') {
      if (row.status !== 'ACTIVE')
        throw new CatalogDomainError('CONFLICT', 'Activate the collection before publishing.');
      expectVersion(version, Number(draft!.version));
      validateProductOrder(productIds, merchandisingLimits.collectionProducts);
      requireNoIssues(await productIssues(tx, organizationId, productIds));
      await checkHandle(tx, organizationId, row.handle, collectionId);
      await sql`insert into catalog.collection_public_handles (organization_id, handle, collection_id)
        values (${organizationId}, ${row.handle}, ${collectionId}) on conflict do nothing`.execute(
        tx,
      );
      await checkHandle(tx, organizationId, row.handle, collectionId);
      await removeRelease(tx, input);
      await sql`
        insert into catalog.collection_publications
          (organization_id, collection_id, handle, name, description, position, version, published_at)
        values (${organizationId}, ${collectionId}, ${row.handle}, ${row.name}, ${row.description}, ${row.position}, ${version + 1}, clock_timestamp())
      `.execute(tx);
      await sql`
        insert into catalog.collection_publication_products (organization_id, collection_id, product_id, position)
        select ${organizationId}, ${collectionId}, item.id, item.ordinality - 1
        from unnest(${productIds}::uuid[]) with ordinality item(id, ordinality)
      `.execute(tx);
    } else {
      if (action === 'unpublish' && !row.published_version) {
        return getMerchandisingCollection(tx, organizationId, collectionId);
      }
      await removeRelease(tx, input);
    }

    await bumpCollection(tx, input, action === 'archive' ? 'ARCHIVED' : undefined);
    await recordMerchandisingEvent(tx, {
      ...input,
      action: { publish: 'published', unpublish: 'unpublished', archive: 'archived' }[action],
      target: 'collection',
      targetId: collectionId,
      version: version + 1,
      summary: {
        handle: row.handle,
        ...(action === 'publish' ? { products: productIds.length } : {}),
      },
      release: true,
    });
    return getMerchandisingCollection(tx, organizationId, collectionId);
  });
}
