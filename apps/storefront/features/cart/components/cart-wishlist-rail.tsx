'use client';

import Link from 'next/link';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { Money } from '@/components/commerce/price';
import { HeartIcon } from '@/components/ui/icons';
import { StorefrontImage } from '@/components/ui/storefront-image';
import { useWishlistCatalog } from '@/features/wishlist/use-wishlist-catalog';
import { wishlistStore } from '@/features/wishlist/wishlist-store';
import { publicMediaPath } from '@/lib/media/url';
import { useIntentPrefetch } from '@/lib/navigation/intent-prefetch';
import { seedPdpPreview } from '@/lib/navigation/pdp-seed-store';
import { cartStore } from '../browser-runtime';
import type { CartView } from '../types';
import type { WishlistItem } from '@/features/wishlist/types';
import type { WishlistCatalogProduct } from '@/features/wishlist/components/wishlist-view-model';

const MAX_RAIL_ITEMS = 4;
const MAX_CANDIDATE_FETCH = 12;

function RailCard({
  entry,
  product,
  adding,
  cartLocked,
  onAddPreferred,
}: {
  readonly entry: WishlistItem;
  readonly product: WishlistCatalogProduct;
  readonly adding: boolean;
  readonly cartLocked: boolean;
  readonly onAddPreferred: (entryId: string, variantId: string) => void;
}) {
  const href = `/products/${product.handle}`;
  const image =
    product.imageUrl ??
    (product.primaryMediaAssetId
      ? publicMediaPath(product.primaryMediaAssetId, 'thumbnail')
      : entry.imageUrl || null);
  const { schedulePrefetch, prefetchNow, cancelPrefetch } = useIntentPrefetch(href);
  const canQuickAdd = Boolean(
    entry.preferredVariantId &&
      entry.preferredVariantAvailable !== false &&
      product.available,
  );

  const seedProduct = () => {
    seedPdpPreview({
      handle: product.handle,
      id: entry.id,
      title: product.title,
      imageUrl: image ?? undefined,
      imageAlt: product.title,
      price: product.price,
      currency: 'BDT',
      categoryName: product.categoryName ?? undefined,
    });
  };

  return (
    <article className="group flex min-w-0 flex-col gap-2 rounded-2xl border border-border-subtle bg-surface-container-lowest p-2.5 transition-colors duration-150 hover:border-border">
      <Link
        aria-label={`View ${product.title}`}
        className="relative block aspect-[3/4] w-full overflow-hidden rounded-xl bg-surface-container-low focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        href={href}
        prefetch={false}
        onClick={seedProduct}
        onFocus={() => prefetchNow()}
        onPointerDown={() => {
          prefetchNow();
          seedProduct();
        }}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') schedulePrefetch();
        }}
        onPointerLeave={cancelPrefetch}
      >
        {image ? (
          <StorefrontImage
            alt={product.title}
            className={
              product.available
                ? 'size-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100'
                : 'size-full object-cover opacity-70 transition-opacity duration-150'
            }
            fallbackLabel="Image unavailable"
            src={image}
          />
        ) : (
          <span className="flex size-full items-center justify-center px-2 text-center text-caption text-on-surface-variant">
            Image unavailable
          </span>
        )}
        {!product.available && (
          <span className="absolute left-1.5 top-1.5 rounded-full bg-warning-subtle px-2 py-0.5 text-[10px] font-semibold leading-tight text-warning-foreground">
            Out of stock
          </span>
        )}
      </Link>

      <div className="flex min-w-0 flex-1 flex-col justify-between gap-1.5 px-0.5">
        <div className="space-y-0.5">
          <Link
            className="line-clamp-2 text-caption font-medium leading-snug text-on-surface transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            href={href}
            prefetch={false}
            onClick={seedProduct}
            onFocus={() => prefetchNow()}
            onPointerDown={() => {
              prefetchNow();
              seedProduct();
            }}
            onPointerEnter={(event) => {
              if (event.pointerType === 'mouse') schedulePrefetch();
            }}
            onPointerLeave={cancelPrefetch}
          >
            {product.title}
          </Link>
          {product.price !== null && (
            <p className="text-caption font-semibold tabular-nums text-on-surface">
              <Money amount={product.price} />
            </p>
          )}
        </div>

        {canQuickAdd && entry.preferredVariantId ? (
          <button
            className="inline-flex min-h-8 w-full cursor-pointer items-center justify-center rounded-full bg-surface-container-low px-2.5 text-caption font-semibold text-on-surface transition-colors duration-150 hover:bg-primary hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-60"
            disabled={adding || cartLocked}
            onClick={() => onAddPreferred(entry.id, entry.preferredVariantId!)}
            type="button"
          >
            {adding ? 'Adding…' : 'Add to bag'}
          </button>
        ) : (
          <Link
            className="inline-flex min-h-8 w-full items-center justify-center rounded-full bg-surface-container-low px-2.5 text-caption font-semibold text-on-surface transition-colors duration-150 hover:bg-surface-container hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            href={href}
            prefetch={false}
            onClick={seedProduct}
            onPointerDown={seedProduct}
          >
            View piece
          </Link>
        )}
      </div>
    </article>
  );
}

export function CartWishlistRail({
  cart,
  disabled = false,
}: {
  readonly cart: CartView;
  readonly disabled?: boolean | undefined;
}) {
  // Narrow selectors avoid re-rendering on toast/filter/sync churn (#14).
  const items = useSyncExternalStore(
    wishlistStore.subscribe,
    () => wishlistStore.getSnapshot().items,
    () => wishlistStore.getServerSnapshot().items,
  );
  const mode = useSyncExternalStore(
    wishlistStore.subscribe,
    () => wishlistStore.getSnapshot().mode,
    () => wishlistStore.getServerSnapshot().mode,
  );
  const ownerGeneration = useSyncExternalStore(
    wishlistStore.subscribe,
    () => wishlistStore.getSnapshot().ownerGeneration,
    () => wishlistStore.getServerSnapshot().ownerGeneration,
  );
  const [addingId, setAddingId] = useState<string | null>(null);

  // Fetch a wider candidate window before slicing visible catalog matches (#4).
  const candidates = useMemo(() => {
    if (mode !== 'guest' && mode !== 'account') return [];
    const bagProductIds = new Set<string>();
    const bagHandles = new Set<string>();
    for (const line of cart.lines) {
      if (line.productId) bagProductIds.add(line.productId);
      if (line.productHandle) bagHandles.add(line.productHandle);
    }
    return items
      .filter(
        (entry) =>
          !bagProductIds.has(entry.id) &&
          (!entry.handle || !bagHandles.has(entry.handle)),
      )
      .slice(0, MAX_CANDIDATE_FETCH);
  }, [cart.lines, items, mode]);

  const candidateIds = useMemo(() => candidates.map((entry) => entry.id), [candidates]);
  const { catalog, loadingCatalog, loadError } = useWishlistCatalog(
    candidateIds,
    ownerGeneration,
  );

  if (mode !== 'guest' && mode !== 'account') return null;
  if (candidates.length === 0 || loadingCatalog || loadError) return null;

  const visible = candidates
    .flatMap((entry) => {
      const product = catalog.get(entry.id);
      return product ? [{ entry, product }] : [];
    })
    .slice(0, MAX_RAIL_ITEMS);
  if (visible.length === 0) return null;

  const handleAddPreferred = (entryId: string, variantId: string) => {
    if (disabled) return;
    setAddingId(entryId);
    void cartStore
      .addItemOptimistic(variantId, 1)
      .catch(() => undefined)
      .finally(() => {
        setAddingId((current) => (current === entryId ? null : current));
      });
  };

  return (
    <section
      aria-labelledby="cart-wishlist-rail-heading"
      className="space-y-3 pt-4"
    >
      <div className="flex items-baseline justify-between gap-3 px-1">
        <h2
          id="cart-wishlist-rail-heading"
          className="inline-flex items-center gap-1.5 font-serif text-lg font-semibold text-on-surface"
        >
          <HeartIcon aria-hidden="true" className="text-primary" size={16} />
          <span>From your wishlist</span>
        </h2>
        <Link
          className="shrink-0 text-caption font-semibold text-primary underline decoration-border-strong underline-offset-4 transition-colors hover:text-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          href="/wishlist"
        >
          View all
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {visible.map(({ entry, product }) => (
          <RailCard
            adding={addingId === entry.id}
            cartLocked={disabled}
            entry={entry}
            key={entry.id}
            onAddPreferred={handleAddPreferred}
            product={product}
          />
        ))}
      </div>
    </section>
  );
}
