import { notFound, permanentRedirect } from 'next/navigation';
import { Suspense } from 'react';

import { merchandisingLimits } from '@maevelle/contracts';
import { CatalogBrowser } from '@/features/catalog/components/catalog-browser';
import { CatalogRetry } from '@/features/catalog/components/catalog-retry';
import {
  ListingLoading,
  ListingPageFrame,
} from '@/features/catalog/components/listing-layout';
import { listingMetadata } from '@/features/catalog/listing-metadata';
import {
  catalogHref,
  parseCatalogSearchParams,
  type StorefrontSearchParams,
} from '@/features/catalog/search-params';
import { resolvePublicCollection } from '@/lib/api/server/merchandising';

type CollectionRoute = {
  readonly params: Promise<{ handle: string }>;
  readonly searchParams: Promise<StorefrontSearchParams>;
};

const collectionsIndexCrumb = { label: 'Collections', href: '/collections' };

function getCollection(handle: string) {
  if (
    !handle ||
    handle.length > merchandisingLimits.handle ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(handle)
  ) {
    return null;
  }
  return resolvePublicCollection(handle);
}

export async function generateMetadata({ params, searchParams }: CollectionRoute) {
  const [{ handle }, rawQuery] = await Promise.all([params, searchParams]);
  try {
    const result = await getCollection(handle);
    if (!result) {
      return { title: 'Collection unavailable', robots: { index: false, follow: true } };
    }
    const { collection } = result;
    return listingMetadata(
      'COLLECTION',
      `/collections/${collection.handle}`,
      collection.name,
      collection.description ?? `Browse the ${collection.name} collection at Maevelle.`,
      parseCatalogSearchParams(rawQuery),
    );
  } catch {
    return { title: 'Collections', robots: { index: false, follow: true } };
  }
}

export default async function CollectionDetailPage({ params, searchParams }: CollectionRoute) {
  const [{ handle }, rawQuery] = await Promise.all([params, searchParams]);

  // Resolve collection before any route Suspense fallback commits the HTTP status code.
  const result = await Promise.resolve(getCollection(handle)).catch(() => undefined);

  if (result === undefined) {
    return (
      <ListingPageFrame title="Collections" breadcrumbs={[]}>
        <CatalogRetry />
      </ListingPageFrame>
    );
  }

  if (!result) {
    notFound();
  }

  const query = parseCatalogSearchParams(rawQuery);
  const canonicalHandle = result.collection.handle;
  const canonicalPathname = `/collections/${canonicalHandle}`;

  if (result.redirectedFrom || canonicalHandle !== handle) {
    permanentRedirect(catalogHref(canonicalPathname, query));
  }

  return (
    <ListingPageFrame
      title={result.collection.name}
      breadcrumbs={[collectionsIndexCrumb]}
    >
      {result.collection.description && (
        <p className="max-w-2xl text-body-md text-on-surface-variant">
          {result.collection.description}
        </p>
      )}

      <Suspense fallback={<ListingLoading />}>
        <CatalogBrowser
          pathname={canonicalPathname}
          collectionHandle={canonicalHandle}
          query={query}
          emptyHeading="No products in this collection yet"
          emptyMessage="Explore other collections or browse our full catalog."
        />
      </Suspense>
    </ListingPageFrame>
  );
}
