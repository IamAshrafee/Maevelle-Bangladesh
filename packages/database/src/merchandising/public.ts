import type {
  CollectionDiscoveryDto,
  HomepageSectionInput,
  PublicCollectionDto,
  PublicCollectionResolutionDto,
  PublicHomepageMerchandisingDto,
  PublicHomepageProductsDto,
  PublicHomepageSectionDto,
} from '@maevelle/contracts';
import { sql } from 'kysely';
import { resolvePublicCategory } from '../storefront-categories.js';
import { searchStorefront, type StorefrontDiscoveryQuery } from '../storefront-discovery.js';
import { fallbackHomepageSection, readHomepageSections, readHomepageState } from './homepage.js';
import { getReleasedRankingProducts } from './rankings.js';
import { merchandisingRead, paginated, publicationDto, type MerchandisingDb } from './shared.js';

type CollectionPublication = {
  id: string;
  name: string;
  handle: string;
  description: string | null;
  position: number;
  version: string;
  published_at: Date;
};

const activeOrganization = sql`exists (select 1 from platform.organizations organization
  where organization.id = publication.organization_id and organization.status = 'ACTIVE')`;
const publishedColumns = sql`publication.collection_id id, publication.name, publication.handle,
  publication.description, publication.position, publication.version, publication.published_at`;

function collectionDto(row: CollectionPublication): PublicCollectionDto {
  return {
    id: row.id,
    name: row.name,
    handle: row.handle,
    description: row.description,
    position: row.position,
    publication: { version: Number(row.version), publishedAt: row.published_at.toISOString() },
  };
}

export function listPublicCollections(
  db: MerchandisingDb,
  organizationId: string,
  page: number,
  pageSize: number,
) {
  return merchandisingRead(db, async (tx) => {
    const filter = sql`publication.organization_id = ${organizationId} and publication.version is not null
      and ${activeOrganization}`;
    const {
      rows: [count],
    } = await sql<{ total: number }>`
      select count(*)::int total from catalog.collection_publications publication where ${filter}
    `.execute(tx);
    const { rows } = await sql<CollectionPublication>`
      select ${publishedColumns} from catalog.collection_publications publication where ${filter}
      order by publication.position, publication.name, publication.collection_id
      limit ${pageSize} offset ${(page - 1) * pageSize}
    `.execute(tx);
    return paginated(rows.map(collectionDto), page, pageSize, count?.total ?? 0);
  });
}

export async function resolvePublicCollection(
  db: MerchandisingDb,
  organizationId: string,
  handle: string,
): Promise<PublicCollectionResolutionDto | null> {
  const {
    rows: [row],
  } = await sql<CollectionPublication>`
    select ${publishedColumns} from catalog.collection_public_handles alias
    join catalog.collection_publications publication using (organization_id, collection_id)
    where alias.organization_id = ${organizationId} and alias.handle = ${handle}
      and publication.version is not null and ${activeOrganization}
  `.execute(db);
  return row
    ? { collection: collectionDto(row), redirectedFrom: row.handle === handle ? null : handle }
    : null;
}

export async function getPublishedCollectionProducts(
  db: MerchandisingDb,
  organizationId: string,
  collectionId: string,
) {
  const { rows } = await sql<{ product_id: string }>`
    select item.product_id from catalog.collection_publication_products item
    join catalog.collection_publications publication using (organization_id, collection_id)
    where item.organization_id = ${organizationId} and item.collection_id = ${collectionId}
      and publication.version is not null and ${activeOrganization}
    order by item.position
  `.execute(db);
  return rows.map(({ product_id }) => product_id);
}

export function searchPublicCollection(
  db: MerchandisingDb,
  handle: string,
  input: StorefrontDiscoveryQuery,
) {
  return merchandisingRead(db, async (tx): Promise<CollectionDiscoveryDto | null> => {
    const collection = await resolvePublicCollection(tx, input.organizationId, handle);
    if (!collection) return null;
    const orderedProductIds = await getPublishedCollectionProducts(
      tx,
      input.organizationId,
      collection.collection.id,
    );
    return { ...(await searchStorefront(tx, { ...input, orderedProductIds })), collection };
  });
}

export function searchPublicFeatured(db: MerchandisingDb, input: StorefrontDiscoveryQuery) {
  return merchandisingRead(db, async (tx) => {
    const selector = input.categoryPath
      ? { path: input.categoryPath }
      : input.categoryId
        ? { categoryId: input.categoryId }
        : null;
    const category = selector
      ? await resolvePublicCategory(tx, input.organizationId, selector)
      : null;
    if (selector && !category) return null;
    const orderedProductIds = await getReleasedRankingProducts(tx, {
      organizationId: input.organizationId,
      categoryId: category?.category.id ?? null,
    });
    return searchStorefront(tx, { ...input, orderedProductIds });
  });
}

function publicSection(section: HomepageSectionInput): PublicHomepageSectionDto {
  return {
    id: section.id,
    title: section.title,
    description: section.description ?? null,
    productLimit: section.productLimit,
    source: section.source.type === 'FEATURED' ? { type: 'FEATURED' } : section.source,
  };
}

export function getPublicHomepage(db: MerchandisingDb, organizationId: string) {
  return merchandisingRead(db, async (tx): Promise<PublicHomepageMerchandisingDto> => {
    const state = await readHomepageState(tx, organizationId);
    const publication = state ? publicationDto(state.published_version, state.published_at) : null;
    return publication
      ? {
          publication,
          fallback: false,
          sections: (
            await readHomepageSections(tx, organizationId, true, { includeProducts: false })
          ).map(publicSection),
        }
      : { publication: null, fallback: true, sections: [publicSection(fallbackHomepageSection)] };
  });
}

export async function searchHomepageSource(
  db: MerchandisingDb,
  organizationId: string,
  section: HomepageSectionInput,
  fallback = false,
) {
  const base = { organizationId, pageSize: section.productLimit };
  const { source } = section;
  switch (source.type) {
    case 'AUTOMATIC':
      return searchStorefront(db, {
        ...base,
        sort: 'NEWEST',
        ...(fallback ? {} : { automaticSource: source.source }),
      });
    case 'COLLECTION':
      return searchStorefront(db, {
        ...base,
        orderedProductIds: await getPublishedCollectionProducts(
          db,
          organizationId,
          source.collectionId,
        ),
      });
    case 'FEATURED':
      return searchStorefront(db, { ...base, orderedProductIds: source.productIds });
  }
}

export function searchPublicHomepageSection(
  db: MerchandisingDb,
  organizationId: string,
  sectionId: string,
) {
  return merchandisingRead(db, async (tx): Promise<PublicHomepageProductsDto | null> => {
    const state = await readHomepageState(tx, organizationId);
    const fallback = !state?.published_version;
    const sections = fallback
      ? [fallbackHomepageSection]
      : await readHomepageSections(tx, organizationId, true, { sectionId });
    const section = sections.find(({ id }) => id === sectionId);
    if (!section) return null;
    const { items } = await searchHomepageSource(tx, organizationId, section, fallback);
    return {
      sectionId,
      publication: state ? publicationDto(state.published_version, state.published_at) : null,
      items,
    };
  });
}
