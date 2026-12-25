import { createHash } from 'node:crypto';
import type { ReactNode } from 'react';
import Link from 'next/link';
import type { CollectionDiscoveryDto, StorefrontDiscoveryResultDto } from '@maevelle/contracts';
import { SearchTracker } from '@/components/analytics/search-tracker';
import { Money } from '@/components/commerce/price';
import { filterChipClass } from '@/components/ui/chip';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  ShoppingBagIcon,
} from '@/components/ui/icons';
import { LinkPending } from '@/components/ui/link-pending';
import { searchPublicCatalog } from '@/lib/api/server/catalog';
import { searchAutomaticSource, searchPublicCollection } from '@/lib/api/server/merchandising';
import {
  availabilityLabels,
  catalogHref,
  clearCatalogFilters,
  hasCatalogFilters,
  type CatalogQuery,
} from '../search-params';
import { CatalogClearFiltersButton } from './catalog-clear-filters-button';
import { CatalogRetry } from './catalog-retry';
import { CatalogToolbar } from './catalog-toolbar';
import { CatalogPendingRegion, CatalogTransitionProvider } from './catalog-transition';
import {
  catalogPillLinkStyle,
  catalogPrimaryPillLinkStyle,
  catalogQuietLinkStyle,
} from './listing-layout';
import { ProductGrid } from './product-grid';

type CatalogResultsProps = {
  readonly pathname: string;
  readonly query: CatalogQuery;
  readonly automaticSource?: 'new-arrivals' | 'sale';
  readonly emptyHeading?: string;
  readonly emptyMessage?: string;
  readonly countInHeader?: boolean;
  readonly shortcuts?: ReactNode;
};

export async function CatalogBrowser({
  categoryPath,
  collectionHandle,
  ...props
}: CatalogResultsProps & {
  readonly categoryPath?: string;
  readonly collectionHandle?: string;
}) {
  const { query, automaticSource } = props;
  const result = await (
    collectionHandle
      ? searchPublicCollection(collectionHandle, query)
      : automaticSource
        ? searchAutomaticSource(automaticSource, query)
        : searchPublicCatalog(query, categoryPath ? { categoryPath } : undefined)
  ).catch(() => null);
  if (!result) return <CatalogRetry />;

  return <CatalogResults {...props} result={result} />;
}

export function CatalogResults({
  pathname,
  query,
  automaticSource,
  emptyHeading,
  emptyMessage,
  countInHeader = false,
  shortcuts,
  result,
}: CatalogResultsProps & {
  readonly result: StorefrontDiscoveryResultDto | CollectionDiscoveryDto;
}) {
  const { pagination, applied } = result;
  const collection = 'collection' in result ? result.collection.collection : undefined;
  const category = result.category?.category;
  const search = pathname === '/search';
  const listing = collection
    ? { id: `collection:${collection.id}`, name: collection.name }
    : category
      ? { id: `category:${category.id}`, name: category.name }
      : automaticSource
        ? { id: automaticSource, name: automaticSource === 'sale' ? 'Sale' : 'New Arrivals' }
        : search
          ? { id: 'search', name: 'Search results' }
          : { id: 'shop', name: 'All Pieces' };
  const searchKey =
    search && applied.query ? createHash('sha256').update(applied.query).digest('base64url') : '';
  const filtered = hasCatalogFilters(query);
  const currentHref = catalogHref(pathname, query);
  const clearHref = catalogHref(pathname, clearCatalogFilters(query));
  const filterCount =
    Number(Boolean(query.availability)) +
    Number(Boolean(query.minimumPrice || query.maximumPrice)) +
    (query.facet?.length ?? 0);
  const chipLabels = new Map<string, string>(
    result.facets.flatMap((facet) =>
      facet.options.map(
        (option) => [`${facet.key}=${option.value}`, `${facet.label}: ${option.label}`] as const,
      ),
    ),
  );
  const pageHref = (page: number) => `${catalogHref(pathname, query, { page })}#catalog-results`;
  const appliedChips = [
    ...(query.minimumPrice
      ? [
          {
            label: (
              <>
                Min <Money amount={query.minimumPrice} precision="exact" />
              </>
            ),
            name: 'Minimum price',
            href: catalogHref(pathname, query, { minimumPrice: undefined, page: undefined }),
          },
        ]
      : []),
    ...(query.maximumPrice
      ? [
          {
            label: (
              <>
                Max <Money amount={query.maximumPrice} precision="exact" />
              </>
            ),
            name: 'Maximum price',
            href: catalogHref(pathname, query, { maximumPrice: undefined, page: undefined }),
          },
        ]
      : []),
    ...(query.availability
      ? [
          {
            label: availabilityLabels[query.availability],
            name: 'Availability',
            href: catalogHref(pathname, query, { availability: undefined, page: undefined }),
          },
        ]
      : []),
    ...(query.facet ?? []).map((value) => {
      const name = chipLabels.get(value) ?? value.slice(value.indexOf('=') + 1);
      return {
        label: name,
        name,
        href: catalogHref(pathname, query, {
          facet: query.facet?.filter((selection) => selection !== value),
          page: undefined,
        }),
      };
    }),
  ];

  const rangeStart = result.total > 0 ? (result.page - 1) * result.pageSize + 1 : 0;
  const rangeEnd = Math.min(result.total, rangeStart + result.items.length - 1);
  const progressPercent =
    result.total > 0 ? Math.min(100, Math.round((rangeEnd / result.total) * 100)) : 0;
  const hideEmptyToolbar =
    search && !filtered && result.items.length === 0 && !pagination.outOfRange;

  return (
    <CatalogTransitionProvider>
      <section
        id="catalog-results"
        className="scroll-mt-24 space-y-2.5 sm:space-y-3.5 md:space-y-4"
        aria-label="Product results"
      >
        <h2 className="sr-only">Products</h2>
        {searchKey && <SearchTracker searchKey={searchKey} resultCount={result.total} />}
        {hideEmptyToolbar ? (
          shortcuts
        ) : (
          <CatalogToolbar
            pathname={pathname}
            query={query}
            sort={applied.sort}
            total={result.total}
            facets={result.facets}
            availability={result.filters.availabilityCounts}
            shortcuts={shortcuts}
            showCount={!countInHeader}
            sortSubtitle={listing.name}
          />
        )}

        {filtered && (
          <nav
            aria-label="Applied filters"
            className="-mx-gutter flex items-center gap-2 overflow-x-auto px-gutter py-0.5 no-scrollbar md:mx-0 md:flex-wrap md:px-0"
          >
            {appliedChips.map(({ label, name, href }) => (
              <Link
                key={href}
                href={href}
                aria-label={`Remove filter: ${name}`}
                scroll={false}
                prefetch={false}
                className={filterChipClass()}
              >
                <span className="whitespace-nowrap">{label}</span>
                <CloseIcon aria-hidden="true" size={12} className="shrink-0" />
              </Link>
            ))}
            <CatalogClearFiltersButton
              className={`${catalogQuietLinkStyle} cursor-pointer`}
              clearHref={clearHref}
              filterCount={filterCount}
              label="Clear all"
              previousHref={currentHref}
            />
          </nav>
        )}

        <CatalogPendingRegion className="space-y-8">
          {result.items.length ? (
            <ProductGrid
              items={result.items}
              tracking={{
                gridId: 'catalog-product-grid',
                listId: listing.id,
                listName: listing.name,
                viewKey: JSON.stringify([
                  result.page,
                  result.pageSize,
                  applied,
                  collection?.publication.version,
                ]),
                indexOffset: (result.page - 1) * result.pageSize,
              }}
            />
          ) : (
            <div className="mx-auto flex max-w-lg flex-col items-center space-y-4 rounded-2xl bg-surface-container-low/75 px-6 py-12 text-center sm:py-16">
              <span
                aria-hidden="true"
                className="flex size-12 items-center justify-center rounded-full bg-surface-container-lowest text-primary shadow-raised"
              >
                <ShoppingBagIcon size={20} />
              </span>
              <div className="space-y-1.5">
                <h3 className="font-serif text-headline-lg font-semibold text-on-surface wrap-anywhere">
                  {pagination.outOfRange
                    ? 'This page is empty'
                    : filtered && applied.query
                      ? `No “${applied.query}” pieces match these filters`
                      : filtered
                        ? 'No matching pieces'
                        : applied.query
                          ? `No pieces matched “${applied.query}”`
                          : (emptyHeading ?? 'No products available yet')}
                </h3>
                <p className="text-body-md text-on-surface-variant">
                  {pagination.outOfRange
                    ? 'Start again from the first page of this edit.'
                    : filtered
                      ? 'Try removing a filter to uncover more pieces.'
                      : applied.query
                        ? 'Check your spelling, try a shorter keyword, or search by SKU.'
                        : (emptyMessage ?? 'Browse another category or check back soon.')}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                {pagination.outOfRange ? (
                  <Link className={catalogPrimaryPillLinkStyle} href={pageHref(1)} prefetch={false}>
                    Go to first page
                  </Link>
                ) : filtered ? (
                  <>
                    <CatalogClearFiltersButton
                      className={`${catalogPrimaryPillLinkStyle} cursor-pointer`}
                      clearHref={clearHref}
                      filterCount={filterCount}
                      label="Clear filters"
                      previousHref={currentHref}
                    />
                    {applied.query && (
                      <Link
                        className={catalogQuietLinkStyle}
                        href="/search"
                        prefetch={false}
                      >
                        Clear search
                      </Link>
                    )}
                  </>
                ) : (
                  <>
                    {applied.query && (
                      <Link
                        className={catalogPrimaryPillLinkStyle}
                        href="/search"
                        prefetch={false}
                      >
                        Clear search
                      </Link>
                    )}
                    <Link
                      className={
                        applied.query ? catalogPillLinkStyle : catalogPrimaryPillLinkStyle
                      }
                      href={pathname === '/shop' ? '/categories' : '/shop'}
                      prefetch={false}
                    >
                      {pathname === '/shop' ? 'Browse categories' : 'All Pieces'}
                    </Link>
                  </>
                )}
              </div>
            </div>
          )}

          {!pagination.outOfRange && pagination.totalPages > 1 && (
            <nav
              className="flex flex-col items-center gap-4 border-t border-border-subtle pt-8"
              aria-label="Product pages"
            >
              <div className="flex flex-col items-center gap-2">
                <p className="text-caption tabular-nums text-on-surface-variant">
                  Showing {rangeStart.toLocaleString('en-BD')}–{rangeEnd.toLocaleString('en-BD')} of{' '}
                  {result.total.toLocaleString('en-BD')} pieces
                </p>
                <div
                  aria-hidden="true"
                  className="h-0.5 w-40 overflow-hidden rounded-full bg-surface-container-highest"
                >
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-300 ease-maevelle"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-center gap-3">
                {pagination.previousPage ? (
                  <Link
                    className={catalogPillLinkStyle}
                    rel="prev"
                    href={pageHref(pagination.previousPage)}
                    prefetch={false}
                  >
                    <ChevronLeftIcon aria-hidden="true" size={16} />
                    <span>Previous</span>
                    <LinkPending label="Opening previous page…" />
                  </Link>
                ) : (
                  <span
                    aria-disabled="true"
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-surface-container-low/50 px-4 text-label-md font-semibold text-on-surface-variant/50 pointer-coarse:min-h-11"
                  >
                    <ChevronLeftIcon aria-hidden="true" size={16} />
                    <span>Previous</span>
                  </span>
                )}

                <span
                  aria-current="page"
                  className="min-w-20 text-center text-label-md font-medium tabular-nums text-on-surface-variant"
                >
                  {result.page} / {pagination.totalPages}
                </span>

                {pagination.nextPage ? (
                  <Link
                    className={catalogPillLinkStyle}
                    rel="next"
                    href={pageHref(pagination.nextPage)}
                    prefetch={false}
                  >
                    <span>Next</span>
                    <LinkPending label="Opening next page…" />
                    <ChevronRightIcon aria-hidden="true" size={16} />
                  </Link>
                ) : (
                  <span
                    aria-disabled="true"
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-surface-container-low/50 px-4 text-label-md font-semibold text-on-surface-variant/50 pointer-coarse:min-h-11"
                  >
                    <span>Next</span>
                    <ChevronRightIcon aria-hidden="true" size={16} />
                  </span>
                )}
              </div>
            </nav>
          )}
        </CatalogPendingRegion>
      </section>
    </CatalogTransitionProvider>
  );
}

export async function FeaturedCatalog() {
  const result = await searchPublicCatalog({ sort: 'NEWEST', pageSize: 8 }).catch(() => null);
  if (!result) return <CatalogRetry />;
  return result.items.length ? (
    <ProductGrid items={result.items} />
  ) : (
    <p className="text-body-md text-on-surface-variant">No new arrivals to show.</p>
  );
}
