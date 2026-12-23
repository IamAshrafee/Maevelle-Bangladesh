import type { Metadata } from 'next';
import Link from 'next/link';
import { permanentRedirect } from 'next/navigation';
import { Suspense } from 'react';
import { ArrowRightIcon } from '@/components/ui/icons';
import { CatalogRetry } from '@/features/catalog/components/catalog-retry';
import {
  DirectoryHubCard,
  DirectoryHubGridSkeleton,
  directoryHubGridClass,
} from '@/features/catalog/components/directory-hub-card';
import { catalogPillLinkStyle, ListingPageFrame } from '@/features/catalog/components/listing-layout';
import {
  catalogHref,
  categoryHref,
  parseCatalogSearchParams,
  type StorefrontSearchParams,
} from '@/features/catalog/search-params';
import { loadPublicCategories, searchPublicCatalog } from '@/lib/api/server/catalog';

export const metadata: Metadata = {
  title: 'Categories',
  description: 'Explore Maevelle product categories and find the pieces you are looking for.',
  alternates: { canonical: '/categories' },
};

async function CategoryDirectory() {
  const categories = await loadPublicCategories().catch(() => null);
  if (!categories) return <CatalogRetry />;

  const roots = categories.filter((category) => category.parentId === null);
  if (!roots.length) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl bg-surface-container-low/75 px-6 py-12 text-center">
        <p className="text-body-md text-on-surface-variant">No categories are available yet.</p>
      </div>
    );
  }

  // Hydrate each root hub with a real representative product image and count.
  const previews = await Promise.allSettled(
    roots.map((root) =>
      searchPublicCatalog({ sort: 'RECOMMENDED', pageSize: 1 }, { categoryPath: root.path }),
    ),
  );

  return (
    <div className="space-y-10">
      <ul aria-label="Product categories" className={directoryHubGridClass}>
        {roots.map((root, index) => {
          const settled = previews[index];
          const preview = settled?.status === 'fulfilled' ? settled.value : null;
          const leadItem = preview?.items[0];
          const children = categories
            .filter((category) => category.parentId === root.id)
            .map((child) => ({
              id: child.id,
              label: child.name,
              href: categoryHref(child.path),
            }));

          return (
            <li className="min-w-0" key={root.id}>
              <DirectoryHubCard
                childLinks={children}
                count={preview?.total}
                eagerImage={index < 3}
                href={categoryHref(root.path)}
                imageAlt={leadItem?.primaryMediaAlt}
                imageAssetId={leadItem?.primaryMediaAssetId}
                imageVersion={leadItem?.primaryMediaVersions?.card}
                title={root.name}
              />
            </li>
          );
        })}
      </ul>

      <div className="flex justify-center border-t border-border-subtle pt-8">
        <Link className={catalogPillLinkStyle} href="/shop" prefetch={false}>
          <span>Explore full catalog</span>
          <ArrowRightIcon aria-hidden="true" className="text-primary" size={14} />
        </Link>
      </div>
    </div>
  );
}

export default async function CategoriesPage({
  searchParams,
}: {
  readonly searchParams: Promise<StorefrontSearchParams>;
}) {
  const query = parseCatalogSearchParams(await searchParams);
  // The former directory was a listing with a Newest default.
  if (Object.keys(query).length) {
    permanentRedirect(
      catalogHref('/shop', {
        ...query,
        sort: query.sort ?? (query.query ? 'RELEVANCE' : 'NEWEST'),
      }),
    );
  }

  return (
    <ListingPageFrame
      description="Explore curated departments, artisan pieces, and everyday staples."
      eyebrow="Directory"
      title="Categories"
    >
      <Suspense fallback={<DirectoryHubGridSkeleton />}>
        <CategoryDirectory />
      </Suspense>
    </ListingPageFrame>
  );
}
