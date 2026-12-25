import {
  compareMoneyAmounts,
  storefrontDiscoveryLimits as limits,
  type StorefrontAvailabilityFilterDto,
  type StorefrontDiscoverySortDto,
} from '@maevelle/contracts';

export type StorefrontSearchParams = Record<string, string | string[] | undefined>;
export type CatalogQuery = {
  query?: string | undefined;
  minimumPrice?: string | undefined;
  maximumPrice?: string | undefined;
  availability?: StorefrontAvailabilityFilterDto | undefined;
  sort?: StorefrontDiscoverySortDto | undefined;
  facet?: readonly string[] | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
};

export const catalogMoneyPattern = '\\d{1,16}(?:\\.\\d{1,4})?';
export const availabilityLabels = { IN_STOCK: 'Available', OUT_OF_STOCK: 'Unavailable' };
const moneyPattern = new RegExp(`^${catalogMoneyPattern}$`, 'u');
const sorts = new Set(['RELEVANCE', 'RECOMMENDED', 'NEWEST', 'PRICE_ASC', 'PRICE_DESC']);

export function firstParameter(value: string | string[] | undefined): string | undefined {
  return (Array.isArray(value) ? value[0] : value)?.trim() || undefined;
}

function positiveInteger(value: string | undefined, maximum: number) {
  if (!value || !/^\d+$/u.test(value)) return;
  const numeric = Number(value);
  if (numeric >= 1 && numeric <= maximum) return numeric;
}

export function parseCatalogPage(value: string | undefined) {
  return positiveInteger(value, limits.page);
}

function parseFacets(input: StorefrontSearchParams['facet']) {
  const groups = new Set<string>();
  const selected = new Set<string>();
  for (const facet of typeof input === 'string' ? [input] : (input ?? [])) {
    if (selected.size >= limits.facetSelections) break;
    const separator = facet.indexOf('=');
    const key = facet.slice(0, separator);
    const value = facet.slice(separator + 1).normalize('NFC');
    if (
      separator < 1 ||
      !/^(?:color|(?:option|attribute):[a-z0-9]+(?:-[a-z0-9]+)*)$/u.test(key) ||
      !value.trim() ||
      /\p{Cc}/u.test(value) ||
      [...value].length > limits.facetValueLength ||
      [...facet].length > 220 ||
      (!groups.has(key) && groups.size >= limits.facetGroups)
    )
      continue;
    groups.add(key);
    selected.add(`${key}=${value}`);
  }
  return [...selected].sort();
}

export function parseCatalogSearchParams(parameters: StorefrontSearchParams): CatalogQuery {
  const query = [
    ...(firstParameter(parameters.q)
      ?.normalize('NFC')
      .replace(/\p{Cc}+/gu, ' ')
      .replace(/\s+/gu, ' ')
      .trim() ?? ''),
  ]
    .slice(0, limits.queryLength)
    .join('');
  const rawMin = firstParameter(parameters.minimumPrice);
  const rawMax = firstParameter(parameters.maximumPrice);
  const minimumPrice = rawMin && moneyPattern.test(rawMin) ? rawMin : undefined;
  const maximumPrice = rawMax && moneyPattern.test(rawMax) ? rawMax : undefined;
  const inverted =
    minimumPrice && maximumPrice && compareMoneyAmounts(minimumPrice, maximumPrice) > 0;
  const sort = firstParameter(parameters.sort) as StorefrontDiscoverySortDto | undefined;
  const availability = firstParameter(parameters.availability);
  const page = parseCatalogPage(firstParameter(parameters.page));
  const pageSize = positiveInteger(firstParameter(parameters.pageSize), limits.pageSize);
  const facet = parseFacets(parameters.facet);
  return {
    ...(query ? { query } : {}),
    ...(!inverted && minimumPrice ? { minimumPrice } : {}),
    ...(!inverted && maximumPrice ? { maximumPrice } : {}),
    ...(availability === 'IN_STOCK' || availability === 'OUT_OF_STOCK' ? { availability } : {}),
    ...(sort && sorts.has(sort) ? { sort } : {}),
    ...(page && page > 1 ? { page } : {}),
    ...(pageSize ? { pageSize } : {}),
    ...(facet.length ? { facet } : {}),
  };
}

export type CatalogUrlDefaults = {
  readonly sort?: StorefrontDiscoverySortDto | undefined;
  readonly pageSize?: number | undefined;
};

export const DEFAULT_CATALOG_PAGE_SIZE = 24;

export function defaultSortForCatalogPath(
  pathname: string,
  hasQuery = false,
): StorefrontDiscoverySortDto {
  if (hasQuery) return 'RELEVANCE';
  if (pathname === '/new-arrivals' || pathname.startsWith('/categories/')) return 'NEWEST';
  return 'RECOMMENDED';
}

export function catalogParameters(
  query: CatalogQuery,
  defaults?: CatalogUrlDefaults,
): URLSearchParams {
  const parameters = new URLSearchParams();
  const normalizedQuery = query.query?.trim();
  const defaultSort = defaults?.sort ?? (normalizedQuery ? 'RELEVANCE' : undefined);
  const defaultPageSize = defaults?.pageSize ?? DEFAULT_CATALOG_PAGE_SIZE;

  if (normalizedQuery) parameters.set('q', normalizedQuery);
  if (query.minimumPrice) parameters.set('minimumPrice', query.minimumPrice);
  if (query.maximumPrice) parameters.set('maximumPrice', query.maximumPrice);
  if (query.availability) parameters.set('availability', query.availability);
  if (query.sort && query.sort !== defaultSort) parameters.set('sort', query.sort);
  if (query.page && query.page > 1) parameters.set('page', String(query.page));
  if (query.pageSize && query.pageSize !== defaultPageSize) {
    parameters.set('pageSize', String(query.pageSize));
  }
  const uniqueFacets = [...new Set(query.facet ?? [])].sort();
  for (const facet of uniqueFacets) parameters.append('facet', facet);
  return parameters;
}

export function catalogHref(
  pathname: string,
  query: CatalogQuery,
  overrides: Partial<CatalogQuery> = {},
  defaults?: CatalogUrlDefaults,
) {
  const merged = { ...query, ...overrides };
  const resolvedDefaults: CatalogUrlDefaults = defaults ?? {
    sort: defaultSortForCatalogPath(pathname, Boolean(merged.query?.trim())),
    pageSize: DEFAULT_CATALOG_PAGE_SIZE,
  };
  const suffix = catalogParameters(merged, resolvedDefaults).toString();
  return suffix ? `${pathname}?${suffix}` : pathname;
}

export function clearCatalogFilters(query: CatalogQuery): CatalogQuery {
  return { query: query.query, sort: query.sort, pageSize: query.pageSize };
}

export function hasCatalogFilters(query: CatalogQuery) {
  return Boolean(
    query.minimumPrice || query.maximumPrice || query.availability || query.facet?.length,
  );
}

export function categoryHref(path: string) {
  return `/categories/${path.split('/').map(encodeURIComponent).join('/')}`;
}
