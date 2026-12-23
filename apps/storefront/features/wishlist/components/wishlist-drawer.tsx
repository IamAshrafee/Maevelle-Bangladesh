'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePendingFlightCount } from '@/components/commerce/fly-to-target';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { ShareIcon } from '@/components/ui/icons';
import { formatPieceCount } from '@/features/catalog/components/listing-layout';
import { useWishlistSummary } from '@/features/wishlist/use-wishlist';
import { WishlistLoading } from './wishlist-loading';

const WishlistPageShell = dynamic(
  () => import('./wishlist-page-shell').then((module) => module.WishlistPageShell),
  {
    ssr: false,
    loading: () => <WishlistLoading inDrawer label="Loading your wishlist" />,
  },
);

export function WishlistDrawer({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { count, mode } = useWishlistSummary();
  const pendingWishlistArrivals = usePendingFlightCount('wishlist');

  const isUnavailable = mode === 'resolving' || mode === 'expired';
  const displayCount = isUnavailable ? undefined : Math.max(0, count - pendingWishlistArrivals);

  const subtitle = isUnavailable ? (
    'Your private saved collection'
  ) : (
    <span className="tabular-nums">{formatPieceCount(displayCount ?? 0)} saved</span>
  );

  const footer =
    isUnavailable ? undefined : displayCount && displayCount > 0 ? (
      <div className="flex items-center gap-2.5">
        <Link
          className="inline-flex min-h-11 flex-1 items-center justify-center rounded-full bg-primary px-5 text-label-md font-semibold text-white transition-[background-color,transform] duration-150 ease-maevelle hover:bg-primary-hover active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          href="/wishlist"
          onClick={onClose}
          prefetch={false}
        >
          Open full Wishlist
        </Link>
        <Link
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-full bg-surface-container-low px-4 text-label-md font-semibold text-on-surface transition-[background-color,color,transform] duration-150 ease-maevelle hover:bg-surface-container hover:text-primary active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          href="/wishlist?share=1"
          onClick={onClose}
          prefetch={false}
        >
          <ShareIcon aria-hidden="true" size={15} />
          <span>Share</span>
        </Link>
      </div>
    ) : (
      <Link
        className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-primary px-5 text-label-md font-semibold text-white transition-[background-color,transform] duration-150 ease-maevelle hover:bg-primary-hover active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        href="/shop"
        onClick={onClose}
        prefetch={false}
      >
        Explore all pieces
      </Link>
    );

  return (
    <BottomSheet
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
