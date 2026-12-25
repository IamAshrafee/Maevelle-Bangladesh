'use client';

import { useEffect, useId, useRef } from 'react';
import { SortControl, type SortControlOption } from '@/components/commerce/sort-control';
import { LayoutGroup, MotionIndicator, m } from '@/components/motion/storefront-motion';
import { ScrollRailFades, useScrollRailEdges } from '@/components/ui/scroll-rail-fades';
import { cx } from '@/components/ui/classnames';
import { Button } from '@/components/ui/button';
import { ArrowDownIcon, ArrowUpIcon, ClockIcon, HistoryIcon } from '@/components/ui/icons';
import { readRestoredRailOffset } from '@/lib/navigation/scroll-memory';
import type { WishlistSort } from './wishlist-view-model';

const wishlistSortOptions: readonly SortControlOption<WishlistSort>[] = [
  {
    id: 'recent',
    title: 'Recently saved',
    shortLabel: 'Recent',
    subtitle: 'Newest saves first',
    icon: ClockIcon,
  },
  {
    id: 'oldest',
    title: 'Oldest saved',
    shortLabel: 'Oldest',
    subtitle: 'Earliest saves first',
    icon: HistoryIcon,
  },
  {
    id: 'price-asc',
    title: 'Price: Low to High',
    shortLabel: 'Price: Low–High',
    subtitle: 'Most accessible finds first',
    icon: ArrowUpIcon,
  },
  {
    id: 'price-desc',
    title: 'Price: High to Low',
    shortLabel: 'Price: High–Low',
    subtitle: 'Statement pieces first',
    icon: ArrowDownIcon,
  },
];

export function WishlistCategoryFilters({
  categories,
  active,
  onChange,
}: {
  categories: readonly string[];
  active: string;
  onChange: (category: string) => void;
}) {
  const railGroupId = useId();
  const railRef = useRef<HTMLDivElement>(null);
  const { overflow } = useScrollRailEdges(railRef, categories.join('|'));

  useEffect(() => {
    const el = railRef.current;
    if (!el) return;
    const restored = readRestoredRailOffset('wishlist-categories');
    if (restored !== undefined) {
      el.scrollLeft = restored;
    }
  }, [categories]);

  if (categories.length < 2) return null;
  const items = [{ value: 'all', label: 'All pieces' }, ...categories.map((c) => ({ value: c, label: c }))];

  return (
    <LayoutGroup id={`${railGroupId}-wishlist-categories`}>
      <nav aria-label="Wishlist category filters" className="relative min-w-0">
        <ScrollRailFades overflow={overflow} />
        <m.div
          className="flex min-w-0 items-center gap-2 overflow-x-auto overscroll-x-contain py-1 no-scrollbar"
          data-scroll-rail="wishlist-categories"
          layoutScroll
          ref={railRef}
        >
          {items.map((item) => {
            const isActive = active === item.value;
            return (
              <button
                aria-pressed={isActive}
                className={cx(
                  'relative inline-flex min-h-9 shrink-0 touch-manipulation select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 py-1.5 text-label-md font-semibold pointer-coarse:min-h-10 press-chip focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                  isActive
                    ? 'text-white'
                    : 'bg-surface-container-low text-on-surface hover:bg-surface-container',
                )}
                key={item.value}
                onClick={() => onChange(item.value)}
                type="button"
              >
                {isActive ? (
                  <MotionIndicator
                    className="rounded-full bg-primary shadow-xs"
                    layoutId="wishlist-category-pill"
                  />
                ) : null}
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
        </m.div>
      </nav>
    </LayoutGroup>
  );
}

export function WishlistSortControl({
  itemCount,
  sort,
  onChange,
}: {
  itemCount?: number | undefined;
  sort: WishlistSort;
  onChange: (sort: WishlistSort) => void;
}) {
  return (
    <SortControl<WishlistSort>
      ariaLabel="Sort saved pieces"
      drawerSubtitle="Your Wishlist"
      drawerTitle="Sort Saved Pieces"
      itemCount={itemCount}
      onChange={onChange}
      options={wishlistSortOptions}
      resetValue="recent"
      value={sort}
    />
  );
}

export function WishlistPageEnd({
  count,
  shown,
  nextCursor,
  loadingMore,
  onLoadMore,
}: {
  count: number;
  shown: number;
  nextCursor: string | null;
  loadingMore: boolean;
  onLoadMore: () => void;
}) {
  if (count <= shown && !nextCursor) return null;
  return (
    <div className="space-y-3 border-t border-border-subtle pt-6 text-center">
      <p className="text-caption tabular-nums text-on-surface-variant">
        Showing {shown.toLocaleString('en-BD')} of {count.toLocaleString('en-BD')} saved pieces
      </p>
      {nextCursor ? (
        <Button
          className="rounded-full px-6"
          loading={loadingMore}
          onClick={onLoadMore}
          variant="tonal"
        >
          Load more saved pieces
        </Button>
      ) : null}
    </div>
  );
}
