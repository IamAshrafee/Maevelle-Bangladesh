import { notFound, permanentRedirect } from 'next/navigation';
import { Suspense } from 'react';
import { storefrontDiscoveryLimits } from '@maevelle/contracts';
import { resolvePublicCategory } from '@/lib/api/server/catalog';
import { CatalogBrowser } from '@/features/catalog/components/catalog-browser';
import { CatalogRetry } from '@/features/catalog/components/catalog-retry';
import {
  CategoryShortcuts,
  ListingLoading,
  ListingPageFrame,
} from '@/features/catalog/components/listing-layout';
import { listingMetadata } from '@/features/catalog/listing-metadata';
import {
  catalogHref,
  categoryHref,
  parseCatalogSearchParams,
  type StorefrontSearchParams,
} from '@/features/catalog/search-params';

type CategoryRoute = {
  readonly params: Promise<{ path: string[] }>;
  readonly searchParams: Promise<StorefrontSearchParams>;
};

const categoryIndex = { label: 'Categories', href: '/categories' };

function getCategory(segments: readonly string[]) {
  const path = segments.join('/');
  if (
    path.length > storefrontDiscoveryLimits.pathLength ||
    !segments.every((segment) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(segment))
  )
    return null;
  return resolvePublicCategory(path);
}

export async function generateMetadata({ params, searchParams }: CategoryRoute) {
  const { path } = await params;
  try {
    const [result, rawQuery] = await Promise.all([getCategory(path), searchParams]);
    if (!result) return { title: 'Category unavailable', robots: { index: false, follow: true } };
    return listingMetadata(
      'CATEGORY',
      categoryHref(result.category.path),
      result.category.name,
      `Browse ${result.category.name} at Maevelle.`,
      parseCatalogSearchParams(rawQuery),
    );
  } catch {
    return { title: 'Categories', robots: { index: false, follow: true } };
  }
}

export default async function CategoryPage({ params, searchParams }: CategoryRoute) {
  const { path } = await params;
  // Validate before any route Suspense fallback commits the HTTP status.
  const [result, rawQuery] = await Promise.all([
    Promise.resolve(getCategory(path)).catch(() => undefined),
    searchParams,
  ]);
  if (result === undefined) {
    return (
      <ListingPageFrame title="Categories" breadcrumbs={[]}>
        <CatalogRetry />
      </ListingPageFrame>
    );
  }
  if (!result) notFound();
  const query = parseCatalogSearchParams(rawQuery);
  const pathname = categoryHref(result.category.path);
  if (result.category.path !== path.join('/')) permanentRedirect(catalogHref(pathname, query));
  return (
    <ListingPageFrame
      title={result.category.name}
      breadcrumbs={[
        categoryIndex,
        ...result.ancestors.map((category) => ({
          label: category.name,
          href: categoryHref(category.path),
        })),
      ]}
    >
      <CategoryShortcuts categories={result.children} />
      <Suspense fallback={<ListingLoading />}>
        <CatalogBrowser pathname={pathname} categoryPath={result.category.path} query={query} />
      </Suspense>
    </ListingPageFrame>
  );
}
