import { notFound, permanentRedirect } from 'next/navigation';
import { merchandisingLimits } from '@maevelle/contracts';
import { CatalogResults } from '@/features/catalog/components/catalog-browser';
import { CatalogRetry } from '@/features/catalog/components/catalog-retry';
import { ListingPageFrame } from '@/features/catalog/components/listing-layout';
import { listingMetadata } from '@/features/catalog/listing-metadata';
import {
  catalogHref,
  firstParameter,
  parseCatalogPage,
  parseCatalogSearchParams,
  type StorefrontSearchParams,
} from '@/features/catalog/search-params';
import { resolvePublicCollection, searchPublicCollection } from '@/lib/api/server/merchandising';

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
  const requestedPage = firstParameter(rawQuery.page);
  if (requestedPage && !parseCatalogPage(requestedPage)) notFound();

  const result = await Promise.resolve(getCollection(handle)).catch(() => undefined);

  if (result === undefined) {
    return (
      <ListingPageFrame title="Collections">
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

  // Resolve collection products before streaming so out-of-range pages return HTTP 404.
  const searchResult = await searchPublicCollection(canonicalHandle, query).catch(() => undefined);
  if (searchResult === null) notFound();
  if (searchResult?.pagination.outOfRange) notFound();

  return (
    <ListingPageFrame
      breadcrumbs={[collectionsIndexCrumb]}
      count={searchResult?.total}
      description={result.collection.description ?? undefined}
      eyebrow="Collection"
      title={result.collection.name}
    >
      {searchResult ? (
        <CatalogResults
          countInHeader
          emptyHeading="No products in this collection yet"
          emptyMessage="Explore other collections or browse our full catalog."
          pathname={canonicalPathname}
          query={query}
          result={searchResult}
        />
      ) : (
        <CatalogRetry />
      )}
    </ListingPageFrame>
  );
}
