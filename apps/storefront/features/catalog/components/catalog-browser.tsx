import { createHash } from 'node:crypto';
import Link from 'next/link';
import type { CollectionDiscoveryDto, StorefrontDiscoveryResultDto } from '@maevelle/contracts';
import { SearchTracker } from '@/components/analytics/search-tracker';
import { Money } from '@/components/commerce/price';
import { CloseIcon } from '@/components/ui/icons';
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
import { CatalogRetry } from './catalog-retry';
import { CatalogToolbar } from './catalog-toolbar';
import { catalogLinkStyle } from './listing-layout';
import { ProductGrid } from './product-grid';

type CatalogResultsProps = {
  readonly pathname: string;
  readonly query: CatalogQuery;
  readonly automaticSource?: 'new-arrivals' | 'sale';
  readonly emptyHeading?: string;
  readonly emptyMessage?: string;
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
          : { id: 'shop', name: 'Shop All' };
  const searchKey =
    search && applied.query ? createHash('sha256').update(applied.query).digest('base64url') : '';
  const filtered = hasCatalogFilters(query);
  const clearHref = catalogHref(pathname, clearCatalogFilters(query));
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
                Minimum <Money amount={query.minimumPrice} precision="exact" />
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
                Maximum <Money amount={query.maximumPrice} precision="exact" />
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

  return (
    <section id="catalog-results" className="scroll-mt-24 space-y-5" aria-label="Product results">
      <h2 className="sr-only">Products</h2>
      {searchKey && <SearchTracker searchKey={searchKey} resultCount={result.total} />}
      <CatalogToolbar
        pathname={pathname}
        query={query}
        sort={applied.sort}
        total={result.total}
        facets={result.facets}
        availability={result.filters.availabilityCounts}
      />
      {filtered && (
        <nav className="flex flex-wrap items-center gap-2" aria-label="Applied filters">
          {appliedChips.map(({ label, name, href }) => (
            <Link
              key={href}
              href={href}
              aria-label={`Remove filter: ${name}`}
              scroll={false}
              prefetch={false}
              className="inline-flex min-h-12 max-w-full items-center gap-2 rounded-full bg-secondary-fixed px-3 text-label-md font-semibold text-on-secondary-fixed wrap-anywhere hover:bg-secondary-fixed-dim focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              <span className="min-w-0">{label}</span>
              <CloseIcon aria-hidden="true" size={14} className="shrink-0" />
            </Link>
          ))}
          <Link href={clearHref} className={catalogLinkStyle} prefetch={false} scroll={false}>
            Clear filters
          </Link>
        </nav>
      )}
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
        <div className="space-y-3 rounded-xl border border-border bg-surface-container-lowest p-5">
          <h3 className="text-headline-sm font-semibold">
            {pagination.outOfRange
              ? 'This page is empty'
              : filtered || applied.query
                ? 'No matching products'
                : (emptyHeading ?? 'No products available yet')}
          </h3>
          <p className="text-body-md text-on-surface-variant">
            {pagination.outOfRange
              ? 'Start again at the first page.'
              : filtered
                ? 'Try clearing a filter to see more products.'
                : applied.query
                  ? 'Try another product name or SKU.'
                  : (emptyMessage ?? 'Browse another category or come back later.')}
          </p>
          {pagination.outOfRange ? (
            <Link className={catalogLinkStyle} href={pageHref(1)} prefetch={false}>
              Go to first page
            </Link>
          ) : filtered ? (
            <Link className={catalogLinkStyle} href={clearHref} prefetch={false} scroll={false}>
              Clear filters
            </Link>
          ) : (
            <Link
              className={catalogLinkStyle}
              href={pathname === '/shop' ? '/categories' : '/shop'}
              prefetch={false}
            >
              {pathname === '/shop' ? 'Browse categories' : 'Shop All'}
            </Link>
          )}
        </div>
      )}
      {!pagination.outOfRange && pagination.totalPages > 1 && (
        <nav
          className="flex flex-wrap items-center justify-center gap-3 border-t border-border pt-5"
          aria-label="Product pages"
        >
          {pagination.previousPage && (
            <Link
              className={catalogLinkStyle}
              rel="prev"
              href={pageHref(pagination.previousPage)}
              prefetch={false}
            >
              Previous
              <LinkPending className="ml-2" label="Opening previous page…" />
            </Link>
          )}
          <span aria-current="page" className="text-label-md tabular-nums">
            Page {result.page} of {pagination.totalPages}
          </span>
          {pagination.nextPage && (
            <Link
              className={catalogLinkStyle}
              rel="next"
              href={pageHref(pagination.nextPage)}
              prefetch={false}
            >
              Next
              <LinkPending className="ml-2" label="Opening next page…" />
            </Link>
          )}
        </nav>
      )}
    </section>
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
