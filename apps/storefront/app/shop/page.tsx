import { Suspense } from 'react';
import { loadPublicCategories } from '@/lib/api/server/catalog';
import { CatalogBrowser } from '@/features/catalog/components/catalog-browser';
import {
  CategoryShortcuts,
  ListingLoading,
  ListingPageFrame,
} from '@/features/catalog/components/listing-layout';
import { listingMetadata } from '@/features/catalog/listing-metadata';
import {
  parseCatalogSearchParams,
  type StorefrontSearchParams,
} from '@/features/catalog/search-params';

type ShopRoute = { readonly searchParams: Promise<StorefrontSearchParams> };

export async function generateMetadata({ searchParams }: ShopRoute) {
  return listingMetadata(
    'SHOP',
    '/shop',
    'Shop All',
    'Browse the Maevelle catalog by category, price, and availability.',
    parseCatalogSearchParams(await searchParams),
  );
}

async function ShopCategories() {
  const categories = await loadPublicCategories().catch(() => []);
  return (
    <CategoryShortcuts
      categories={categories.filter((category) => !category.parentId).slice(0, 6)}
      showDirectory
    />
  );
}

export default async function ShopPage({ searchParams }: ShopRoute) {
  const query = parseCatalogSearchParams(await searchParams);
  return (
    <ListingPageFrame title="Shop All" breadcrumbs={[]}>
      <Suspense fallback={<CategoryShortcuts categories={[]} showDirectory />}>
        <ShopCategories />
      </Suspense>
      <Suspense fallback={<ListingLoading />}>
        <CatalogBrowser
          pathname="/shop"
          query={{ ...query, sort: query.sort ?? 'RECOMMENDED' }}
        />
      </Suspense>
    </ListingPageFrame>
  );
}
