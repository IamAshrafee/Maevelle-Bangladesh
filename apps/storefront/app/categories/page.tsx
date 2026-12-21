import type { Metadata } from 'next';
import Link from 'next/link';
import { permanentRedirect } from 'next/navigation';
import { Suspense } from 'react';
import { ChevronRightIcon } from '@/components/ui/icons';
import { Skeleton } from '@/components/ui/skeleton';
import { LinkPending } from '@/components/ui/link-pending';
import { CatalogRetry } from '@/features/catalog/components/catalog-retry';
import { catalogLinkStyle, ListingPageFrame } from '@/features/catalog/components/listing-layout';
import {
  catalogHref,
  categoryHref,
  parseCatalogSearchParams,
  type StorefrontSearchParams,
} from '@/features/catalog/search-params';
import { loadPublicCategories } from '@/lib/api/server/catalog';

export const metadata: Metadata = {
  title: 'Categories',
  description: 'Explore Maevelle product categories and find the pieces you are looking for.',
  alternates: { canonical: '/categories' },
};

const directoryGrid = 'grid gap-3 sm:grid-cols-2 md:gap-4 lg:grid-cols-3';

async function CategoryDirectory() {
  const categories = await loadPublicCategories().catch(() => null);
  if (!categories) return <CatalogRetry />;
  const roots = categories.filter((category) => category.parentId === null);
  if (!roots.length)
    return <p className="text-body-md text-on-surface-variant">No categories are available yet.</p>;
  return (
    <ul className={directoryGrid} aria-label="Product categories">
      {roots.map((root) => {
        const children = categories.filter((category) => category.parentId === root.id);
        return (
          <li
            key={root.id}
            className="group min-w-0 rounded-xl border border-border bg-surface-container-lowest px-4 pb-2 transition-colors hover:border-primary/40"
          >
            <h2 className="text-headline-md font-semibold">
              <Link
                href={categoryHref(root.path)}
                prefetch={false}
                className="flex min-h-14 items-center justify-between gap-3 py-3 wrap-anywhere hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                {root.name}
                <LinkPending className="ml-auto" label={`Opening ${root.name}…`} />
                <ChevronRightIcon aria-hidden="true" className="shrink-0 text-primary" />
              </Link>
            </h2>
            {children.length > 0 && (
              <ul className="flex flex-wrap gap-x-4 border-t border-border">
                {children.map((child) => (
                  <li className="min-w-0" key={child.id}>
                    <Link
                      href={categoryHref(child.path)}
                      prefetch={false}
                      className="inline-flex min-h-12 items-center text-label-md text-on-surface-variant wrap-anywhere hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                    >
                      {child.name}
                      <LinkPending className="ml-2" label={`Opening ${child.name}…`} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export default async function CategoriesPage({
  searchParams,
}: {
  readonly searchParams: Promise<StorefrontSearchParams>;
}) {
  const query = parseCatalogSearchParams(await searchParams);
  // The former directory was a listing with a Newest default.
  if (Object.keys(query).length)
    permanentRedirect(
      catalogHref('/shop', {
        ...query,
        sort: query.sort ?? (query.query ? 'RELEVANCE' : 'NEWEST'),
      }),
    );
  return (
    <ListingPageFrame title="Categories" breadcrumbs={[]}>
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
        <p className="max-w-xl text-body-md text-on-surface-variant">
          Explore our curated collections, artisan jewelry, silk scarves, and everyday staples.
        </p>
        <Link className={catalogLinkStyle} href="/shop" prefetch={false}>
          <span>Shop All Products</span>
          <LinkPending className="ml-2" label="Opening Shop All…" />
          <ChevronRightIcon aria-hidden="true" className="ml-1.5 size-4 text-primary" />
        </Link>
      </div>
      <Suspense
        fallback={
          <div className={directoryGrid} role="status">
            <span className="sr-only">Loading categories…</span>
            {[0, 1, 2].map((index) => (
              <Skeleton variant="card" className="h-24 animate-none" key={index} />
            ))}
          </div>
        }
      >
        <CategoryDirectory />
      </Suspense>
    </ListingPageFrame>
  );
}
