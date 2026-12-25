'use client';

import Link from 'next/link';
import {
  AnimatePresence,
  AnimatedListRow,
} from '@/components/motion/storefront-motion';
import { Container } from '@/components/layout/container';
import { Button } from '@/components/ui/button';
import { HeartIcon, ShareIcon } from '@/components/ui/icons';
import { InlineTokenSkeleton } from '@/components/ui/inline-token-skeleton';
import {
  catalogPrimaryPillLinkStyle,
  catalogQuietLinkStyle,
  formatPieceCount,
} from '@/features/catalog/components/listing-layout';
import { WishlistCategoryFilters, WishlistPageEnd, WishlistSortControl } from './wishlist-controls';
import { WishlistItemCard } from './wishlist-item-card';
import type { WishlistViewProps } from './wishlist-view-model';

export function WishlistMobileView(props: WishlistViewProps & { inDrawer?: boolean }) {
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
    inDrawer = false,
  } = props;

  if (inDrawer) {
    return (
      <div className="flex w-full min-w-0 flex-col px-4 py-4 sm:px-6">
        {count === 0 ? (
          <section className="flex flex-col items-center space-y-3 py-8 text-center">
            <span
              aria-hidden="true"
              className="flex size-12 items-center justify-center rounded-full bg-surface-container-low text-primary"
            >
              <HeartIcon filled size={22} />
            </span>
            <div className="space-y-1">
              <h3 className="font-serif text-headline-md font-semibold text-on-surface">
                Your Wishlist is dreaming
              </h3>
              <p className="mx-auto max-w-xs text-body-sm text-on-surface-variant">
                Save pieces you adore while browsing and find them right here anytime.
              </p>
            </div>
            <Link
              className={catalogQuietLinkStyle}
              href="/categories"
              onClick={() => onNavigate?.()}
              prefetch={false}
            >
              Browse categories
            </Link>
          </section>
        ) : (
          <div className="space-y-3">
            {mode === 'guest' && (categories.length >= 2 || totalVisible >= 2) ? (
              <div className="space-y-2">
                {categories.length >= 2 ? (
                  <div className="-mx-4 px-4 sm:-mx-6 sm:px-6">
                    <WishlistCategoryFilters
                      active={activeCategory}
                      categories={categories}
                      onChange={onCategoryChange}
                    />
                  </div>
                ) : null}
                {totalVisible >= 2 ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-caption tabular-nums text-on-surface-variant">
                      {items.length === totalVisible
                        ? `${formatPieceCount(totalVisible)}`
                        : `${items.length.toLocaleString('en-BD')} of ${totalVisible.toLocaleString('en-BD')}`}
                    </span>
                    <WishlistSortControl
                      itemCount={totalVisible}
                      onChange={onSortChange}
                      sort={sort}
                    />
                  </div>
                ) : null}
              </div>
            ) : mode === 'account' ? (
              <p className="text-caption font-medium text-on-surface-variant">
                Most recently saved pieces first
              </p>
            ) : null}

            <div className="flex flex-col gap-2.5">
              <AnimatePresence initial={false}>
                {items.map((item) => (
                  <AnimatedListRow key={item.entry.id}>
                    <WishlistItemCard
                      item={item}
                      onNavigate={onNavigate}
                      onRemove={onRemove}
                      pending={pendingIds.includes(item.entry.id)}
                      validating={validatingCatalog}
                      variant="sheet"
                    />
                  </AnimatedListRow>
                ))}
              </AnimatePresence>
              {items.length === 0 ? (
                <div className="space-y-3 rounded-2xl bg-surface-container-low/75 p-5 text-center">
                  <p className="text-body-sm text-on-surface-variant">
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
        )}
      </div>
    );
  }

  return (
    <div className="flex w-full min-w-0 flex-col pb-8">
      <header className="px-gutter pt-4 pb-3 sm:px-gutter-desktop">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <h1 className="font-serif text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.02em] text-on-surface">
              Your Wishlist
            </h1>
            <p className="text-caption font-medium tabular-nums text-on-surface-variant">
              {formatPieceCount(count)} saved
            </p>
          </div>
          {showSharing && count > 0 ? (
            <Button
              className="shrink-0 rounded-full px-3.5"
              onClick={onShare}
              size="sm"
              variant="tonal"
            >
              <ShareIcon aria-hidden="true" size={14} />
              <span>Share</span>
            </Button>
          ) : null}
        </div>
        <p className="mt-1.5 text-body-sm text-on-surface-variant">
          Pieces you love, saved for whenever inspiration strikes.
        </p>
      </header>

      {count === 0 ? (
        <Container className="py-6">
          <section className="mx-auto flex max-w-sm flex-col items-center space-y-4 rounded-3xl bg-surface-container-low/80 px-6 py-12 text-center">
            <span
              aria-hidden="true"
              className="flex size-14 items-center justify-center rounded-full bg-surface-container-lowest text-primary shadow-raised"
            >
              <HeartIcon filled size={26} />
            </span>
            <div className="space-y-1.5">
              <h2 className="font-serif text-headline-lg font-semibold text-on-surface">
                Your Wishlist is dreaming
              </h2>
              <p className="text-body-sm text-on-surface-variant">
                Explore the catalog and save pieces you adore for later.
              </p>
            </div>
            <div className="flex flex-col items-center gap-2.5 pt-1">
              <Link
                className={catalogPrimaryPillLinkStyle}
                href="/shop"
                onClick={() => onNavigate?.()}
                prefetch={false}
              >
                Explore all pieces
              </Link>
              <Link
                className={catalogQuietLinkStyle}
                href="/categories"
                onClick={() => onNavigate?.()}
                prefetch={false}
              >
                Browse categories
              </Link>
            </div>
          </section>
        </Container>
      ) : (
        <Container className="space-y-3">
          {mode === 'guest' ? (
            <div className="space-y-2">
              <WishlistCategoryFilters
                active={activeCategory}
                categories={categories}
                onChange={onCategoryChange}
              />
              <WishlistSortControl
                itemCount={totalVisible}
                onChange={onSortChange}
                sort={sort}
              />
            </div>
          ) : (
            <p className="text-label-sm font-medium text-on-surface-variant">
              Most recently saved pieces first
            </p>
          )}

          <div className="flex flex-col gap-3">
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
                  />
                </AnimatedListRow>
              ))}
            </AnimatePresence>
            {items.length === 0 ? (
              <div className="space-y-3 rounded-2xl bg-surface-container-low/75 p-6 text-center">
                <p className="text-body-sm text-on-surface-variant">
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

          <section className="mt-3 space-y-3 rounded-2xl bg-surface-container-low/80 p-5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-serif text-headline-md font-semibold text-on-surface">
                Saved collection
              </h2>
              <span className="text-caption font-semibold tabular-nums text-primary">
                {formatPieceCount(count)}
              </span>
            </div>
            <p className="text-caption leading-relaxed text-on-surface-variant">
              <span className="font-medium tabular-nums text-on-surface">
                {validatingCatalog ? (
                  <InlineTokenSkeleton preset="count" srLabel="Checking available count" />
                ) : (
                  availableVisible.toLocaleString('en-BD')
                )}
              </span>{' '}
              available in this view. Prices and stock are checked live when you return.
            </p>
            <Link
              className={`${catalogPrimaryPillLinkStyle} w-full`}
              href="/shop"
              onClick={() => onNavigate?.()}
              prefetch={false}
            >
              Explore all pieces
            </Link>
          </section>
        </Container>
      )}
    </div>
  );
}
