'use client';

import { SortControl, type SortControlOption } from '@/components/commerce/sort-control';
import { Button } from '@/components/ui/button';
import { CategoryPill } from '@/components/ui/chip';
import { ArrowDownIcon, ArrowUpIcon, ClockIcon, HistoryIcon } from '@/components/ui/icons';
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
  if (categories.length < 2) return null;
  return (
    <nav
      aria-label="Wishlist category filters"
      className="flex min-w-0 items-center gap-2 overflow-x-auto py-1 no-scrollbar"
    >
      <CategoryPill active={active === 'all'} onClick={() => onChange('all')}>
        All pieces
      </CategoryPill>
      {categories.map((category) => (
        <CategoryPill active={active === category} key={category} onClick={() => onChange(category)}>
          {category}
        </CategoryPill>
      ))}
    </nav>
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
