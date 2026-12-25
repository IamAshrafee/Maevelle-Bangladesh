'use client';

import dynamic from 'next/dynamic';
import { usePendingFlightCount } from '@/components/commerce/fly-to-target';
import { IntentPrefetchLink } from '@/components/navigation/intent-prefetch-link';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { ShareIcon } from '@/components/ui/icons';
import { InlineTokenSkeleton } from '@/components/ui/inline-token-skeleton';
import { formatPieceCount } from '@/features/catalog/components/listing-layout';
import { useWishlistSummary } from '@/features/wishlist/use-wishlist';
import { WishlistLoading } from './wishlist-loading';

const loadWishlistPageShell = () => import('./wishlist-page-shell');

/** Pre-warms the Wishlist sheet bundle on tab hover/focus/pointerdown. */
export function preloadWishlistDrawer(): void {
  void loadWishlistPageShell().catch(() => undefined);
}

const WishlistPageShell = dynamic(
  () => loadWishlistPageShell().then((module) => module.WishlistPageShell),
  {
    ssr: false,
    loading: () => <WishlistLoading inDrawer label="Loading your wishlist" />,
  },
);

export function WishlistDrawer({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { count, mode } = useWishlistSummary();
  const pendingWishlistArrivals = usePendingFlightCount('wishlist');

  const isResolving = mode === 'resolving';
  const isExpired = mode === 'expired';
  const isUnavailable = isResolving || isExpired;
  const displayCount = isUnavailable ? undefined : Math.max(0, count - pendingWishlistArrivals);

  const subtitle = isResolving ? (
    <span className="tabular-nums">
      <InlineTokenSkeleton preset="count-phrase" srLabel="Loading saved count" /> saved
    </span>
  ) : isExpired ? (
    'Your private saved collection'
  ) : (
    <span className="tabular-nums">{formatPieceCount(displayCount ?? 0)} saved</span>
  );

  const footer = isExpired ? undefined : isResolving ? (
    <div aria-busy="true" className="flex items-center gap-2.5">
      <span
        aria-disabled="true"
        className="inline-flex min-h-11 flex-1 select-none items-center justify-center rounded-full bg-primary/50 px-5 text-label-md font-semibold text-white"
      >
        Open full Wishlist
      </span>
      <span
        aria-disabled="true"
        className="inline-flex min-h-11 shrink-0 select-none items-center justify-center gap-1.5 rounded-full bg-surface-container-low px-4 text-label-md font-semibold text-on-surface-variant"
      >
        <ShareIcon aria-hidden="true" size={15} />
        <span>Share</span>
      </span>
    </div>
  ) : displayCount && displayCount > 0 ? (
    <div className="flex items-center gap-2.5">
      <IntentPrefetchLink
        className="inline-flex min-h-11 flex-1 select-none items-center justify-center rounded-full bg-primary px-5 text-label-md font-semibold text-white press-cta hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        href="/wishlist"
        onClick={onClose}
      >
        Open full Wishlist
      </IntentPrefetchLink>
      <IntentPrefetchLink
        className="inline-flex min-h-11 shrink-0 select-none items-center justify-center gap-1.5 rounded-full bg-surface-container-low px-4 text-label-md font-semibold text-on-surface press-cta hover:bg-surface-container hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        href="/wishlist?share=1"
        onClick={onClose}
      >
        <ShareIcon aria-hidden="true" size={15} />
        <span>Share</span>
      </IntentPrefetchLink>
    </div>
  ) : (
    <IntentPrefetchLink
      className="inline-flex min-h-11 w-full select-none items-center justify-center rounded-full bg-primary px-5 text-label-md font-semibold text-white press-cta hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      href="/shop"
      onClick={onClose}
    >
      Explore all pieces
    </IntentPrefetchLink>
  );

  return (
    <BottomSheet
      className="sm:max-w-lg lg:max-w-md"
      contentClassName="touch-pan-y overscroll-y-contain"
      desktopVariant="side"
      footer={footer}
      isOpen={isOpen}
      onClose={onClose}
      subtitle={subtitle}
      title="Your Wishlist"
    >
      <WishlistPageShell inDrawer mode="mobile" onNavigate={onClose} />
    </BottomSheet>
  );
}
