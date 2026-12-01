'use client';

import dynamic from 'next/dynamic';
import { Spinner } from '@/components/ui/spinner';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { useWishlist } from '@/features/wishlist/use-wishlist';
const WishlistPageShell = dynamic(
  () => import('./wishlist-page-shell').then((module) => module.WishlistPageShell),
  {
    ssr: false,
    loading: () => (
      <div className="flex min-h-40 items-center justify-center">
        <Spinner label="Loading your Wishlist" variant="primary" />
      </div>
    ),
  },
);

export function WishlistDrawer({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { count, mode } = useWishlist();

  const subtitle =
    mode === 'resolving' || mode === 'expired' ? (
      'Your private saved collection'
    ) : (
      <>
        <span className="font-mono tabular-nums">{count}</span> {count === 1 ? 'piece' : 'pieces'}{' '}
        saved
      </>
    );

  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} subtitle={subtitle} title="Your Wishlist">
      <WishlistPageShell inDrawer mode="mobile" onNavigate={onClose} />
    </BottomSheet>
  );
}
