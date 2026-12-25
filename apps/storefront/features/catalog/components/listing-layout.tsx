import type { ReactNode } from 'react';
import type { StorefrontCategoryDto } from '@maevelle/contracts';
import { Container } from '@/components/layout/container';
import { Breadcrumb, type BreadcrumbItemDef } from '@/components/ui/breadcrumb';
import { cx } from '@/components/ui/classnames';
import { FilterIcon } from '@/components/ui/icons';
import { InlineTokenSkeleton } from '@/components/ui/inline-token-skeleton';
import { categoryHref } from '../search-params';
import { CategoryPillRail, type PillRailItem } from './category-pill-rail';
import { ProductGridSkeleton } from './product-grid';

export const catalogPillLinkStyle = cx(
  'inline-flex min-h-10 max-w-full shrink-0 touch-manipulation items-center justify-center gap-1.5 rounded-full bg-surface-container-low px-4 text-label-md font-semibold text-on-surface pointer-coarse:min-h-11',
  'press-chip hover:bg-surface-container hover:text-primary',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus wrap-anywhere',
);

export const catalogPrimaryPillLinkStyle = cx(
  'inline-flex min-h-11 max-w-full shrink-0 touch-manipulation items-center justify-center gap-1.5 rounded-full bg-primary px-6 text-label-md font-semibold text-white shadow-xs',
  'press-cta hover:bg-primary-hover',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus wrap-anywhere',
);

export const catalogQuietLinkStyle = cx(
  'inline-flex min-h-8 shrink-0 touch-manipulation items-center gap-1 whitespace-nowrap rounded-full px-2 text-label-md font-semibold text-on-surface-variant underline decoration-border underline-offset-4',
  'transition-colors duration-150 ease-maevelle hover:text-primary hover:decoration-primary',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
);

export function formatPieceCount(total: number) {
  return `${total.toLocaleString('en-BD')} ${total === 1 ? 'piece' : 'pieces'}`;
}

export function ListingPageFrame({
  title,
  eyebrow,
  description,
  breadcrumbs,
  count,
  children,
}: {
  readonly title: string;
  readonly eyebrow?: string | undefined;
  readonly description?: string | undefined;
  readonly breadcrumbs?: readonly BreadcrumbItemDef[] | undefined;
  readonly count?: number | undefined;
  readonly children: ReactNode;
}) {
  const showBreadcrumbs = Boolean(breadcrumbs && breadcrumbs.length > 0);

  return (
    <main>
      <Container className="space-y-2.5 pt-3 pb-12 sm:space-y-3.5 md:space-y-5 md:pt-6">
        <header className="flex flex-col items-center space-y-1 text-center md:space-y-1.5">
          {showBreadcrumbs && breadcrumbs && (
            <Breadcrumb
              className="w-auto pb-0.5 [&_ol]:justify-center"
              items={[...breadcrumbs, { label: title }]}
            />
          )}
          {eyebrow && (
            <p className="text-label-sm font-semibold tracking-[0.14em] text-primary/85 uppercase">
              {eyebrow}
            </p>
          )}
          <h1 className="font-serif text-[1.625rem] leading-[1.15] font-semibold tracking-[-0.02em] text-on-surface wrap-anywhere sm:text-[2rem] md:text-[2.25rem]">
            {title}
          </h1>
          {description && (
            <p className="max-w-xl text-body-sm leading-relaxed text-on-surface-variant sm:text-body-md">
              {description}
            </p>
          )}
          {count !== undefined && (
            <p className="text-caption font-medium tabular-nums text-on-surface-variant">
              {formatPieceCount(count)}
            </p>
          )}
        </header>
        {children}
      </Container>
    </main>
  );
}

export function CategoryShortcuts({
  categories,
  activePath,
  allHref,
  allLabel = 'All',
  allActive = false,
  centered = false,
  showDirectory = false,
  ariaLabel,
}: {
  readonly categories: readonly StorefrontCategoryDto[];
  readonly activePath?: string | undefined;
  readonly allHref?: string | undefined;
  readonly allLabel?: string | undefined;
  readonly allActive?: boolean | undefined;
  readonly centered?: boolean | undefined;
  readonly showDirectory?: boolean | undefined;
  readonly ariaLabel?: string | undefined;
}) {
  if (!categories.length && !showDirectory) return null;

  const items: PillRailItem[] = [
    ...(allHref
      ? [
          {
            key: '__all__',
            label: allLabel,
            href: allHref,
            active: allActive,
          },
        ]
      : []),
    ...categories.map((category) => ({
      key: category.id,
      label: category.name,
      href: categoryHref(category.path),
      active: activePath !== undefined && category.path === activePath,
    })),
    ...(showDirectory
      ? [
          {
            key: '__directory__',
            label: 'All categories',
            href: '/categories',
            quiet: true,
            trailingArrow: true,
          },
        ]
      : []),
  ];

  return (
    <CategoryPillRail
      ariaLabel={ariaLabel ?? (showDirectory ? 'Browse by category' : 'Subcategories')}
      centered={centered}
      items={items}
    />
  );
}

export function ListingLoading() {
  return (
    <div className="space-y-5" aria-busy="true">
      <p role="status" className="sr-only">
        Loading products…
      </p>
      <div aria-hidden="true" className="flex items-center justify-between gap-3 py-1">
        <span className="hidden text-label-md font-medium tabular-nums text-on-surface-variant sm:block">
          <InlineTokenSkeleton preset="count-phrase" />
        </span>
        <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-end">
          <span className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full bg-surface-container-low px-3.5 text-label-md font-semibold text-on-surface-variant sm:px-4">
            <FilterIcon size={15} className="text-primary/60" />
            <span>Filter</span>
          </span>
          <span className="inline-flex min-h-10 min-w-[8.5rem] shrink-0 items-center justify-center rounded-full bg-surface-container-low px-4 text-label-md font-semibold text-on-surface-variant">
            Sort
          </span>
        </div>
      </div>
      <ProductGridSkeleton />
    </div>
  );
}
