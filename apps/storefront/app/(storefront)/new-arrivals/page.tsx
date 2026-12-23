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

type NewArrivalsRoute = {
  readonly searchParams: Promise<StorefrontSearchParams>;
};

export async function generateMetadata({ searchParams }: NewArrivalsRoute): Promise<Metadata> {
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
  const parameters = await searchParams;
  const requestedPage = firstParameter(parameters.page);
  if (requestedPage && !parseCatalogPage(requestedPage)) notFound();
  const query = parseCatalogSearchParams(parameters);

  const result = await searchAutomaticSource('new-arrivals', query).catch(() => null);
  if (result?.pagination.outOfRange) notFound();

  return (
    <ListingPageFrame
      count={result?.total}
      description="Browse pieces ordered by their verified first publication."
      eyebrow="Just in"
      title="New Arrivals"
    >
      {result ? (
        <CatalogResults
          automaticSource="new-arrivals"
          countInHeader
          emptyHeading="No new arrivals available yet"
          emptyMessage="Explore our complete catalog or check back soon for our newest drops."
          pathname="/new-arrivals"
          query={query}
          result={result}
        />
      ) : (
        <CatalogRetry />
      )}
    </ListingPageFrame>
  );
}
