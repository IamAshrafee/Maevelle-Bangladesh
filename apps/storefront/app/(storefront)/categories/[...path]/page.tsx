import { notFound, permanentRedirect } from 'next/navigation';
import { storefrontDiscoveryLimits } from '@maevelle/contracts';
import {
  loadPublicCategories,
  resolvePublicCategory,
  searchPublicCatalog,
} from '@/lib/api/server/catalog';
import { CatalogResults } from '@/features/catalog/components/catalog-browser';
import { CatalogRetry } from '@/features/catalog/components/catalog-retry';
import { CategoryShortcuts, ListingPageFrame } from '@/features/catalog/components/listing-layout';
import { listingMetadata } from '@/features/catalog/listing-metadata';
import {
  catalogHref,
  categoryHref,
  firstParameter,
  parseCatalogPage,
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
  const [{ path }, rawQuery] = await Promise.all([params, searchParams]);
  const requestedPage = firstParameter(rawQuery.page);
  if (requestedPage && !parseCatalogPage(requestedPage)) notFound();

  // Reuse cached category tree for sibling pill navigation on leaf categories (zero extra fetch).
  const [result, allCategories] = await Promise.all([
    Promise.resolve(getCategory(path)).catch(() => undefined),
    loadPublicCategories().catch(() => []),
  ]);

  if (result === undefined) {
    return (
      <ListingPageFrame title="Categories">
        <CatalogRetry />
      </ListingPageFrame>
    );
  }
  if (!result) notFound();

  const query = parseCatalogSearchParams(rawQuery);
  const pathname = categoryHref(result.category.path);
  if (result.category.path !== path.join('/')) permanentRedirect(catalogHref(pathname, query));

  // Resolve products before streaming so out-of-range pages return HTTP 404.
  const searchResult = await searchPublicCatalog(query, {
    categoryPath: result.category.path,
  }).catch(() => null);
  if (searchResult?.pagination.outOfRange) notFound();

  const parent =
    result.category.parentId !== null
      ? allCategories.find((category) => category.id === result.category.parentId)
      : undefined;
  const siblings =
    result.children.length === 0
      ? allCategories.filter((category) => category.parentId === result.category.parentId)
      : [];
  const hasChildren = result.children.length > 0;
  const hasSiblingRail = !hasChildren && siblings.length > 1;

  const shortcutRail = hasChildren ? (
    <CategoryShortcuts
      allActive
      allHref={pathname}
      allLabel="All"
      categories={result.children}
    />
  ) : hasSiblingRail ? (
    <CategoryShortcuts
      activePath={result.category.path}
      allHref={parent ? categoryHref(parent.path) : '/shop'}
      allLabel={parent ? `All ${parent.name}` : 'All'}
      ariaLabel={parent ? `${parent.name} categories` : 'Browse categories'}
      categories={siblings}
    />
  ) : undefined;

  return (
    <ListingPageFrame
      breadcrumbs={[
        categoryIndex,
        ...result.ancestors.map((category) => ({
          label: category.name,
          href: categoryHref(category.path),
        })),
      ]}
      count={searchResult?.total}
      title={result.category.name}
    >
      {searchResult ? (
        <CatalogResults
          countInHeader
          pathname={pathname}
          query={query}
          result={searchResult}
          shortcuts={shortcutRail}
        />
      ) : (
        <>
          {shortcutRail}
          <CatalogRetry />
        </>
      )}
    </ListingPageFrame>
  );
}
