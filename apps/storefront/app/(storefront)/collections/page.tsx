import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { ArrowRightIcon, ChevronLeftIcon, ChevronRightIcon } from '@/components/ui/icons';
import { CatalogRetry } from '@/features/catalog/components/catalog-retry';
import {
  DirectoryHubCard,
  DirectoryHubGridSkeleton,
  directoryHubGridClass,
} from '@/features/catalog/components/directory-hub-card';
import {
  catalogPillLinkStyle,
  catalogPrimaryPillLinkStyle,
  ListingPageFrame,
} from '@/features/catalog/components/listing-layout';
import {
  catalogHref,
  hasCatalogFilters,
  parseCatalogSearchParams,
  type StorefrontSearchParams,
} from '@/features/catalog/search-params';
import { listPublicCollections, searchPublicCollection } from '@/lib/api/server/merchandising';
import { storefrontSeoPolicy } from '@/lib/seo/route-policy';

type CollectionsRoute = {
  readonly searchParams: Promise<StorefrontSearchParams>;
};

const COLLECTIONS_PAGE_SIZE = 12;

export async function generateMetadata({ searchParams }: CollectionsRoute): Promise<Metadata> {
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

async function CollectionsDirectory({ page }: { readonly page: number }) {
  const result = await listPublicCollections(page, COLLECTIONS_PAGE_SIZE).catch(() => null);

  if (!result) {
    return <CatalogRetry />;
  }

  const { items, pagination } = result;

  if (!items.length) {
    return (
      <div className="mx-auto max-w-lg space-y-4 rounded-2xl bg-surface-container-low/75 px-6 py-12 text-center sm:py-16">
        <h2 className="font-serif text-headline-lg font-semibold text-on-surface">
          No collections available yet
        </h2>
        <p className="text-body-md text-on-surface-variant">
          Our curated edits and seasonal capsules are currently being prepared. In the meantime,
          discover all available pieces in our catalog.
        </p>
        <div className="pt-1">
          <Link className={catalogPrimaryPillLinkStyle} href="/shop" prefetch={false}>
            Explore full catalog
          </Link>
        </div>
      </div>
    );
  }

  // Hydrate each collection card with its real hero product photo and count.
  const previews = await Promise.allSettled(
    items.map((collection) =>
      searchPublicCollection(collection.handle, { sort: 'RECOMMENDED', pageSize: 1 }),
    ),
  );

  return (
    <div className="space-y-10">
      <ul aria-label="Collections" className={directoryHubGridClass}>
        {items.map((collection, index) => {
          const settled = previews[index];
          const preview = settled?.status === 'fulfilled' ? settled.value : null;
          const leadItem = preview?.items[0];

          return (
            <li className="min-w-0" key={collection.id}>
              <DirectoryHubCard
                count={preview?.total}
                description={collection.description}
                eagerImage={index < 3}
                href={`/collections/${encodeURIComponent(collection.handle)}`}
                imageAlt={leadItem?.primaryMediaAlt}
                imageAssetId={leadItem?.primaryMediaAssetId}
                imageVersion={leadItem?.primaryMediaVersions?.card}
                title={collection.name}
              />
            </li>
          );
        })}
      </ul>

      {pagination.totalPages > 1 ? (
        <nav
          aria-label="Collection pages"
          className="flex flex-wrap items-center justify-center gap-3 border-t border-border-subtle pt-8"
        >
          {pagination.page > 1 && (
            <Link
              className={catalogPillLinkStyle}
              href={catalogHref('/collections', { page: pagination.page - 1 })}
              prefetch={false}
              rel="prev"
            >
              <ChevronLeftIcon aria-hidden="true" size={16} />
              <span>Previous</span>
            </Link>
          )}
          <span
            aria-current="page"
            className="min-w-20 text-center text-label-md font-medium tabular-nums text-on-surface-variant"
          >
            {pagination.page} / {pagination.totalPages}
          </span>
          {pagination.page < pagination.totalPages && (
            <Link
              className={catalogPillLinkStyle}
              href={catalogHref('/collections', { page: pagination.page + 1 })}
              prefetch={false}
              rel="next"
            >
              <span>Next</span>
              <ChevronRightIcon aria-hidden="true" size={16} />
            </Link>
          )}
        </nav>
      ) : (
        <div className="flex justify-center border-t border-border-subtle pt-8">
          <Link className={catalogPillLinkStyle} href="/shop" prefetch={false}>
            <span>Explore full catalog</span>
            <ArrowRightIcon aria-hidden="true" className="text-primary" size={14} />
          </Link>
        </div>
      )}
    </div>
  );
}

export default async function CollectionsPage({ searchParams }: CollectionsRoute) {
  const query = parseCatalogSearchParams(await searchParams);
  const page = query.page ?? 1;

  return (
    <ListingPageFrame
      description="Explore our curated edits, artisan capsules, and seasonal collections."
      eyebrow="Curated edits"
      title="Collections"
    >
      <Suspense fallback={<DirectoryHubGridSkeleton />}>
        <CollectionsDirectory page={page} />
      </Suspense>
    </ListingPageFrame>
  );
}
