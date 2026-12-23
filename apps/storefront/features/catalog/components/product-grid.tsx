import { createHash } from 'node:crypto';
import type { StorefrontDiscoveryCardDto } from '@maevelle/contracts';
import { ListingTracker } from '@/components/analytics/listing-tracker';
import {
  discoveryCardToListingItem,
  type ListingTrackingProps,
} from '@/lib/analytics/listing-contract';
import { ProductCard } from './product-card';
import { Skeleton } from '@/components/ui/skeleton';
import { WishlistMembershipHydrator } from '@/features/wishlist/wishlist-membership-hydrator';

const grid =
  'grid min-w-0 grid-cols-2 gap-x-2.5 gap-y-6 min-[390px]:gap-x-3 sm:gap-x-5 md:grid-cols-3 lg:gap-x-6 lg:gap-y-8 xl:grid-cols-4';

export function ProductGrid({
  items,
  eagerFirstImage = true,
  tracking,
}: {
  readonly items: readonly StorefrontDiscoveryCardDto[];
  readonly eagerFirstImage?: boolean;
  readonly tracking?: Omit<ListingTrackingProps, 'items'> & { readonly indexOffset?: number };
}) {
  const trackedItems = tracking
    ? items.map((item, index) =>
        discoveryCardToListingItem(item, (tracking.indexOffset ?? 0) + index),
      )
    : [];
  const viewKey =
    tracking &&
    createHash('sha256')
      .update(JSON.stringify([tracking.viewKey, trackedItems]))
      .digest('base64url');
  return (
    <>
      <WishlistMembershipHydrator productIds={items.map((item) => item.id)} />
      <ul id={tracking?.gridId} className={grid} aria-label="Products">
        {items.map((item, index) => (
          <li key={item.id} className="min-w-0">
            <ProductCard item={item} eagerImage={eagerFirstImage && index === 0} />
          </li>
        ))}
      </ul>
      {tracking && viewKey && trackedItems.length > 0 && (
        <ListingTracker
          gridId={tracking.gridId}
          listId={tracking.listId}
          listName={tracking.listName}
          viewKey={viewKey}
          items={trackedItems}
        />
      )}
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
