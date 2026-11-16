import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';

import { ArrowRightIcon } from '@/components/ui/icons';
import { Skeleton } from '@/components/ui/skeleton';
import { CatalogRetry } from '@/features/catalog/components/catalog-retry';
import {
  catalogLinkStyle,
  ListingPageFrame,
} from '@/features/catalog/components/listing-layout';
import {
  catalogHref,
  hasCatalogFilters,
  parseCatalogSearchParams,
  type StorefrontSearchParams,
} from '@/features/catalog/search-params';
import { listPublicCollections } from '@/lib/api/server/merchandising';
import { storefrontSeoPolicy } from '@/lib/seo/route-policy';

type CollectionsRoute = {
  readonly searchParams: Promise<StorefrontSearchParams>;
};

export async function generateMetadata({
  searchParams,
}: CollectionsRoute): Promise<Metadata> {
  const query = parseCatalogSearchParams(await searchParams);
  const policy = storefrontSeoPolicy.COLLECTION_INDEX;
  const filtered = hasCatalogFilters(query) || Boolean(query.query);

  return {
    title: 'Collections',
    description:
      'Explore curated fashion collections, artisan edits, and seasonal capsules by Maevelle.',
    alternates: {
      canonical: catalogHref('/collections', { page: query.page }),
    },
    robots: {
      index: policy.index && !filtered,
      follow: policy.follow,
    },
  };
}

function CollectionsDirectorySkeleton() {
  return (
    <div
      className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 sm:gap-6"
      aria-hidden="true"
    >
      {Array.from({ length: 6 }, (_, index) => (
        <div
          key={index}
          className="flex h-48 flex-col justify-between rounded-2xl border border-border bg-surface-container-lowest p-6"
        >
          <div className="space-y-3">
            <Skeleton variant="text" className="h-6 w-3/5 animate-none" />
            <Skeleton variant="text" className="h-4 w-4/5 animate-none" />
            <Skeleton variant="text" className="h-4 w-2/3 animate-none" />
          </div>
          <Skeleton variant="button" className="h-4 w-28 animate-none rounded-md" />
        </div>
      ))}
    </div>
  );
}

async function CollectionsDirectory({ page }: { readonly page: number }) {
  const result = await listPublicCollections(page, 24).catch(() => null);

  if (!result) {
    return <CatalogRetry />;
  }

  const { items, pagination } = result;

  if (!items.length) {
    return (
      <div className="space-y-4 rounded-2xl border border-border bg-surface-container-lowest p-8 text-center">
        <h2 className="text-headline-sm font-serif font-semibold text-on-surface">
          No collections available yet
        </h2>
        <p className="mx-auto max-w-md text-body-md text-on-surface-variant">
          Our curated edits and seasonal capsules are currently being prepared. In
          the meantime, discover all available pieces in our catalog.
        </p>
        <div className="pt-2">
          <Link className={catalogLinkStyle} href="/shop" prefetch={false}>
            Shop All Products
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <ul
        className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 sm:gap-6"
        aria-label="Collections"
      >
        {items.map((collection) => (
          <li key={collection.id} className="min-w-0">
            <article className="group relative flex h-full min-h-[12rem] flex-col justify-between rounded-2xl border border-border bg-surface-container-lowest p-6 transition-colors hover:border-primary/50 focus-within:ring-2 focus-within:ring-primary/20">
              <div className="space-y-2">
                <h2 className="text-headline-sm font-serif font-semibold text-on-surface transition-colors group-hover:text-primary">
                  <Link
                    href={`/collections/${encodeURIComponent(collection.handle)}`}
                    className="focus:outline-none after:absolute after:inset-0"
                    prefetch={false}
                  >
                    {collection.name}
                  </Link>
                </h2>
                {collection.description && (
                  <p className="text-body-md text-on-surface-variant line-clamp-3">
                    {collection.description}
                  </p>
                )}
              </div>
              <div className="mt-6 flex items-center justify-between border-t border-border/40 pt-4">
                <span className="inline-flex items-center text-label-md font-semibold text-primary">
                  Explore collection
                  <ArrowRightIcon
                    aria-hidden="true"
                    className="ml-1.5 size-4 transition-transform group-hover:translate-x-1"
                  />
                </span>
              </div>
            </article>
          </li>
        ))}
      </ul>

      {pagination.totalPages > 1 && (
        <nav
          className="flex flex-wrap items-center justify-center gap-3 border-t border-border pt-6"
          aria-label="Collection pages"
        >
          {pagination.page > 1 && (
            <Link
              className={catalogLinkStyle}
              rel="prev"
              href={catalogHref('/collections', { page: pagination.page - 1 })}
              prefetch={false}
            >
              Previous
            </Link>
          )}
          <span aria-current="page" className="text-label-md tabular-nums text-on-surface">
            Page {pagination.page} of {pagination.totalPages}
          </span>
          {pagination.page < pagination.totalPages && (
            <Link
              className={catalogLinkStyle}
              rel="next"
              href={catalogHref('/collections', { page: pagination.page + 1 })}
              prefetch={false}
            >
              Next
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}

export default async function CollectionsPage({ searchParams }: CollectionsRoute) {
  const query = parseCatalogSearchParams(await searchParams);
  const page = query.page ?? 1;

  return (
    <ListingPageFrame title="Collections" breadcrumbs={[]}>
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
        <p className="max-w-xl text-body-md text-on-surface-variant">
          Explore our curated edits, artisan capsules, and seasonal collections.
        </p>
        <Link className={catalogLinkStyle} href="/shop" prefetch={false}>
          <span>Shop All Products</span>
          <ArrowRightIcon aria-hidden="true" className="ml-1.5 size-4 text-primary" />
        </Link>
      </div>

      <Suspense fallback={<CollectionsDirectorySkeleton />}>
        <CollectionsDirectory page={page} />
      </Suspense>
    </ListingPageFrame>
  );
}
