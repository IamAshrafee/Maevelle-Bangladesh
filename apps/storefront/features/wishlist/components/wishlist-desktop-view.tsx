'use client';

import Link from 'next/link';
import {
  AnimatePresence,
  AnimatedListRow,
} from '@/components/motion/storefront-motion';
import { Container } from '@/components/layout/container';
import { Breadcrumb } from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { HeartIcon, ShareIcon, StorefrontIcon } from '@/components/ui/icons';
import { InlineTokenSkeleton } from '@/components/ui/inline-token-skeleton';
import {
  catalogPrimaryPillLinkStyle,
  catalogQuietLinkStyle,
  formatPieceCount,
} from '@/features/catalog/components/listing-layout';
import { WishlistCategoryFilters, WishlistPageEnd, WishlistSortControl } from './wishlist-controls';
import { WishlistItemCard } from './wishlist-item-card';
import type { WishlistViewProps } from './wishlist-view-model';

export function WishlistDesktopView(props: WishlistViewProps) {
  const {
    count,
    items,
    totalVisible,
    availableVisible,
    mode,
    sort,
    onSortChange,
    categories,
    activeCategory,
    onCategoryChange,
    bagActions,
    onRemove,
    pendingIds,
    nextCursor,
    loadingMore,
    onLoadMore,
    onShare,
    showSharing,
    validatingCatalog = false,
    onNavigate,
  } = props;

  return (
    <Container className="py-8 md:py-10">
      <header className="mb-7 space-y-2 border-b border-border-subtle pb-6">
        <Breadcrumb items={[{ label: 'All Pieces', href: '/shop' }, { label: 'Wishlist' }]} />
        <div className="flex items-end justify-between gap-6">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h1 className="font-serif text-[2.125rem] leading-[1.12] font-semibold tracking-[-0.02em] text-on-surface md:text-[2.375rem]">
                Your Wishlist
              </h1>
              <span className="text-label-md font-medium tabular-nums text-on-surface-variant">
                {formatPieceCount(count)} saved
              </span>
            </div>
            <p className="max-w-xl text-body-md text-on-surface-variant">
              A private edit of pieces you love, ready to revisit, move to your bag, or share.
            </p>
          </div>
          {showSharing && count > 0 ? (
            <Button className="shrink-0 rounded-full px-5" onClick={onShare} variant="tonal">
              <ShareIcon aria-hidden="true" size={16} />
              <span>Share collection</span>
            </Button>
          ) : null}
        </div>
      </header>

      {count === 0 ? (
        <section className="mx-auto my-8 flex max-w-lg flex-col items-center space-y-5 rounded-3xl bg-surface-container-low/80 px-8 py-14 text-center">
          <span
            aria-hidden="true"
            className="flex size-16 items-center justify-center rounded-full bg-surface-container-lowest text-primary shadow-raised"
          >
            <HeartIcon filled size={28} />
          </span>
          <div className="space-y-2">
            <h2 className="font-serif text-headline-lg font-semibold text-on-surface">
              Your Wishlist is dreaming
            </h2>
            <p className="text-body-md text-on-surface-variant">
              Explore the catalog and save pieces you adore to revisit or share anytime.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <Link className={catalogPrimaryPillLinkStyle} href="/shop" prefetch={false}>
              Explore all pieces
            </Link>
            <Link className={catalogQuietLinkStyle} href="/categories" prefetch={false}>
              Browse categories
            </Link>
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-12 items-start gap-8">
          <div className="col-span-8 min-w-0 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {mode === 'guest' ? (
                <>
                  <div className="min-w-0 flex-1">
                    <WishlistCategoryFilters
                      active={activeCategory}
                      categories={categories}
                      onChange={onCategoryChange}
                    />
                  </div>
                  <WishlistSortControl
                    itemCount={totalVisible}
                    onChange={onSortChange}
                    sort={sort}
                  />
                </>
              ) : (
                <p className="text-label-sm font-medium text-on-surface-variant">
                  Most recently saved pieces first
                </p>
              )}
            </div>

            <div className="space-y-3.5">
              <AnimatePresence initial={false}>
                {items.map((item) => (
                  <AnimatedListRow key={item.entry.id}>
                    <WishlistItemCard
                      bagActions={bagActions?.(item)}
                      item={item}
                      onNavigate={onNavigate}
                      onRemove={onRemove}
                      pending={pendingIds.includes(item.entry.id)}
                      validating={validatingCatalog}
                      variant="desktop"
                    />
                  </AnimatedListRow>
                ))}
              </AnimatePresence>
              {items.length === 0 ? (
                <div className="space-y-3 rounded-2xl bg-surface-container-low/75 p-10 text-center">
                  <p className="text-body-md text-on-surface-variant">
                    No pieces in &ldquo;{activeCategory}&rdquo;.
                  </p>
                  <Button
                    className="rounded-full"
                    onClick={() => onCategoryChange('all')}
                    size="sm"
                    variant="outline"
                  >
                    Show all saved pieces
                  </Button>
                </div>
              ) : null}
            </div>

            {mode === 'account' ? (
              <WishlistPageEnd
                count={count}
                loadingMore={loadingMore}
                nextCursor={nextCursor}
                onLoadMore={onLoadMore}
                shown={totalVisible}
              />
            ) : null}
          </div>

          <aside className="sticky top-20 col-span-4 space-y-4">
            <div className="space-y-5 rounded-3xl bg-surface-container-low/80 p-6">
              <div className="flex items-baseline justify-between border-b border-border-subtle pb-3">
                <h2 className="font-serif text-headline-md font-semibold text-on-surface">
                  Summary
                </h2>
                <span className="text-caption font-medium tabular-nums text-on-surface-variant">
                  {formatPieceCount(count)}
                </span>
              </div>

              <div className="space-y-2 text-body-md">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-on-surface-variant">Available in view</span>
                  <span className="font-semibold tabular-nums text-on-surface">
                    {validatingCatalog ? (
                      <InlineTokenSkeleton preset="count" srLabel="Checking available count" />
                    ) : (
                      availableVisible.toLocaleString('en-BD')
                    )}
                  </span>
                </div>
                {mode === 'account' && count > totalVisible ? (
                  <p className="text-caption text-on-surface-variant">
                    Load more saved pieces to check availability across your full list.
                  </p>
                ) : null}
              </div>

              <div className="flex flex-col items-center gap-3 pt-1">
                <Link
                  className={`${catalogPrimaryPillLinkStyle} w-full`}
                  href="/shop"
                  prefetch={false}
                >
                  Explore all pieces
                </Link>
                <Link className={catalogQuietLinkStyle} href="/categories" prefetch={false}>
                  Browse categories
                </Link>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-2xl border border-border-subtle bg-surface-container-lowest p-5">
              <span
                aria-hidden="true"
                className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-primary"
              >
                <StorefrontIcon size={18} />
              </span>
              <div className="space-y-1">
                <h3 className="text-label-md font-semibold text-on-surface">Your private edit</h3>
                <p className="text-caption leading-relaxed text-on-surface-variant">
                  Saved pieces stay private until you choose to share them. Prices and stock are
                  verified live when you move items to your bag.
                </p>
              </div>
            </div>
          </aside>
        </div>
      )}
    </Container>
  );
}
