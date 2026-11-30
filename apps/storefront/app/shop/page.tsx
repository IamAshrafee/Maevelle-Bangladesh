import { notFound } from 'next/navigation';
import { loadPublicCategories, searchPublicCatalog } from '@/lib/api/server/catalog';
import { CatalogResults } from '@/features/catalog/components/catalog-browser';
import { CategoryShortcuts, ListingPageFrame } from '@/features/catalog/components/listing-layout';
import { listingMetadata } from '@/features/catalog/listing-metadata';
import {
  firstParameter,
  parseCatalogPage,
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

export default async function ShopPage({ searchParams }: ShopRoute) {
  const parameters = await searchParams;
  const requestedPage = firstParameter(parameters.page);
  if (requestedPage && !parseCatalogPage(requestedPage)) notFound();
  const query = parseCatalogSearchParams(parameters);
  // Resolve the grid before streaming so the initial HTML and HTTP status agree.
  const [result, categories] = await Promise.all([
    searchPublicCatalog({
      ...query,
      sort: query.sort ?? (query.query ? 'RELEVANCE' : 'RECOMMENDED'),
    }),
    loadPublicCategories().catch(() => []),
  ]);
  if (result.pagination.outOfRange) notFound();

  return (
    <ListingPageFrame title="Shop All">
      <CategoryShortcuts
        categories={categories.filter((category) => !category.parentId).slice(0, 6)}
        showDirectory
      />
      <CatalogResults pathname="/shop" query={query} result={result} />
    </ListingPageFrame>
  );
}
