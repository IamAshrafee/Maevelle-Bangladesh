import { merchandisingLimits, type FeaturedRankingDto } from '@maevelle/contracts';
import { sql } from 'kysely';
import { CatalogDomainError } from '../catalog.js';
import {
  expectVersion,
  isPublishReplay,
  lockProducts,
  merchandisingRead,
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

type RankingScope = { organizationId: string; categoryId: string | null };
type RankingTarget = RankingScope & MerchandisingActor & { version: number };
type RankingRow = {
  id: string;
  version: string;
  published_version: string | null;
  published_at: Date | null;
};

async function readRanking(
  db: MerchandisingDb,
  { organizationId, categoryId }: RankingScope,
  lock = false,
) {
  const {
    rows: [row],
  } = await sql<RankingRow>`
    select id, version, published_version, published_at from catalog.merchandising_rankings
    where organization_id = ${organizationId}
      and ${categoryId === null ? sql`category_id is null` : sql`category_id = ${categoryId}`}
    ${lock ? sql`for update` : sql``}
  `.execute(db);
  return row;
}

async function lockRanking(db: MerchandisingDb, scope: RankingScope) {
  const existing = await readRanking(db, scope, true);
  if (existing) return existing;
  await requireCategory(db, scope);
  await sql`insert into catalog.merchandising_rankings (organization_id, category_id)
    values (${scope.organizationId}, ${scope.categoryId}) on conflict do nothing`.execute(db);
  return (await readRanking(db, scope, true))!;
}

async function requireCategory(db: MerchandisingDb, { organizationId, categoryId }: RankingScope) {
  if (categoryId === null) return;
  const {
    rows: [category],
  } = await sql`
    select id from catalog.categories where organization_id = ${organizationId} and id = ${categoryId}
  `.execute(db);
  if (!category) throw new CatalogDomainError('NOT_FOUND', 'Category was not found.');
}

async function rankingProducts(
  db: MerchandisingDb,
  organizationId: string,
  rankingId: string,
  released: boolean,
) {
  const { rows } = await sql<{ product_id: string }>`
    select product_id from catalog.merchandising_ranking_products
    where organization_id = ${organizationId} and ranking_id = ${rankingId} and released = ${released}
    order by position
  `.execute(db);
  return rows.map(({ product_id }) => product_id);
}

export function getFeaturedRanking(db: MerchandisingDb, scope: RankingScope) {
  return merchandisingRead(db, async (tx): Promise<FeaturedRankingDto> => {
    const row = await readRanking(tx, scope);
    if (!row) {
      await requireCategory(tx, scope);
      return { categoryId: scope.categoryId, version: 0, publication: null, productIds: [] };
    }
    return {
      categoryId: scope.categoryId,
      version: Number(row.version),
      publication: publicationDto(row.published_version, row.published_at),
      productIds: await rankingProducts(tx, scope.organizationId, row.id, false),
    };
  });
}

export async function getReleasedRankingProducts(db: MerchandisingDb, scope: RankingScope) {
  const row = await readRanking(db, scope);
  return row?.published_version ? rankingProducts(db, scope.organizationId, row.id, true) : [];
}

export function saveFeaturedRanking(
  db: MerchandisingDb,
  input: RankingTarget & { productIds: readonly string[] },
) {
  const productIds = validateProductOrder(input.productIds, merchandisingLimits.featuredProducts);
  return withinMerchandisingTransaction(db, async (tx) => {
    const row = await lockRanking(tx, input);
    expectVersion(Number(row.version), input.version);
    await lockProducts(tx, input.organizationId, productIds, 'reference');
    await requireOwnedProducts(tx, input.organizationId, productIds);
    await sql`delete from catalog.merchandising_ranking_products
      where organization_id = ${input.organizationId} and ranking_id = ${row.id} and not released`.execute(
      tx,
    );
    await sql`
      insert into catalog.merchandising_ranking_products (organization_id, ranking_id, released, product_id, position)
      select ${input.organizationId}, ${row.id}, false, item.id, item.ordinality - 1
      from unnest(${productIds}::uuid[]) with ordinality item(id, ordinality)
    `.execute(tx);
    await sql`update catalog.merchandising_rankings set version = version + 1 where id = ${row.id}`.execute(
      tx,
    );
    await recordMerchandisingEvent(tx, {
      ...input,
      action: 'draft_saved',
      target: 'ranking',
      targetId: row.id,
      version: input.version + 1,
      summary: { categoryId: input.categoryId, products: productIds.length },
    });
    return getFeaturedRanking(tx, input);
  });
}

export function changeRankingPublication(
  db: MerchandisingDb,
  input: RankingTarget & { action: PublicationAction },
) {
  return withinMerchandisingTransaction(db, async (tx) => {
    const row = await lockRanking(tx, input);
    const version = Number(row.version);
    const publish = input.action === 'publish';
    if (publish && isPublishReplay(version, row.published_version, input.version)) {
      return getFeaturedRanking(tx, input);
    }
    expectVersion(version, input.version);
    if (!publish && !row.published_version) return getFeaturedRanking(tx, input);

    if (publish) {
      const ids = await rankingProducts(tx, input.organizationId, row.id, false);
      await lockProducts(tx, input.organizationId, ids, 'publish');
      requireNoIssues(await productIssues(tx, input.organizationId, ids, input.categoryId));
    }
    await sql`delete from catalog.merchandising_ranking_products
      where organization_id = ${input.organizationId} and ranking_id = ${row.id} and released`.execute(
      tx,
    );
    if (publish) {
      await sql`
        insert into catalog.merchandising_ranking_products (organization_id, ranking_id, released, product_id, position)
        select organization_id, ranking_id, true, product_id, position
        from catalog.merchandising_ranking_products where organization_id = ${input.organizationId}
          and ranking_id = ${row.id} and not released
      `.execute(tx);
    }
    await sql`
      update catalog.merchandising_rankings set version = version + 1,
        published_version = ${publish ? version + 1 : null},
        published_at = ${publish ? sql`clock_timestamp()` : sql`null`} where id = ${row.id}
    `.execute(tx);
    await recordMerchandisingEvent(tx, {
      ...input,
      action: publish ? 'published' : 'unpublished',
      target: 'ranking',
      targetId: row.id,
      version: version + 1,
      summary: { categoryId: input.categoryId },
      release: true,
    });
    return getFeaturedRanking(tx, input);
  });
}
