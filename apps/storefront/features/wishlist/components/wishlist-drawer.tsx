'use client';

import dynamic from 'next/dynamic';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { useWishlist } from '@/features/wishlist/use-wishlist';
import { WishlistLoading } from './wishlist-loading';
const WishlistPageShell = dynamic(
  () => import('./wishlist-page-shell').then((module) => module.WishlistPageShell),
  {
    ssr: false,
    loading: () => <WishlistLoading inDrawer label="Loading your wishlist" />,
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
