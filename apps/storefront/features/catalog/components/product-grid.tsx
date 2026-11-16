import type { StorefrontDiscoveryCardDto } from '@maevelle/contracts';
import { ProductCard } from './product-card';
import { Skeleton } from '@/components/ui/skeleton';
import { WishlistMembershipHydrator } from '@/features/wishlist/wishlist-membership-hydrator';

const grid =
  'grid min-w-0 grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-5 md:grid-cols-3 lg:gap-y-8 xl:grid-cols-4';

export function ProductGrid({
  items,
  eagerFirstImage = true,
}: {
  readonly items: readonly StorefrontDiscoveryCardDto[];
  readonly eagerFirstImage?: boolean;
}) {
  return (
    <>
      <WishlistMembershipHydrator productIds={items.map((item) => item.id)} />
      <ul className={grid} aria-label="Products">
        {items.map((item, index) => (
          <li key={item.id} className="min-w-0">
            <ProductCard item={item} eagerImage={eagerFirstImage && index === 0} />
          </li>
        ))}
      </ul>
    </>
  );
}

export function ProductGridSkeleton() {
  return (
    <div className={grid} aria-hidden="true">
      {Array.from({ length: 8 }, (_, index) => (
        <div className="space-y-2" key={index}>
          <Skeleton className="aspect-[3/4] w-full animate-none rounded-xl" />
          <Skeleton variant="text" className="w-4/5 animate-none" />
          <Skeleton variant="text" className="w-2/5 animate-none" />
        </div>
      ))}
    </div>
  );
}
