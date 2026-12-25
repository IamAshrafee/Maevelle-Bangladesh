'use client';

import { useEffect } from 'react';
import {
  extractAttributionParams,
  formatNormalizedHref,
  mergeSearchParams,
  replaceUrlInPlace,
} from '@/lib/navigation/url-state';
import {
  DEFAULT_CATALOG_PAGE_SIZE,
  catalogParameters,
  defaultSortForCatalogPath,
  parseCatalogSearchParams,
  type StorefrontSearchParams,
} from '../search-params';

function searchParamsToRecord(search: string): StorefrontSearchParams {
  const params = new URLSearchParams(search);
  const record: StorefrontSearchParams = {};
  for (const key of new Set(params.keys())) {
    const values = params.getAll(key);
    record[key] = values.length > 1 ? values : values[0];
  }
  return record;
}

/**
 * Quietly strips malformed, unknown, duplicate, or default-valued catalog query
 * parameters from the browser address bar using shallow `replaceState` (preserving
 * `__maevelleNavKey`, scroll position, attribution params, and `#hash`).
 */
export function CatalogUrlNormalizer({
  pathname,
  queryKey,
}: {
  readonly pathname: string;
  readonly queryKey?: string;
}) {
  useEffect(() => {
    if (typeof window === 'undefined' || !window.location.search) return;
    const rawSearch = window.location.search;
    const parsed = parseCatalogSearchParams(searchParamsToRecord(rawSearch));
    const defaultSort = defaultSortForCatalogPath(pathname, Boolean(parsed.query));
    const canonical = catalogParameters(parsed, {
      sort: defaultSort,
      pageSize: DEFAULT_CATALOG_PAGE_SIZE,
    });
    const attribution = extractAttributionParams(rawSearch);
    const nextUrl = formatNormalizedHref(
      window.location.pathname,
      mergeSearchParams(canonical, attribution),
      window.location.hash,
    );
    replaceUrlInPlace(nextUrl);
  }, [pathname, queryKey]);

  return null;
}
