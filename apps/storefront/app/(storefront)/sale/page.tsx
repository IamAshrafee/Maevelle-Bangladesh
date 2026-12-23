import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CatalogResults } from '@/features/catalog/components/catalog-browser';
import { CatalogRetry } from '@/features/catalog/components/catalog-retry';
import { ListingPageFrame } from '@/features/catalog/components/listing-layout';
import { listingMetadata } from '@/features/catalog/listing-metadata';
import {
  firstParameter,
  parseCatalogPage,
  parseCatalogSearchParams,
  type StorefrontSearchParams,
} from '@/features/catalog/search-params';
import { searchAutomaticSource } from '@/lib/api/server/merchandising';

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
  const parameters = await searchParams;
  const requestedPage = firstParameter(parameters.page);
  if (requestedPage && !parseCatalogPage(requestedPage)) notFound();
  const query = parseCatalogSearchParams(parameters);

  const result = await searchAutomaticSource('sale', query).catch(() => null);
  if (result?.pagination.outOfRange) notFound();

  return (
    <ListingPageFrame
      count={result?.total}
      description="Explore discounted pieces with verified comparison pricing and genuine offers."
      eyebrow="Special offers"
      title="Sale"
    >
      {result ? (
        <CatalogResults
          automaticSource="sale"
          countInHeader
          emptyHeading="No sale products right now"
          emptyMessage="Check back later for seasonal promotions, special offers, and curated markdowns."
          pathname="/sale"
          query={query}
          result={result}
        />
      ) : (
        <CatalogRetry />
      )}
    </ListingPageFrame>
  );
}
