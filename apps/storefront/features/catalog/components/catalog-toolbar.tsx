'use client';

import { type ReactNode, useState } from 'react';
import { useRouter } from 'next/navigation';
import type {
  StorefrontDiscoveryFacetDto,
  StorefrontDiscoveryResultDto,
  StorefrontDiscoverySortDto,
} from '@maevelle/contracts';
import { SortControl, type SortControlOption } from '@/components/commerce/sort-control';
import { MotionCount } from '@/components/motion/storefront-motion';
import { cx } from '@/components/ui/classnames';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ClockIcon,
  FilterIcon,
  SparklesIcon,
} from '@/components/ui/icons';
import { catalogHref, clearCatalogFilters, type CatalogQuery } from '../search-params';
import { CatalogFilterSheet } from './catalog-filter-sheet';
import { useCatalogTransition } from './catalog-transition';
import { formatPieceCount } from './listing-layout';

const baseSortOptions: readonly SortControlOption<StorefrontDiscoverySortDto>[] = [
  {
    id: 'RECOMMENDED',
    title: 'Recommended',
    subtitle: 'Curated order and featured highlights',
    icon: SparklesIcon,
  },
  {
    id: 'NEWEST',
    title: 'Newest',
    subtitle: 'Most recently published pieces',
    icon: ClockIcon,
  },
  {
    id: 'PRICE_ASC',
    title: 'Price: Low to High',
    shortLabel: 'Price: Low–High',
    subtitle: 'Most accessible finds first',
    icon: ArrowUpIcon,
  },
  {
    id: 'PRICE_DESC',
    title: 'Price: High to Low',
    shortLabel: 'Price: High–Low',
    subtitle: 'Statement pieces first',
    icon: ArrowDownIcon,
  },
];

const relevanceSortOption: SortControlOption<StorefrontDiscoverySortDto> = {
  id: 'RELEVANCE',
  title: 'Relevance',
  subtitle: 'Closest match to your search',
  icon: SparklesIcon,
};

export function CatalogToolbar({
  pathname,
  query,
  sort,
  total,
  facets,
  availability,
  shortcuts,
  showCount = true,
  sortSubtitle = 'Catalog',
}: {
  readonly pathname: string;
  readonly query: CatalogQuery;
  readonly sort: StorefrontDiscoverySortDto;
  readonly total: number;
  readonly facets: readonly StorefrontDiscoveryFacetDto[];
  readonly availability: StorefrontDiscoveryResultDto['filters']['availabilityCounts'];
  readonly shortcuts?: ReactNode;
  readonly showCount?: boolean;
  readonly sortSubtitle?: string;
}) {
  const router = useRouter();
  const { pending, showPendingCue, startTransition } = useCatalogTransition();
  const [sheet, setSheet] = useState({ open: false, session: 0 });

  const showRelevance = Boolean(query.query || sort === 'RELEVANCE');
  const sortOptions = showRelevance ? [relevanceSortOption, ...baseSortOptions] : baseSortOptions;
  const resetSort: StorefrontDiscoverySortDto = showRelevance ? 'RELEVANCE' : 'RECOMMENDED';

  const filterCount =
    Number(Boolean(query.availability)) +
    Number(Boolean(query.minimumPrice || query.maximumPrice)) +
    (query.facet?.length ?? 0);

  const closeFilter = () => setSheet((current) => ({ ...current, open: false }));

  function navigate(next: CatalogQuery) {
    const href = catalogHref(pathname, next, { page: undefined });
    if (href !== catalogHref(pathname, query)) {
      startTransition(() => router.push(href, { scroll: false }));
    }
  }

  const hasShortcuts = Boolean(shortcuts);

  return (
    <>
      {/* Static calm bar across all viewports (no floating sticky row on mobile).
          On desktop (lg+), category pills sit left and Filter/Sort sit right on one combined row. */}
      <div
        className={cx(
          'flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-4',
          !hasShortcuts && 'lg:justify-between',
        )}
      >
        {hasShortcuts ? (
          <div className="min-w-0 flex-1">{shortcuts}</div>
        ) : (
          <p
            role="status"
            aria-live="polite"
            className={cx(
              'min-w-0 truncate text-label-md font-medium tabular-nums text-on-surface-variant',
              !showPendingCue && !showCount && 'hidden lg:block',
            )}
          >
            {showPendingCue ? 'Updating…' : showCount ? formatPieceCount(total) : ''}
          </p>
        )}

        {hasShortcuts && (
          <span aria-hidden="true" className="hidden h-5 w-px shrink-0 bg-border-subtle lg:block" />
        )}

        <div
          className={cx(
            'flex items-center gap-2',
            hasShortcuts
              ? 'w-full justify-between lg:w-auto lg:shrink-0 lg:justify-end'
              : !showPendingCue && !showCount
                ? 'w-full justify-between lg:w-auto lg:shrink-0 lg:justify-end'
                : 'shrink-0 justify-end',
          )}
        >
          {hasShortcuts && showPendingCue && (
            <span
              role="status"
              aria-live="polite"
              className="sr-only lg:not-sr-only lg:mr-1 lg:text-caption lg:font-medium lg:text-on-surface-variant"
            >
              Updating…
            </span>
          )}
          <button
            aria-disabled={pending || undefined}
            aria-expanded={sheet.open}
            aria-haspopup="dialog"
            aria-label={`Open filters${filterCount > 0 ? ` (${filterCount} active)` : ''}`}
            className={cx(
              'inline-flex min-h-10 shrink-0 cursor-pointer touch-manipulation items-center gap-1.5 rounded-full bg-surface-container-low px-3.5 text-label-md font-semibold text-on-surface sm:gap-2 sm:px-4 pointer-coarse:min-h-11',
              'press-chip hover:bg-surface-container',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
              pending && 'cursor-wait opacity-60',
            )}
            onClick={(event) => {
              if (pending) return;
              event.currentTarget.focus({ preventScroll: true });
              setSheet((current) => ({ open: true, session: current.session + 1 }));
            }}
            type="button"
          >
            <FilterIcon aria-hidden="true" className="text-primary" size={15} />
            <span>Filter</span>
            {filterCount > 0 && (
              <span className="flex min-w-5 items-center justify-center rounded-full bg-primary px-1.5 py-0.5 text-[10px] leading-none font-bold tabular-nums text-white">
                <MotionCount value={filterCount} />
              </span>
            )}
          </button>

          <SortControl<StorefrontDiscoverySortDto>
            ariaLabel="Sort products"
            disabled={pending}
            drawerSubtitle={sortSubtitle}
            drawerTitle="Sort Pieces"
            itemCount={total}
            onChange={(nextSort) => navigate({ ...query, sort: nextSort })}
            options={sortOptions}
            resetValue={resetSort}
            value={sort}
          />
        </div>
      </div>

      <CatalogFilterSheet
        key={sheet.session}
        open={sheet.open}
        close={closeFilter}
        apply={(filters) => {
          closeFilter();
          navigate({ ...clearCatalogFilters(query), ...filters });
        }}
        query={query}
        facets={facets}
        availability={availability}
      />
    </>
  );
}
