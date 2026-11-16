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

type SaleRoute = {
  readonly searchParams: Promise<StorefrontSearchParams>;
};

export async function generateMetadata({ searchParams }: SaleRoute): Promise<Metadata> {
  const query = parseCatalogSearchParams(await searchParams);
  return listingMetadata(
    'SALE',
    '/sale',
    'Sale',
    'Shop special offers, seasonal promotions, and discounted styles at Maevelle.',
    query,
  );
}

export default async function SalePage({ searchParams }: SaleRoute) {
  const query = parseCatalogSearchParams(await searchParams);

  return (
    <ListingPageFrame title="Sale" breadcrumbs={[]}>
      <p className="max-w-2xl text-body-md text-on-surface-variant">
        Explore discounted pieces with verified comparison pricing and genuine promotional offers.
      </p>

      <Suspense fallback={<ListingLoading />}>
        <CatalogBrowser
          pathname="/sale"
          automaticSource="sale"
          query={query}
          emptyHeading="No sale products right now"
          emptyMessage="Check back later for seasonal promotions, special offers, and curated markdowns."
        />
      </Suspense>
    </ListingPageFrame>
  );
}
