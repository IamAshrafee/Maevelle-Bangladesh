import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Container } from '@/components/layout/container';
import { categoryPillClass } from '@/components/ui/chip';
import { ArrowRightIcon } from '@/components/ui/icons';
import { CatalogResults } from '@/features/catalog/components/catalog-browser';
import { CatalogRetry } from '@/features/catalog/components/catalog-retry';
import { CatalogSearchForm } from '@/features/catalog/components/catalog-search-form';
import { CatalogSearchRecent } from '@/features/catalog/components/catalog-search-recent';
import {
  CategoryShortcuts,
  catalogQuietLinkStyle,
  formatPieceCount,
} from '@/features/catalog/components/listing-layout';
import { ProductGrid } from '@/features/catalog/components/product-grid';
import {
  firstParameter,
  hasCatalogFilters,
  parseCatalogPage,
  parseCatalogSearchParams,
  type StorefrontSearchParams,
} from '@/features/catalog/search-params';
import {
  loadPublicCategories,
  loadPublicStorefrontContext,
  searchPublicCatalog,
} from '@/lib/api/server/catalog';

type SearchRoute = {
  readonly searchParams: Promise<StorefrontSearchParams>;
};

function broaderSearchTerms(rawQuery: string): readonly string[] {
  const words = rawQuery
    .split(/\s+/u)
    .map((word) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').trim())
    .filter((word) => [...word].length >= 2);
  if (words.length <= 1) return [];

  const normalizedFull = rawQuery.trim().toLowerCase();
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const word of words) {
    const key = word.toLowerCase();
    if (key === normalizedFull || seen.has(key)) continue;
    seen.add(key);
    terms.push(word);
    if (terms.length >= 5) break;
  }
  return terms;
}

export async function generateMetadata({ searchParams }: SearchRoute): Promise<Metadata> {
  const query = parseCatalogSearchParams(await searchParams);
  const title = query.query ? `Search: ${query.query}` : 'Search';
  return {
    title,
    description: 'Search Maevelle products by title, SKU, or category.',
    robots: { index: false, follow: true },
    alternates: { canonical: '/search' },
  };
}

export default async function SearchPage({ searchParams }: SearchRoute) {
  const parameters = await searchParams;
  const requestedPage = firstParameter(parameters.page);
  if (requestedPage && !parseCatalogPage(requestedPage)) notFound();

  const query = parseCatalogSearchParams(parameters);
  const activeQuery = query.query;

  const [context, categories] = await Promise.all([
    loadPublicStorefrontContext().catch(() => null),
    loadPublicCategories().catch(() => []),
  ]);
  const topCategories = categories.filter((category) => category.parentId === null).slice(0, 8);

  // State 1: Idle Search Hub (no query) — calm discovery surface, not a duplicate of /shop.
  if (!activeQuery) {
    const newest = await searchPublicCatalog({ sort: 'NEWEST', pageSize: 8 }).catch(() => null);

    return (
      <main>
        <Container className="space-y-10 pt-8 pb-16 sm:pt-12 md:space-y-12 md:pb-20">
          <section className="space-y-6 text-center" aria-label="Catalog search">
            <div className="mx-auto max-w-xl space-y-2">
              <p className="text-label-sm font-semibold tracking-[0.14em] text-primary/85 uppercase">
                Search
              </p>
              <h1 className="font-serif text-[2rem] leading-[1.12] font-semibold tracking-[-0.02em] text-on-surface sm:text-[2.5rem] md:text-[2.75rem]">
                What are you looking for?
              </h1>
              <p className="text-body-md text-on-surface-variant">
                Find pieces by product name, material, or SKU.
              </p>
            </div>

            <CatalogSearchForm organizationId={context?.organizationId} variant="hero" />

            <CatalogSearchRecent centered className="pt-1" />

            {topCategories.length > 0 && (
              <div className="mx-auto w-full max-w-3xl space-y-2.5 pt-2">
                <p className="text-label-sm font-semibold tracking-[0.12em] text-on-surface-variant uppercase">
                  Explore categories
                </p>
                <CategoryShortcuts
                  ariaLabel="Explore categories"
                  categories={topCategories}
                  centered
                  showDirectory
                />
              </div>
            )}
          </section>

          {newest && newest.items.length > 0 && (
            <section
              aria-labelledby="search-newest-heading"
              className="space-y-5 border-t border-border-subtle pt-10"
            >
              <div className="flex items-end justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-label-sm font-semibold tracking-[0.14em] text-primary/85 uppercase">
                    Just in
                  </p>
                  <h2
                    className="font-serif text-headline-lg font-semibold text-on-surface"
                    id="search-newest-heading"
                  >
                    New Arrivals
                  </h2>
                </div>
                <Link className={catalogQuietLinkStyle} href="/new-arrivals" prefetch={false}>
                  <span>View all</span>
                  <ArrowRightIcon aria-hidden="true" size={14} />
                </Link>
              </div>
              <ProductGrid
                items={newest.items}
                tracking={{
                  gridId: 'search-idle-newest-grid',
                  listId: 'search:new-arrivals',
                  listName: 'Search Hub New Arrivals',
                  viewKey: 'search-idle-newest',
                }}
              />
            </section>
          )}
        </Container>
      </main>
    );
  }

  // States 2 & 3: Active Search Results or Zero-Result Recovery
  const result = await searchPublicCatalog(query).catch(() => null);
  if (result?.pagination.outOfRange) notFound();

  const filtered = hasCatalogFilters(query);
  const isZeroResults = result !== null && result.items.length === 0;
  const fallbackTerms = isZeroResults && !filtered ? broaderSearchTerms(activeQuery) : [];
  const recoveryShelf =
    isZeroResults && !filtered
      ? await searchPublicCatalog({ sort: 'NEWEST', pageSize: 4 }).catch(() => null)
      : null;

  return (
    <main>
      <Container className="space-y-4 pt-4 pb-14 sm:space-y-5 md:pt-7 md:space-y-6">
        {/* Tight 1-row desktop / compact mobile Search Results header */}
        <header className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between md:gap-6">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-label-sm text-on-surface-variant">
              <span className="font-semibold tracking-[0.14em] text-primary/85 uppercase">
                Search results
              </span>
              {result !== null && (
                <>
                  <span aria-hidden="true" className="text-border-strong">
                    ·
                  </span>
                  <span className="font-medium tabular-nums">
                    {formatPieceCount(result.total)}
                  </span>
                </>
              )}
            </div>
            <h1 className="line-clamp-2 font-serif text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.02em] text-on-surface wrap-anywhere sm:text-[2.125rem] md:text-[2.375rem]">
              &ldquo;{activeQuery}&rdquo;
            </h1>
          </div>

          <CatalogSearchForm
            className="shrink-0"
            initialQuery={activeQuery}
            key={activeQuery}
            organizationId={context?.organizationId}
          />
        </header>

        {result ? (
          <CatalogResults countInHeader pathname="/search" query={query} result={result} />
        ) : (
          <CatalogRetry />
        )}

        {isZeroResults && (
          <div className="space-y-8 pt-2">
            {fallbackTerms.length > 0 && (
              <section aria-label="Try a broader search" className="space-y-2.5">
                <h2 className="text-label-sm font-semibold tracking-[0.12em] text-on-surface-variant uppercase">
                  Try searching for
                </h2>
                <div className="flex flex-wrap gap-2">
                  {fallbackTerms.map((term) => (
                    <Link
                      className={categoryPillClass()}
                      href={`/search?q=${encodeURIComponent(term)}`}
                      key={term}
                      prefetch={false}
                    >
                      {term}
                    </Link>
                  ))}
                </div>
              </section>
            )}

            <CatalogSearchRecent />

            {topCategories.length > 0 && (
              <section aria-label="Explore categories" className="space-y-2.5">
                <h2 className="text-label-sm font-semibold tracking-[0.12em] text-on-surface-variant uppercase">
                  Explore categories
                </h2>
                <CategoryShortcuts
                  ariaLabel="Explore categories"
                  categories={topCategories}
                  showDirectory
                />
              </section>
            )}

            {recoveryShelf && recoveryShelf.items.length > 0 && (
              <section
                aria-labelledby="search-recovery-heading"
                className="space-y-5 border-t border-border-subtle pt-8"
              >
                <div className="flex items-end justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-label-sm font-semibold tracking-[0.14em] text-primary/85 uppercase">
                      Just in
                    </p>
                    <h2
                      className="font-serif text-headline-lg font-semibold text-on-surface"
                      id="search-recovery-heading"
                    >
                      You might also like
                    </h2>
                  </div>
                  <Link className={catalogQuietLinkStyle} href="/shop" prefetch={false}>
                    <span>All pieces</span>
                    <ArrowRightIcon aria-hidden="true" size={14} />
                  </Link>
                </div>
                <ProductGrid
                  items={recoveryShelf.items}
                  tracking={{
                    gridId: 'search-recovery-grid',
                    listId: 'search:zero-result-recovery',
                    listName: 'Search Recovery New Arrivals',
                    viewKey: `search-recovery:${activeQuery}`,
                  }}
                />
              </section>
            )}
          </div>
        )}
      </Container>
    </main>
  );
}
