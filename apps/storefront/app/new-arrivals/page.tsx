import type { Metadata } from 'next';
import { Suspense } from 'react';

import { CatalogBrowser } from '@/features/catalog/components/catalog-browser';
import {
  ListingLoading,
  ListingPageFrame,
} from '@/features/catalog/components/listing-layout';
import { listingMetadata } from '@/features/catalog/listing-metadata';
import {
  parseCatalogSearchParams,
  type StorefrontSearchParams,
} from '@/features/catalog/search-params';

type NewArrivalsRoute = {
  readonly searchParams: Promise<StorefrontSearchParams>;
};

export async function generateMetadata({
  searchParams,
}: NewArrivalsRoute): Promise<Metadata> {
  const query = parseCatalogSearchParams(await searchParams);
  return listingMetadata(
    'NEW_ARRIVALS',
    '/new-arrivals',
    'New Arrivals',
    'Explore the newest verified releases and seasonal additions at Maevelle.',
    query,
  );
}

export default async function NewArrivalsPage({ searchParams }: NewArrivalsRoute) {
  const query = parseCatalogSearchParams(await searchParams);

  return (
    <ListingPageFrame title="New Arrivals" breadcrumbs={[]}>
      <p className="max-w-2xl text-body-md text-on-surface-variant">
        Browse products ordered by their verified first publication.
      </p>

      <Suspense fallback={<ListingLoading />}>
        <CatalogBrowser
          pathname="/new-arrivals"
          automaticSource="new-arrivals"
          query={query}
          emptyHeading="No new arrivals available yet"
          emptyMessage="Explore our complete catalog or check back soon for our newest drops."
        />
      </Suspense>
    </ListingPageFrame>
  );
}
