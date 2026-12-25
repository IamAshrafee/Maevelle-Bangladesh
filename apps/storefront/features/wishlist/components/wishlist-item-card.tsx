'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Money } from '@/components/commerce/price';
import { IconButton } from '@/components/ui/icon-button';
import { TrashIcon } from '@/components/ui/icons';
import { InlineTokenSkeleton } from '@/components/ui/inline-token-skeleton';
import { StorefrontImage } from '@/components/ui/storefront-image';
import { catalogQuietLinkStyle } from '@/features/catalog/components/listing-layout';
import { publicMediaPath } from '@/lib/media/url';
import { useIntentPrefetch } from '@/lib/navigation/intent-prefetch';
import { seedPdpPreview } from '@/lib/navigation/pdp-seed-store';
import type { WishlistDisplayItem } from './wishlist-view-model';

export interface WishlistItemCardProps {
  item: WishlistDisplayItem;
  onRemove: (item: WishlistDisplayItem) => void;
  pending: boolean;
  validating?: boolean | undefined;
  bagActions?: ReactNode;
  variant?: 'mobile' | 'desktop' | 'sheet';
  onNavigate?: (() => void) | undefined;
}

export function WishlistItemCard({
  item,
  onRemove,
  pending,
  validating = false,
  bagActions,
  variant = 'mobile',
  onNavigate,
}: WishlistItemCardProps) {
  const { entry, product } = item;
  const isSheet = variant === 'sheet';
  const isPendingSeed = !product && validating;
  const title = product?.title ?? (isPendingSeed ? entry.title : 'Product unavailable');
  const image =
    product?.imageUrl ??
    (product?.primaryMediaAssetId
      ? publicMediaPath(product.primaryMediaAssetId, isSheet ? 'thumbnail' : 'card')
      : isPendingSeed
        ? (entry.imageUrl || null)
        : null);
  const productHref = product?.handle
    ? `/products/${product.handle}`
    : isPendingSeed && entry.handle
      ? `/products/${entry.handle}`
      : null;
  const displayPrice = product?.price ?? (isPendingSeed ? (entry.price ?? null) : null);
  const { schedulePrefetch, prefetchNow, cancelPrefetch } = useIntentPrefetch(productHref);
  const seedProduct = () => {
    const targetHandle = product?.handle ?? (isPendingSeed ? entry.handle : null);
    if (!targetHandle) return;
    seedPdpPreview({
      handle: targetHandle,
      id: entry.id,
      title,
      imageUrl: image ?? undefined,
      imageAlt: title,
      price: displayPrice,
      currency: 'BDT',
      categoryName: product?.categoryName ?? undefined,
    });
  };

  const artwork = image ? (
    <StorefrontImage
      alt={title}
      className="size-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
      src={image}
      fallbackLabel="Image unavailable"
    />
  ) : (
    <span className="flex size-full items-center justify-center px-2 text-center text-label-sm text-on-surface-variant">
      Image unavailable
    </span>
  );

  const statusTone = isPendingSeed
    ? 'bg-surface-container-low text-on-surface-variant'
    : !product
      ? 'bg-surface-container-high text-on-surface-variant'
      : product.available
        ? 'bg-success-subtle text-success-foreground'
        : 'bg-warning-subtle text-warning-foreground';

  const statusLabel = isPendingSeed ? (
    <InlineTokenSkeleton preset="price-sm" srLabel="Checking availability" />
  ) : !product ? (
    'Unavailable'
  ) : product.available ? (
    'Available'
  ) : (
    'Out of stock'
  );

  return (
    <article
      aria-label={title}
      data-scroll-anchor={`wishlist:${entry.id}`}
      className={`group flex min-w-0 rounded-2xl border border-border-subtle bg-surface-container-lowest press-card hover:border-border ${
        isSheet
          ? 'gap-3 p-2.5'
          : variant === 'desktop'
            ? 'gap-3.5 p-3 sm:gap-5 sm:p-4'
            : 'gap-3.5 p-3'
      }`}
    >
      <div
        className={`relative aspect-[3/4] shrink-0 overflow-hidden rounded-xl bg-surface-container-low ${
          isSheet ? 'w-20' : variant === 'desktop' ? 'w-28 sm:w-32' : 'w-24 sm:w-28'
        }`}
        data-press-media=""
      >
        {productHref ? (
          <Link
            aria-label={`View ${title}`}
            className="block size-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            href={productHref}
            prefetch={false}
            onPointerEnter={(event) => {
              if (event.pointerType === 'mouse') schedulePrefetch();
            }}
            onPointerLeave={cancelPrefetch}
            onPointerDown={() => {
              prefetchNow();
              seedProduct();
            }}
            onFocus={() => prefetchNow()}
            onClick={() => {
              seedProduct();
              onNavigate?.();
            }}
          >
            {artwork}
          </Link>
        ) : (
          artwork
        )}
      </div>

      <div
        className={`flex min-w-0 flex-1 flex-col ${isSheet ? 'justify-center gap-1' : 'justify-between gap-2.5'}`}
      >
        <div className={isSheet ? 'space-y-1' : 'space-y-1'}>
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pt-0.5">
              <span
                className={`inline-flex items-center rounded-full py-0.5 text-[10px] font-semibold leading-tight ${
                  isSheet ? 'px-2' : 'min-h-5 px-2.5 text-[11px]'
                } ${statusTone}`}
              >
                {statusLabel}
              </span>
              {!isSheet && product?.categoryName ? (
                <span className="truncate text-label-sm font-medium text-on-surface-variant">
                  {product.categoryName}
                </span>
              ) : null}
            </div>
            <IconButton
              aria-label={`Remove ${title} from Wishlist`}
              className="-mr-1.5 -mt-1.5 shrink-0 text-on-surface-variant hover:text-danger"
              disabled={pending}
              onClick={() => onRemove(item)}
              size="sm"
              variant="ghost"
            >
              <TrashIcon size={isSheet ? 16 : 17} />
            </IconButton>
          </div>

          <h2
            className={`${
              isSheet ? 'line-clamp-2 text-body-md' : 'text-headline-sm'
            } font-semibold leading-snug text-on-surface wrap-anywhere`}
          >
            {productHref ? (
              <Link
                className="transition-colors duration-150 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                href={productHref}
                prefetch={false}
                onPointerEnter={(event) => {
                  if (event.pointerType === 'mouse') schedulePrefetch();
                }}
                onPointerLeave={cancelPrefetch}
                onPointerDown={() => {
                  prefetchNow();
                  seedProduct();
                }}
                onFocus={() => prefetchNow()}
                onClick={() => {
                  seedProduct();
                  onNavigate?.();
                }}
              >
                {title}
              </Link>
            ) : (
              title
            )}
          </h2>

          {!isSheet && product?.description ? (
            <p className="line-clamp-2 text-body-sm text-on-surface-variant">
              {product.description}
            </p>
          ) : null}

          {!product && !isPendingSeed ? (
            <p className="text-caption text-on-surface-variant">
              This piece is no longer public.
            </p>
          ) : null}

          <div className="pt-0.5">
            <p
              className={`${
                isSheet ? 'text-body-md' : 'text-price-md'
              } font-semibold tabular-nums text-on-surface`}
            >
              {displayPrice !== null ? (
                <Money amount={displayPrice} />
              ) : isPendingSeed ? (
                <InlineTokenSkeleton preset="price" srLabel="Checking live price" />
              ) : (
                'Price unavailable'
              )}
            </p>
            {entry.preferredVariantId ? (
              <p className="mt-0.5 text-caption text-on-surface-variant">
                {entry.preferredVariantAvailable === false
                  ? 'Saved option unavailable · review on product page'
                  : 'Preferred option saved'}
              </p>
            ) : null}
          </div>
        </div>

        {!isSheet && (bagActions || productHref) && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-border-subtle pt-2.5">
            <div className="min-w-0">{bagActions}</div>
            {productHref ? (
              <Link
                className={catalogQuietLinkStyle}
                href={productHref}
                prefetch={false}
                onPointerEnter={(event) => {
                  if (event.pointerType === 'mouse') schedulePrefetch();
                }}
                onPointerLeave={cancelPrefetch}
                onPointerDown={() => {
                  prefetchNow();
                  seedProduct();
                }}
                onFocus={() => prefetchNow()}
                onClick={() => {
                  seedProduct();
                  onNavigate?.();
                }}
              >
                View piece
              </Link>
            ) : null}
          </div>
        )}
      </div>
    </article>
  );
}
