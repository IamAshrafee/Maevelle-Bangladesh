import { DelayedFallback } from '@/components/ui/delayed-loading';
import { WishlistLoading } from '@/features/wishlist/components/wishlist-loading';

export default function WishlistRouteLoading() {
  return (
    <DelayedFallback placeholderClassName="min-h-svh bg-surface">
      <main className="min-h-svh bg-surface">
        <WishlistLoading inDrawer={false} label="Loading your wishlist" />
      </main>
    </DelayedFallback>
  );
}
