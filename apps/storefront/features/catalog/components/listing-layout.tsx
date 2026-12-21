import type { ReactNode } from 'react';
import Link from 'next/link';
import { Container } from '@/components/layout/container';
import { Breadcrumb, type BreadcrumbItemDef } from '@/components/ui/breadcrumb';
import { Skeleton } from '@/components/ui/skeleton';
import { LinkPending } from '@/components/ui/link-pending';
import { ProductGridSkeleton } from './product-grid';
import type { StorefrontCategoryDto } from '@maevelle/contracts';
import { categoryHref } from '../search-params';

export const catalogLinkStyle =
  'inline-flex min-h-12 max-w-full items-center justify-center rounded-xl border border-border bg-surface-container-lowest px-3 text-label-md font-semibold text-on-surface transition-colors hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus wrap-anywhere';

export function ListingPageFrame({
  title,
  breadcrumbs,
  children,
}: {
  readonly title: string;
  readonly breadcrumbs?: readonly BreadcrumbItemDef[];
  readonly children: ReactNode;
}) {
  return (
    <main>
      <Container className="space-y-6 pt-5 pb-12 md:space-y-8 md:pt-8">
        <header className="space-y-3">
          {breadcrumbs && (
            <Breadcrumb
              items={[{ label: 'Shop All', href: '/shop' }, ...breadcrumbs, { label: title }]}
            />
          )}
          <h1 className="text-headline-lg font-semibold tracking-tight text-on-surface wrap-anywhere md:text-display-md">
            {title}
          </h1>
        </header>
        {children}
      </Container>
    </main>
  );
}

export function CategoryShortcuts({
  categories,
  showDirectory,
}: {
  readonly categories: readonly StorefrontCategoryDto[];
  readonly showDirectory?: boolean;
}) {
  if (!categories.length && !showDirectory) return null;
  return (
    <nav
      className="flex flex-wrap gap-2"
      aria-label={showDirectory ? 'Browse by category' : 'Subcategories'}
    >
      {categories.map((category) => (
        <Link
          className={catalogLinkStyle}
          href={categoryHref(category.path)}
          key={category.id}
          prefetch={false}
        >
          {category.name}
          <LinkPending className="ml-2" label={`Opening ${category.name}…`} />
        </Link>
      ))}
      {showDirectory && (
        <Link className={catalogLinkStyle} href="/categories" prefetch={false}>
          All categories
          <LinkPending className="ml-2" label="Opening categories…" />
        </Link>
      )}
    </nav>
  );
}

export function ListingLoading() {
  return (
    <div className="space-y-5" aria-busy="true">
      <p role="status" className="sr-only">
        Loading products…
      </p>
      <div className="flex min-h-12 items-center justify-between border-y border-border py-2">
        <Skeleton variant="text" className="w-24 animate-none" />
        <div className="flex gap-2">
          <Skeleton variant="button" className="w-20 animate-none rounded-xl" />
          <Skeleton variant="button" className="w-24 animate-none rounded-xl" />
        </div>
      </div>
      <ProductGridSkeleton />
    </div>
  );
}
