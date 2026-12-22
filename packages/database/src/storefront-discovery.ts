import {
  storefrontDiscoveryLimits,
  normalizeStorefrontSearchTerm,
  storefrontSuggestionLimit,
  type StorefrontSearchSuggestionDto,
  type AutomaticMerchandisingSource,
  type StorefrontDiscoveryCardDto,
  type StorefrontDiscoveryFacetDto,
  type StorefrontDiscoveryResultDto,
  type StorefrontDiscoverySelectionDto,
  type StorefrontDiscoverySortDto,
} from '@maevelle/contracts';
import { sql, type Kysely } from 'kysely';
import { merchandisingRead, publicProductEligibility } from './merchandising/shared.js';
import {
  effectiveVariantPricesSql,
  sellableVariantStockSql,
} from './commerce/public-variant-facts.js';
import type { DatabaseSchema } from './index.js';
import { storefrontCardMediaSql } from './storefront-card-media.js';
import { categoryTreeSql, resolvePublicCategory } from './storefront-categories.js';
import { storefrontFacetChoicesSql, storefrontFacetSummarySql } from './storefront-facets.js';

export interface StorefrontDiscoveryQuery {
  organizationId: string;
  query?: string;
  categoryId?: string;
  categoryPath?: string;
  minimumPrice?: string;
  maximumPrice?: string;
  availability?: 'IN_STOCK' | 'OUT_OF_STOCK';
  sort?: StorefrontDiscoverySortDto;
  facets?: readonly StorefrontDiscoverySelectionDto[];
  page?: number;
  pageSize?: number;
  orderedProductIds?: readonly string[];
  featuredProductIds?: readonly string[];
  automaticSource?: AutomaticMerchandisingSource;
}

type DiscoveryRow = {
  total: number;
  minimum_price: string | null;
  maximum_price: string | null;
  in_stock_count: number;
  out_of_stock_count: number;
  facets: StorefrontDiscoveryFacetDto[];
  items: StorefrontDiscoveryCardDto[];
};

function matchingTextSql(organizationId: string, query: string) {
  return sql`
    select product_id, max(rank) rank
    from (
      select product_id, ts_rank_cd(document, websearch_to_tsquery('simple', ${query}))
        + similarity(title, ${query}) * 0.35 rank
      from search.catalog_documents
      where organization_id = ${organizationId}
        and (document @@ websearch_to_tsquery('simple', ${query}) or title % ${query})
      union all
      select fallback.id, 0.2
      from catalog.products fallback
      where fallback.organization_id = ${organizationId}
        and fallback.status = 'ACTIVE' and fallback.publication_status = 'PUBLISHED'
        and not exists (
          select 1 from search.catalog_documents existing
          where existing.organization_id = fallback.organization_id and existing.product_id = fallback.id
        )
        and to_tsvector('simple', normalize(concat_ws(' ', fallback.title, fallback.description)))
          @@ websearch_to_tsquery('simple', ${query})
      union all
      select product_id, 2.0
      from catalog.product_variants
      where organization_id = ${organizationId} and status = 'ACTIVE'
        and sku_normalized = upper(${query})
    ) hits
    group by product_id
  `;
}

export async function searchStorefrontSuggestions(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  query: string,
): Promise<readonly StorefrontSearchSuggestionDto[]> {
  return merchandisingRead(db, async (tx) => {
    const result = await sql<StorefrontSearchSuggestionDto>`
      with text_matches as (${matchingTextSql(organizationId, query)})
      select product.id::text as id, product.handle, product.title
      from catalog.products product
      left join text_matches hit on hit.product_id = product.id
      where product.organization_id = ${organizationId}
        and (hit.product_id is not null or starts_with(lower(product.title), lower(${query})))
        and ${publicProductEligibility}
      order by coalesce(hit.rank, 0) desc,
        starts_with(lower(product.title), lower(${query})) desc, product.title, product.id
      limit ${storefrontSuggestionLimit}
    `.execute(tx);
    return result.rows;
  });
}

export async function searchStorefront(
  db: Kysely<DatabaseSchema>,
  input: StorefrontDiscoveryQuery,
): Promise<StorefrontDiscoveryResultDto> {
  const query = input.query ? normalizeStorefrontSearchTerm(input.query) || null : null;
  const page = input.page ?? 1;
  const pageSize = input.pageSize ?? storefrontDiscoveryLimits.defaultPageSize;
  if (
    !Number.isInteger(page) ||
    page < 1 ||
    page > storefrontDiscoveryLimits.page ||
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > storefrontDiscoveryLimits.pageSize
  )
    throw new RangeError('Discovery page is outside supported bounds.');
  const sort = input.sort ?? (query ? 'RELEVANCE' : 'RECOMMENDED');
  const applied = {
    query,
    sort,
    minimumPrice: input.minimumPrice ?? null,
    maximumPrice: input.maximumPrice ?? null,
    availability: input.availability ?? null,
    facets: input.facets ?? [],
  };

  return merchandisingRead(db, async (tx) => {
    const selector = input.categoryPath
      ? { path: input.categoryPath }
      : input.categoryId
        ? { categoryId: input.categoryId }
        : null;
    const category = selector
      ? await resolvePublicCategory(tx, input.organizationId, selector)
      : null;
    const row =
      selector && !category
        ? undefined
        : await readDiscovery(tx, input, applied, category, page, pageSize);
    const total = row?.total ?? 0;
    const totalPages = Math.ceil(total / pageSize);
    return {
      items: row?.items ?? [],
      total,
      page,
      pageSize,
      category,
      applied,
      pagination: {
        totalPages,
        nextPage: page < Math.min(totalPages, storefrontDiscoveryLimits.page) ? page + 1 : null,
        previousPage: page > 1 && totalPages > 0 ? Math.min(page - 1, totalPages) : null,
        outOfRange: page > Math.max(1, totalPages),
      },
      filters: {
        minimumPrice: row?.minimum_price ?? null,
        maximumPrice: row?.maximum_price ?? null,
        availabilityCounts: {
          IN_STOCK: row?.in_stock_count ?? 0,
          OUT_OF_STOCK: row?.out_of_stock_count ?? 0,
        },
        availability: [
          ...(row?.in_stock_count ? (['IN_STOCK'] as const) : []),
          ...(row?.out_of_stock_count ? (['OUT_OF_STOCK'] as const) : []),
        ],
      },
      facets: row?.facets ?? [],
    };
  });
}

async function readDiscovery(
  db: Kysely<DatabaseSchema>,
  { organizationId, orderedProductIds, featuredProductIds, automaticSource }: StorefrontDiscoveryQuery,
  applied: StorefrontDiscoveryResultDto['applied'],
  category: StorefrontDiscoveryResultDto['category'],
  page: number,
  pageSize: number,
) {
  const { query, sort, minimumPrice, maximumPrice, availability, facets } = applied;
  const preferSelection =
    facets.length > 0 || minimumPrice !== null || maximumPrice !== null || availability !== null;
  const categoryScope = category
    ? sql`
    select distinct link.product_id from category_tree tree
    join catalog.product_categories link on link.category_id = tree.id
      and link.organization_id = ${organizationId}
    where tree.visible and ${category.category.id}::uuid = any(tree.lineage)
  `
    : sql`select null::uuid product_id where false`;
  const explicitProductOrder = orderedProductIds ?? featuredProductIds;
  const browsePriority = !query && sort === 'RECOMMENDED' && !automaticSource;
  const priority =
    explicitProductOrder !== undefined
      ? sql`select id product_id, ordinality position from unnest(${explicitProductOrder}::uuid[]) with ordinality item(id, ordinality)`
      : browsePriority
        ? sql`
      select item.product_id, item.position::bigint
      from catalog.merchandising_rankings ranking
      join catalog.merchandising_ranking_products item
        on item.organization_id = ranking.organization_id and item.ranking_id = ranking.id and item.released
      where ranking.organization_id = ${organizationId} and ranking.published_version is not null
        and ${category ? sql`ranking.category_id = ${category.category.id}` : sql`ranking.category_id is null`}
    `
        : sql`select null::uuid product_id, null::bigint position where false`;
  const sale = automaticSource === 'SALE';
  const result = await sql<DiscoveryRow>`
    with recursive
    active_organization as (
      select id, default_currency from platform.organizations
      where id = ${organizationId} and status = 'ACTIVE'
    ),
    category_tree as (${categoryTreeSql(organizationId)}),
    category_products as (${categoryScope}),
    priority as (${priority}),
    ${query ? sql`text_matches as (${matchingTextSql(organizationId, query)}),` : sql``}
    products as materialized (
      select product.id, product.product_type_id,
        ${automaticSource === 'NEW_ARRIVALS' ? sql`product.first_published_at` : sql`product.published_at`} published_at,
        priority.position editorial_position,
        ${query ? sql`text_matches.rank` : sql`0::real`} rank
      from catalog.products product
      ${query ? sql`join text_matches on text_matches.product_id = product.id` : sql``}
      ${category ? sql`join category_products on category_products.product_id = product.id` : sql``}
      ${orderedProductIds !== undefined ? sql`join` : sql`left join`} priority on priority.product_id = product.id
      where product.organization_id = ${organizationId}
        and exists (select 1 from active_organization)
        and ${publicProductEligibility}
        ${automaticSource === 'NEW_ARRIVALS' ? sql`and product.first_published_at is not null` : sql``}
    ), variants as materialized (
      select variant.id variant_id, product.id product_id, product.product_type_id,
        product.published_at, product.rank, product.editorial_position
      from products product join catalog.product_variants variant
        on variant.product_id = product.id and variant.organization_id = ${organizationId}
        and variant.status = 'ACTIVE'
    ), prices as (${effectiveVariantPricesSql({
      organizationId: sql`${organizationId}`,
      variantScope: sql`variant_id in (select variant_id from variants)`,
      currency: sql`(select default_currency from active_organization)`,
      at: sql`statement_timestamp()`,
    })}), stock as (${sellableVariantStockSql(
      sql`${organizationId}`,
      sql`item.variant_id in (select variant_id from variants)`,
    )}), candidates as materialized (
      select variants.*, prices.amount, prices.compare_at_amount, prices.currency_code,
        (prices.amount is not null and coalesce(stock.available_to_sell, 0) > 0) available
      from variants left join prices using (variant_id) left join stock using (variant_id)
      ${sale ? sql`where prices.amount < prices.compare_at_amount and stock.available_to_sell > 0` : sql``}
    ), choices as materialized (${storefrontFacetChoicesSql(organizationId)}),
    requested as (
      select * from jsonb_to_recordset(${JSON.stringify(facets)}::jsonb) as filters(key text, "values" text[])
    ), matching_keys as (
      select choice.variant_id, array_agg(distinct requested.key) keys
      from requested join choices choice on choice.facet_key = requested.key
        and choice.value = any(requested."values")
      group by choice.variant_id
    ), satisfied as (
      select jsonb_object_agg(variant_id::text, keys) by_variant from matching_keys
    ), evaluated as materialized (
      select candidate.*, array(
        select requested.key from requested
        where not coalesce(
          ((select by_variant from satisfied) -> candidate.variant_id::text) ? requested.key,
          false
        )
      ) || array_remove(array[
        case when (${minimumPrice}::numeric is not null and (candidate.amount is null or candidate.amount < ${minimumPrice}::numeric))
          or (${maximumPrice}::numeric is not null and (candidate.amount is null or candidate.amount > ${maximumPrice}::numeric))
          then 'price' end
      ], null) missing
      from candidates candidate
    ), scoped_availability as (
      select product_id, bool_or(available) available
      from evaluated
      where cardinality(missing) = 0
      group by product_id
    ), matched as materialized (
      select evaluated.*
      from evaluated join scoped_availability scope using (product_id)
      where cardinality(missing) = 0
        and case ${availability}::text
          when 'IN_STOCK' then evaluated.available
          when 'OUT_OF_STOCK' then not scope.available
          else true
        end
    ), families as materialized (
      select distinct on (product_id) product_id, variant_id, amount, currency_code, compare_at_amount,
        published_at, rank, editorial_position, matched.available,
        coalesce(min(amount) filter (where available) over family, min(amount) over family) low,
        coalesce(max(amount) filter (where available) over family, max(amount) over family) high
      from matched
      window family as (partition by product_id)
      order by product_id, matched.available desc, amount asc nulls last, variant_id
    ), page_rows as materialized (
      select families.*,
        row_number() over (order by
          case when ${sort} = 'RECOMMENDED' then editorial_position end asc nulls last,
          case when ${sort} = 'RECOMMENDED' and ${automaticSource !== 'NEW_ARRIVALS'} then available end desc,
          case when ${sort} in ('RELEVANCE', 'RECOMMENDED') then rank end desc,
          case when ${sort} = 'PRICE_ASC' then amount end asc nulls last,
          case when ${sort} = 'PRICE_DESC' then amount end desc nulls last,
          published_at desc nulls last, product_id
        ) position
      from families
      order by position
      limit ${pageSize} offset ${(page - 1) * pageSize}
    ), cards as (
      select position, jsonb_build_object(
        'id', page_rows.product_id, 'handle', product.handle, 'title', product.title, 'description', left(product.description, 240),
        'minimumPrice', amount::text, 'currency', currency_code, 'available', available, 'rank', rank,
        'primaryMediaAssetId', media.assets[1], 'secondaryMediaAssetId', media.assets[2],
        'primaryMediaAlt', media.alt_texts[1],
        'primaryMediaVersions', media.versions->0,
        'secondaryMediaVersions', media.versions->1,
        'averageRating', (rating.rating_sum::numeric / nullif(rating.rating_count, 0))::text,
        'reviewCount', coalesce(rating.rating_count, 0),
        'representative', jsonb_build_object(
          'variantId', variant_id, 'optionValueIds', selection.option_ids,
          'matchingOptions', selection.matching_options
        ),
        'pricing', case when amount is not null then jsonb_build_object(
          'amount', amount::text, 'compareAtAmount', case when compare_at_amount > amount then compare_at_amount::text end,
          'rangeMinimum', low::text, 'rangeMaximum', high::text, 'currency', currency_code,
          'onSale', coalesce(compare_at_amount > amount, false)
        ) end
      ) card
      from page_rows
      join catalog.products product on product.organization_id = ${organizationId}
        and product.id = page_rows.product_id
      cross join lateral (
        select
          coalesce(array_agg(link.option_value_id order by link.option_axis_id), '{}'::uuid[]) option_ids,
          coalesce(jsonb_agg(jsonb_build_object('name', axis.name, 'value', value.display_value)
            order by axis.position, axis.id) filter (where ${preferSelection}), '[]'::jsonb) matching_options
        from catalog.variant_option_values link
        join catalog.product_option_axes axis on axis.organization_id = link.organization_id
          and axis.id = link.option_axis_id
        join catalog.product_option_values value on value.organization_id = link.organization_id
          and value.id = link.option_value_id
        where link.organization_id = ${organizationId} and link.variant_id = page_rows.variant_id
      ) selection
      left join lateral (${storefrontCardMediaSql(organizationId, preferSelection)}) media on true
      left join reviews.product_rating_summary rating on rating.organization_id = ${organizationId}
        and rating.product_id = page_rows.product_id
    ), price_bounds as (
      select min(amount) minimum_price, max(amount) maximum_price, bool_or(available) available
      from evaluated
      where missing <@ array['price']
        and (${availability}::text is distinct from 'IN_STOCK' or available)
      group by product_id
    ), facet_counts as (${storefrontFacetSummarySql(availability)}),
    facet_options as (
      select *, row_number() over (partition by facet_key order by count desc, value) option_order
      from facet_counts
    ), facet_groups as (
      select facet_key key, min(label) label,
        jsonb_agg(jsonb_build_object('value', value, 'label', value_label, 'count', count)
          order by option_order) options
      from facet_options
      where option_order <= 24 or exists (
        select 1 from requested where requested.key = facet_options.facet_key
          and facet_options.value = any(requested."values")
      )
      group by facet_key
      order by (facet_key in (select key from requested)) desc, facet_key
      limit 16
    )
    select (select count(*)::int from families) total,
      (select min(minimum_price)::text from price_bounds
        where ${availability}::text is distinct from 'OUT_OF_STOCK' or not available) minimum_price,
      (select max(maximum_price)::text from price_bounds
        where ${availability}::text is distinct from 'OUT_OF_STOCK' or not available) maximum_price,
      (select count(*)::int from scoped_availability where available) in_stock_count,
      (select count(*)::int from scoped_availability where not available) out_of_stock_count,
      coalesce((select jsonb_agg(to_jsonb(facet_groups)) from facet_groups), '[]') facets,
      coalesce((select jsonb_agg(card order by position) from cards), '[]') items
  `.execute(db);
  return result.rows[0];
}
