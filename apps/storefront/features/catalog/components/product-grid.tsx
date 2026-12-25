import { createHash } from 'node:crypto';
import type { StorefrontDiscoveryCardDto } from '@maevelle/contracts';
import { ListingTracker } from '@/components/analytics/listing-tracker';
import {
  discoveryCardToListingItem,
  type ListingTrackingProps,
} from '@/lib/analytics/listing-contract';
import { ProductCard } from './product-card';
import { InlineTokenSkeleton, Skeleton } from '@/components/ui/skeleton';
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

/**
 * 1:1 metric-matched product card skeleton mirroring `ProductCard`'s exact
 * `aspect-[3/4]` image box, `mt-2.5` gap, `text-headline-sm leading-snug` title
 * line box, and `text-price-md` price line box.
 */
export function ProductGridSkeleton() {
  return (
    <div className={grid} aria-hidden="true">
      {Array.from({ length: 8 }, (_, index) => (
        <div className="flex min-w-0 flex-col" key={index}>
          <Skeleton className="aspect-[3/4] w-full animate-none rounded-xl" />
          <div className="mt-2.5 flex flex-col gap-0.5">
            <h3 className="font-headline-sm text-headline-sm font-semibold leading-snug text-on-surface">
              <InlineTokenSkeleton preset="title" widthClassName="w-[82%]" />
            </h3>
            <div className="mt-0.5 flex items-baseline">
              <span className="text-price-md font-semibold tabular-nums">
                <InlineTokenSkeleton preset="price" />
              </span>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
