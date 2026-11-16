import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CatalogBrowser } from '@/features/catalog/components/catalog-browser';
import { ListingLoading, ListingPageFrame } from '@/features/catalog/components/listing-layout';
import {
  parseCatalogSearchParams,
  type StorefrontSearchParams,
} from '@/features/catalog/search-params';

export const metadata: Metadata = {
  title: 'Search',
  description: 'Search Maevelle products by title, SKU, or category.',
  robots: { index: false, follow: true },
  alternates: { canonical: '/search' },
};

export default async function SearchPage({
  searchParams,
}: {
  readonly searchParams: Promise<StorefrontSearchParams>;
}) {
  const query = parseCatalogSearchParams(await searchParams);
  return (
    <ListingPageFrame title="Search Maevelle" breadcrumbs={[]}>
      <form
        action="/search"
        className="flex max-w-xl gap-2"
        role="search"
        aria-label="Search the catalog"
      >
        <label className="sr-only" htmlFor="catalog-search">
          Product name or SKU
        </label>
        <Input
          id="catalog-search"
          key={query.query ?? ''}
          name="q"
          type="search"
          defaultValue={query.query}
          autoComplete="off"
          maxLength={120}
          sizeVariant="lg"
          placeholder="Product name or SKU"
          className="max-md:text-base pointer-coarse:text-base"
        />
        <Button type="submit">Search</Button>
      </form>
      <Suspense fallback={<ListingLoading />}>
        <CatalogBrowser pathname="/search" query={query} />
      </Suspense>
    </ListingPageFrame>
  );
}
