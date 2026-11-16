'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type {
  StorefrontDiscoveryFacetDto,
  StorefrontDiscoveryResultDto,
  StorefrontDiscoverySortDto,
} from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { CatalogFilterSheet } from './catalog-filter-sheet';
import { catalogHref, clearCatalogFilters, type CatalogQuery } from '../search-params';

const sorts = [
  ['RECOMMENDED', 'Recommended'],
  ['NEWEST', 'Newest'],
  ['PRICE_ASC', 'Price: low to high'],
  ['PRICE_DESC', 'Price: high to low'],
] as const;

export function CatalogToolbar({
  pathname,
  query,
  sort,
  total,
  facets,
  availability,
}: {
  readonly pathname: string;
  readonly query: CatalogQuery;
  readonly sort: StorefrontDiscoverySortDto;
  readonly total: number;
  readonly facets: readonly StorefrontDiscoveryFacetDto[];
  readonly availability: StorefrontDiscoveryResultDto['filters']['availabilityCounts'];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [sheet, setSheet] = useState({ open: false, session: 0 });
  const filterCount =
    Number(Boolean(query.availability)) +
    Number(Boolean(query.minimumPrice || query.maximumPrice)) +
    (query.facet?.length ?? 0);
  const close = () => setSheet((current) => ({ ...current, open: false }));

  function navigate(next: CatalogQuery) {
    const href = catalogHref(pathname, next, { page: undefined });
    if (href !== catalogHref(pathname, query))
      startTransition(() => router.push(href, { scroll: false }));
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-y border-border py-3">
        <p role="status" className="text-label-md text-on-surface-variant">
          {pending
            ? 'Updating products…'
            : `${total.toLocaleString('en-BD')} ${total === 1 ? 'product' : 'products'}`}
        </p>
        <div className="grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-2 sm:w-auto">
          <Button
            variant="outline"
            aria-haspopup="dialog"
            aria-expanded={sheet.open}
            aria-disabled={pending}
            onClick={(event) => {
              if (pending) return;
              event.currentTarget.focus({ preventScroll: true });
              setSheet((current) => ({ open: true, session: current.session + 1 }));
            }}
          >
            Filters{filterCount ? ` (${filterCount})` : ''}
          </Button>
          <Select
            aria-label="Sort products"
            sizeVariant="lg"
            className="max-md:text-base pointer-coarse:text-base"
            value={sort}
            disabled={pending}
            onChange={(event) =>
              navigate({ ...query, sort: event.target.value as StorefrontDiscoverySortDto })
            }
          >
            {(query.query || sort === 'RELEVANCE') && <option value="RELEVANCE">Relevance</option>}
            {sorts.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <CatalogFilterSheet
        key={sheet.session}
        open={sheet.open}
        close={close}
        apply={(filters) => {
          close();
          navigate({ ...clearCatalogFilters(query), ...filters });
        }}
        query={query}
        facets={facets}
        availability={availability}
      />
    </>
  );
}
