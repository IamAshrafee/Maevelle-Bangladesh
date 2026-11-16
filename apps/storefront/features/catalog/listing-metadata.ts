import type { Metadata } from 'next';
import { catalogHref, hasCatalogFilters, type CatalogQuery } from './search-params';
import { storefrontSeoPolicy } from '@/lib/seo/route-policy';

export function listingMetadata(
  kind: 'SHOP' | 'CATEGORY',
  pathname: string,
  title: string,
  description: string,
  query: CatalogQuery,
): Metadata {
  const policy = storefrontSeoPolicy[kind];
  const defaultSort = kind === 'SHOP' ? 'RECOMMENDED' : 'NEWEST';
  const filtered =
    hasCatalogFilters(query) ||
    Boolean(
      query.query ||
      (query.sort && query.sort !== defaultSort) ||
      (query.pageSize && query.pageSize !== 24),
    );
  return {
    title,
    description,
    alternates: { canonical: catalogHref(pathname, { page: query.page }) },
    robots: { index: policy.index && !filtered, follow: policy.follow },
  };
}
