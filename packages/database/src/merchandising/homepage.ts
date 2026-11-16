import {
  automaticMerchandisingSources,
  merchandisingLimits,
  type HomepageMerchandisingDto,
  type HomepageSectionInput,
  type HomepageSourceInput,
  type MerchandisingPreviewDto,
} from '@maevelle/contracts';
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

type HomepageTarget = MerchandisingActor & { version: number };
type HomepageRow = { version: string; published_version: string | null; published_at: Date | null };
type SectionRow = {
  id: string;
  title: string;
  description: string | null;
  enabled: boolean;
  product_limit: number;
  source_type: HomepageSourceInput['type'];
  collection_id: string | null;
  automatic_source: (typeof automaticMerchandisingSources)[number] | null;
  product_ids: string[];
};

export const fallbackHomepageSectionId = '00000000-0000-4000-8000-000000000001';
export const fallbackHomepageSection: HomepageSectionInput = {
  id: fallbackHomepageSectionId,
  title: 'New Arrivals',
  description: null,
  enabled: true,
  productLimit: 8,
  source: { type: 'AUTOMATIC', source: 'NEW_ARRIVALS' },
};

export async function readHomepageState(db: MerchandisingDb, organizationId: string, lock = false) {
  const {
    rows: [row],
  } = await sql<HomepageRow>`
    select version, published_version, published_at from catalog.homepage_merchandising
    where organization_id = ${organizationId} ${lock ? sql`for update` : sql``}
  `.execute(db);
  return row;
}

async function lockHomepage(db: MerchandisingDb, organizationId: string) {
  const existing = await readHomepageState(db, organizationId, true);
  if (existing) return existing;
  await sql`insert into catalog.homepage_merchandising (organization_id)
    values (${organizationId}) on conflict do nothing`.execute(db);
  return (await readHomepageState(db, organizationId, true))!;
}

export async function readHomepageSections(
  db: MerchandisingDb,
  organizationId: string,
  released: boolean,
  options: { sectionId?: string; includeProducts?: boolean } = {},
) {
  const { sectionId, includeProducts = true } = options;
  const { rows } = await sql<SectionRow>`
    select section.*, case when ${includeProducts} then array(
      select product_id from catalog.homepage_merchandising_products item
      where item.organization_id = section.organization_id and item.released = section.released
        and item.section_id = section.id order by item.position
    ) else array[]::uuid[] end product_ids
    from catalog.homepage_merchandising_sections section
    where section.organization_id = ${organizationId} and section.released = ${released}
      ${sectionId ? sql`and section.id = ${sectionId}` : sql``}
      and (not ${released} or (section.enabled and (section.collection_id is null or exists (
        select 1 from catalog.collection_publications collection where collection.organization_id = section.organization_id
          and collection.collection_id = section.collection_id and collection.version is not null
      ))))
    order by section.position
  `.execute(db);
  return rows.map((row): HomepageSectionInput => ({
    id: row.id,
    title: row.title,
    description: row.description,
    enabled: row.enabled,
    productLimit: row.product_limit,
    source:
      row.source_type === 'COLLECTION'
        ? { type: 'COLLECTION', collectionId: row.collection_id! }
        : row.source_type === 'AUTOMATIC'
          ? { type: 'AUTOMATIC', source: row.automatic_source! }
          : { type: 'FEATURED', productIds: row.product_ids },
  }));
}

export function getHomepageMerchandising(db: MerchandisingDb, organizationId: string) {
  return merchandisingRead(db, async (tx): Promise<HomepageMerchandisingDto> => {
    const row = await readHomepageState(tx, organizationId);
    return {
      version: Number(row?.version ?? 0),
      publication: row ? publicationDto(row.published_version, row.published_at) : null,
      sections: row ? await readHomepageSections(tx, organizationId, false) : [],
      automaticSources: automaticMerchandisingSources,
    };
  });
}

function normalizeSections(sections: readonly HomepageSectionInput[]) {
  const ids = sections.map(({ id }) => id.toLowerCase());
  if (
    sections.length > merchandisingLimits.homepageSections ||
    ids.includes(fallbackHomepageSectionId) ||
    new Set(ids).size !== ids.length
  ) {
    throw new CatalogDomainError(
      'VALIDATION_FAILED',
      'Use distinct section identifiers within the section limit.',
      { field: 'sections' },
    );
  }
  return sections.map((section, index): HomepageSectionInput => {
    const title = section.title.trim();
    const description = section.description?.trim() || null;
    if (!title || title.length > merchandisingLimits.title) {
      throw new CatalogDomainError('VALIDATION_FAILED', 'Enter a valid section title.', {
        field: `sections[${index}].title`,
      });
    }
    const source = section.source;
    return {
      ...section,
      id: ids[index]!,
      title,
      description,
      source:
        source.type === 'FEATURED'
          ? {
              type: 'FEATURED',
              productIds: validateProductOrder(
                source.productIds,
                merchandisingLimits.featuredProducts,
                `sections[${index}].source.productIds`,
              ),
            }
          : source.type === 'COLLECTION'
            ? { type: 'COLLECTION', collectionId: source.collectionId.toLowerCase() }
            : source,
    };
  });
}

function selectedIds(sections: readonly HomepageSectionInput[]) {
  return {
    collectionIds: [
      ...new Set(
        sections.flatMap(({ source }) =>
          source.type === 'COLLECTION' ? [source.collectionId] : [],
        ),
      ),
    ],
    productIds: [
      ...new Set(
        sections.flatMap(({ source }) => (source.type === 'FEATURED' ? source.productIds : [])),
      ),
    ],
  };
}

async function availableCollections(
  db: MerchandisingDb,
  organizationId: string,
  ids: readonly string[],
  released: boolean,
) {
  if (!ids.length) return new Set<string>();
  const { rows } = await sql<{ id: string }>`
    select collection.id from catalog.collections collection where collection.organization_id = ${organizationId}
      and collection.id = any(${ids}::uuid[])
      and (not ${released} or exists (select 1 from catalog.collection_publications publication
        where publication.organization_id = collection.organization_id and publication.collection_id = collection.id
          and publication.version is not null))
  `.execute(db);
  return new Set(rows.map(({ id }) => id));
}

export async function homepageSectionIssues(
  db: MerchandisingDb,
  organizationId: string,
  sections: readonly HomepageSectionInput[],
) {
  const { collectionIds, productIds } = selectedIds(sections);
  const collections = await availableCollections(db, organizationId, collectionIds, true);
  const products = productIds.length ? await productIssues(db, organizationId, productIds) : [];
  const ineligible = new Set(products.map(({ id }) => id));
  return sections.flatMap((section): MerchandisingPreviewDto['issues'][number][] => {
    const { source } = section;
    const field = `sections.${section.id}.source`;
    switch (source.type) {
      case 'AUTOMATIC':
        return [];
      case 'COLLECTION':
        return collections.has(source.collectionId)
          ? []
          : [
              {
                field: `${field}.collectionId`,
                code: 'UNPUBLISHED_COLLECTION',
                id: source.collectionId,
              },
            ];
      case 'FEATURED':
        return source.productIds
          .filter((id) => ineligible.has(id))
          .map((id) => ({ field: `${field}.productIds`, code: 'INELIGIBLE_PRODUCT', id }));
    }
  });
}

export function saveHomepageMerchandising(
  db: MerchandisingDb,
  input: HomepageTarget & { sections: readonly HomepageSectionInput[] },
) {
  const sections = normalizeSections(input.sections);
  return withinMerchandisingTransaction(db, async (tx) => {
    const { organizationId } = input;
    const row = await lockHomepage(tx, organizationId);
    expectVersion(Number(row.version), input.version);
    const { collectionIds, productIds } = selectedIds(sections);
    await lockProducts(tx, organizationId, productIds, 'reference');
    if (collectionIds.length) {
      await sql`select id from catalog.collections where organization_id = ${organizationId}
        and id = any(${collectionIds}::uuid[]) order by id for key share`.execute(tx);
    }
    const existing = await availableCollections(tx, organizationId, collectionIds, false);
    if (existing.size !== collectionIds.length) {
      throw new CatalogDomainError(
        'VALIDATION_FAILED',
        'Choose collections in this organization.',
        {
          field: 'sections',
          collectionIds: collectionIds.filter((id) => !existing.has(id)),
        },
      );
    }
    await requireOwnedProducts(tx, organizationId, productIds);
    await removeHomepageSections(tx, organizationId, false);
    if (sections.length) {
      await sql`
        insert into catalog.homepage_merchandising_sections
          (organization_id, released, id, position, title, description, enabled, product_limit, source_type, collection_id, automatic_source)
        values ${sql.join(
          sections.map(
            (section, position) => sql`
          (${organizationId}, false, ${section.id}, ${position}, ${section.title}, ${section.description ?? null},
           ${section.enabled}, ${section.productLimit}, ${section.source.type},
           ${section.source.type === 'COLLECTION' ? section.source.collectionId : null},
           ${section.source.type === 'AUTOMATIC' ? section.source.source : null})`,
          ),
        )}
      `.execute(tx);
    }
    const products = sections.flatMap(({ id, source }) =>
      source.type === 'FEATURED'
        ? source.productIds.map(
            (productId, position) =>
              sql`(${organizationId}, false, ${id}, ${productId}, ${position})`,
          )
        : [],
    );
    if (products.length) {
      await sql`insert into catalog.homepage_merchandising_products
        (organization_id, released, section_id, product_id, position) values ${sql.join(products)}`.execute(
        tx,
      );
    }
    await sql`update catalog.homepage_merchandising set version = version + 1 where organization_id = ${organizationId}`.execute(
      tx,
    );
    await recordMerchandisingEvent(tx, {
      ...input,
      action: 'draft_saved',
      target: 'homepage',
      targetId: organizationId,
      version: input.version + 1,
      summary: { sections: sections.length },
    });
    return getHomepageMerchandising(tx, organizationId);
  });
}

async function removeHomepageSections(
  db: MerchandisingDb,
  organizationId: string,
  released: boolean,
) {
  await sql`delete from catalog.homepage_merchandising_sections where organization_id = ${organizationId}
    and released = ${released}`.execute(db);
}

export function changeHomepagePublication(
  db: MerchandisingDb,
  input: HomepageTarget & { action: PublicationAction },
) {
  return withinMerchandisingTransaction(db, async (tx) => {
    const { organizationId } = input;
    const row = await lockHomepage(tx, organizationId);
    const version = Number(row.version);
    const publish = input.action === 'publish';
    if (publish && isPublishReplay(version, row.published_version, input.version)) {
      return getHomepageMerchandising(tx, organizationId);
    }
    expectVersion(version, input.version);
    if (!publish && !row.published_version) return getHomepageMerchandising(tx, organizationId);

    if (publish) {
      const sections = (await readHomepageSections(tx, organizationId, false)).filter(
        ({ enabled }) => enabled,
      );
      const { productIds, collectionIds } = selectedIds(sections);
      await lockProducts(tx, organizationId, productIds, 'publish');
      if (collectionIds.length) {
        await sql`select id from catalog.collections where organization_id = ${organizationId}
          and id = any(${collectionIds}::uuid[]) order by id for share`.execute(tx);
      }
      requireNoIssues(await homepageSectionIssues(tx, organizationId, sections));
    }
    await removeHomepageSections(tx, organizationId, true);
    if (publish) {
      await sql`
        insert into catalog.homepage_merchandising_sections
          (organization_id, released, id, position, title, description, enabled, product_limit, source_type, collection_id, automatic_source)
        select organization_id, true, id, position, title, description, enabled, product_limit, source_type, collection_id, automatic_source
        from catalog.homepage_merchandising_sections where organization_id = ${organizationId} and not released and enabled
      `.execute(tx);
      await sql`
        insert into catalog.homepage_merchandising_products (organization_id, released, section_id, product_id, position)
        select item.organization_id, true, item.section_id, item.product_id, item.position
        from catalog.homepage_merchandising_products item join catalog.homepage_merchandising_sections section
          on section.organization_id = item.organization_id and section.id = item.section_id and section.released
        where item.organization_id = ${organizationId} and not item.released
      `.execute(tx);
    }
    await sql`
      update catalog.homepage_merchandising set version = version + 1, published_version = ${publish ? version + 1 : null},
        published_at = ${publish ? sql`clock_timestamp()` : sql`null`}
      where organization_id = ${organizationId}
    `.execute(tx);
    await recordMerchandisingEvent(tx, {
      ...input,
      action: publish ? 'published' : 'unpublished',
      target: 'homepage',
      targetId: organizationId,
      version: version + 1,
      release: true,
    });
    return getHomepageMerchandising(tx, organizationId);
  });
}
