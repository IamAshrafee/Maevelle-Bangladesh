'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { showButtonBubble } from '@/components/commerce/fly-to-target';
import { QuantityStepper } from '@/components/commerce/quantity-stepper';
import { RollingNumber } from '@/components/motion/storefront-motion';
import { Button } from '@/components/ui/button';
import { cx } from '@/components/ui/classnames';
import { HeartIcon, ShoppingBagIcon } from '@/components/ui/icons';
import { StorefrontImage } from '@/components/ui/storefront-image';
import {
  ACTION_TOAST_DURATION_MS,
  dismissStorefrontToast,
  showStorefrontToast,
} from '@/components/ui/storefront-toast';
import { toggleWishlistItem, useWishlistItemState } from '@/features/wishlist/use-wishlist';
import { formatMoney, wholeQuantity } from '@/lib/format/money';
import { publicMediaPath } from '@/lib/media/url';
import { useIntentPrefetch } from '@/lib/navigation/intent-prefetch';
import { seedPdpPreview } from '@/lib/navigation/pdp-seed-store';
import { cartStore } from '../browser-runtime';
import { cartIssue } from '../errors';
import type { CartView } from '../types';
import { CartVariantEditor } from './cart-variant-editor';

const issueMessages = {
  INVALID_CONFIGURATION:
    'This selection has changed. Choose a current selection or remove the item.',
  UNAVAILABLE: 'This selection is currently unavailable.',
  INSUFFICIENT_CURRENT_STOCK: 'Reduce the quantity or choose another selection.',
  UNPRICED: 'A current price is unavailable for this selection.',
};

export function CartLine({
  cart,
  line,
  busy,
  onNavigate,
  focusId,
  hasCartIssue = false,
  onReviewIssue,
  layout = 'default',
  eagerImage = false,
}: {
  cart: CartView;
  line: CartView['lines'][number];
  busy: boolean;
  onNavigate?: () => void;
  fallbackFocusId?: string;
  focusId?: string;
  confirmationPlacement?: 'center' | 'bottom-sheet';
  hasCartIssue?: boolean;
  onReviewIssue?: () => void;
  layout?: 'default' | 'page' | 'sheet';
  eagerImage?: boolean;
}) {
  const [actionFailed, setActionFailed] = useState(false);
  const [editorExpanded, setEditorExpanded] = useState(false);
  const stepperRef = useRef<HTMLDivElement>(null);

  const issue = cart.commerceReview?.issues.find(
    (item) => 'lineId' in item && item.lineId === line.id,
  );
  const suggestedQuantity =
    issue && 'suggestedQuantity' in issue ? issue.suggestedQuantity : undefined;
  const code = issue?.code ?? line.availability;
  const quantity = wholeQuantity(line.quantity);
  const options = line.options.map(({ name, value }) => `${name}: ${value}`).join(' · ');
  const selection = options ? `${line.productTitle} (${options})` : line.productTitle;
  const url = line.productHandle ? `/products/${encodeURIComponent(line.productHandle)}` : null;
  const { schedulePrefetch, prefetchNow, cancelPrefetch } = useIntentPrefetch(url);
  const seedProduct = () => {
    if (!line.productHandle) return;
    seedPdpPreview({
      handle: line.productHandle,
      id: line.productId ?? undefined,
      title: line.productTitle,
      imageUrl: line.mediaAssetId ? publicMediaPath(line.mediaAssetId, 'card') : undefined,
      imageAlt: line.productTitle,
      price: line.unitPrice,
      originalPrice: line.compareAtUnitPrice,
      currency: cart.currency,
      variantLabel: options || undefined,
    });
  };
  const showVariantEditor = Boolean(url && (line.options.length > 0 || code !== 'AVAILABLE'));
  const hasLineIssue = code !== 'AVAILABLE' && code !== 'EMPTY_CART';
  const isPage = layout === 'page';
  const isSheet = layout === 'sheet';

  function removeWithUndo() {
    if (busy) return;
    setActionFailed(false);
    const snapshot = {
      lineId: line.id,
      variantId: line.variantId,
      quantity: Math.max(1, quantity),
      title: line.productTitle,
      ownerContext: cart.ownerContext,
      version: cart.version,
    };
    let toastRevision = 0;
    const scheduled = cartStore.removeItemOptimistic(
      snapshot.lineId,
      {
        ownerContext: snapshot.ownerContext,
        version: snapshot.version,
      },
      {
        onForceCommit: () => {
          if (toastRevision) dismissStorefrontToast(toastRevision);
        },
      },
    );
    if (!scheduled) {
      setActionFailed(true);
      return;
    }
    toastRevision = showStorefrontToast({
      message: `Removed “${snapshot.title}”`,
      icon: 'bag',
      durationMs: ACTION_TOAST_DURATION_MS,
      action: {
        label: 'Undo',
        ariaLabel: `Undo removing ${snapshot.title}`,
        onClick: async () => {
          // Fast zero-race path: cancel the deferred DELETE before it hits the network.
          if (cartStore.undoRemoveOptimistic(snapshot.lineId)) {
            return;
          }
          // Fallback only if DELETE already entered flight (e.g. triggered by tab hide/flush).
          try {
            await cartStore.addItem(snapshot.variantId, snapshot.quantity);
          } catch (error) {
            const parsed = cartIssue(error, Date.now(), true);
            showStorefrontToast({
              message: parsed.message,
              icon: 'alert',
              tone: 'danger',
              durationMs: ACTION_TOAST_DURATION_MS,
            });
          }
        },
      },
    });
  }

  function updateQuantity(next: number) {
    if (next <= 0) {
      removeWithUndo();
      return;
    }
    setActionFailed(false);
    const accepted = cartStore.queueQuantity(line.id, next);
    if (!accepted) {
      setActionFailed(true);
      showButtonBubble(stepperRef.current, "You're offline. Reconnect to update your bag.", {
        tone: 'danger',
      });
    }
  }

  const thumbnail = (
    <div
      className={cx(
        'flex aspect-[3/4] shrink-0 items-center justify-center overflow-hidden rounded-xl bg-surface-container-low text-outline',
        isSheet ? 'w-[4.5rem]' : 'w-20 sm:w-24',
      )}
    >
      {line.mediaAssetId ? (
        <StorefrontImage
          alt=""
          priority={eagerImage}
          className="size-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
          src={publicMediaPath(line.mediaAssetId, 'thumbnail')}
          width={isSheet ? 72 : 96}
          height={isSheet ? 96 : 128}
          fallback={<ShoppingBagIcon size={isSheet ? 20 : 22} />}
        />
      ) : (
        <ShoppingBagIcon size={isSheet ? 20 : 22} />
      )}
    </div>
  );

  return (
    <article
      id={focusId}
      tabIndex={focusId ? -1 : undefined}
      className={cx(
        'scroll-mt-36',
        isSheet ? 'space-y-2 py-3' : 'space-y-3 py-4 sm:py-5',
        isPage &&
          'lg:grid lg:grid-cols-[minmax(0,1fr)_9.5rem_7.5rem] lg:items-start lg:gap-x-4 lg:gap-y-2.5 lg:space-y-0',
      )}
    >
      <div
        className={cx(
          'flex min-w-0 items-start',
          isSheet ? 'gap-3' : 'gap-3 sm:gap-4',
          isPage && 'lg:col-start-1 lg:row-start-1',
        )}
      >
        {url ? (
          <Link
            aria-label={`View ${line.productTitle}`}
            className="group shrink-0 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            href={url}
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
            onClick={seedProduct}
            {...(onNavigate ? { onNavigate } : {})}
          >
            {thumbnail}
          </Link>
        ) : (
          thumbnail
        )}

        <div className="min-w-0 flex-1 space-y-0.5 break-words">
          <h3
            className={cx(
              'font-semibold leading-snug text-on-surface',
              isSheet ? 'line-clamp-2 text-body-md' : 'text-body-md sm:text-headline-sm',
            )}
          >
            {url ? (
              <Link
                className="underline-offset-4 transition-colors hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                href={url}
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
                onClick={seedProduct}
                {...(onNavigate ? { onNavigate } : {})}
              >
                {line.productTitle}
              </Link>
            ) : (
              line.productTitle
            )}
          </h3>
          {options && <p className="text-caption text-on-surface-variant">{options}</p>}
          <p className="text-caption tabular-nums text-on-surface-variant">
            {line.unitPrice === null ? (
              'Price unavailable'
            ) : (
              <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
                <span>{formatMoney(line.unitPrice, cart.currency)} each</span>
                {line.compareAtUnitPrice !== null &&
                  Number(line.compareAtUnitPrice) > Number(line.unitPrice) && (
                    <>
                      <span className="sr-only">Original price </span>
                      <span className="text-on-surface-variant/70 line-through">
                        {formatMoney(line.compareAtUnitPrice, cart.currency)}
                      </span>
                    </>
                  )}
              </span>
            )}
          </p>
          {line.unitPrice !== null && (
            <div className={cx('pt-0.5', isPage && 'lg:hidden')}>
              <LineAmount line={line} currency={cart.currency} />
            </div>
          )}
        </div>
      </div>

      {code !== 'AVAILABLE' && code !== 'EMPTY_CART' && (
        <p
          className={cx(
            'rounded-2xl bg-warning-subtle px-3.5 py-2.5 text-caption font-medium text-warning-foreground',
            isPage && 'lg:col-span-3',
          )}
        >
          {issueMessages[code]}
        </p>
      )}

      <div
        className={cx(
          'flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5',
          isPage && 'lg:col-start-2 lg:row-start-1 lg:flex-col lg:items-start',
        )}
      >
        {suggestedQuantity !== undefined && suggestedQuantity > 0 && (
          <Button
            className="rounded-full"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void updateQuantity(suggestedQuantity)}
          >
            Reduce quantity to {suggestedQuantity}
          </Button>
        )}
        {(suggestedQuantity === undefined || suggestedQuantity <= 0) &&
          (code === 'AVAILABLE' ||
            issue?.action === 'REDUCE_OR_REPLACE_OR_REMOVE' ||
            code === 'INSUFFICIENT_CURRENT_STOCK') && (
            <div className="inline-flex" ref={stepperRef}>
              <QuantityStepper
                allowRemoveAtMin
                label={`Quantity for ${selection}`}
                max={code === 'AVAILABLE' ? 99 : quantity}
                min={0}
                onChange={(next) => updateQuantity(next)}
                onRemove={() => removeWithUndo()}
                pending={busy}
                showLimitFeedback
                size={isSheet ? 'md' : 'lg'}
                value={quantity}
                variant="pill"
              />
            </div>
          )}
        <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
          {(isPage || hasLineIssue) && line.productId && line.productHandle && (
            <CartLineWishlistAction
              line={line}
              productId={line.productId}
              recoverLabel={hasLineIssue && !isPage ? 'Save for later' : undefined}
            />
          )}
          <Button
            className="rounded-full text-on-surface-variant hover:text-danger"
            size="sm"
            variant="ghost"
            aria-label={`Remove ${selection} from bag`}
            disabled={busy}
            onClick={() => removeWithUndo()}
          >
            Remove
          </Button>
        </div>
      </div>

      {isPage && (
        <div className="hidden min-w-0 pt-1 text-end lg:col-start-3 lg:row-start-1 lg:block">
          {line.unitPrice === null ? (
            <p className="text-caption text-on-surface-variant">Unavailable</p>
          ) : (
            <LineAmount line={line} currency={cart.currency} />
          )}
        </div>
      )}

      {actionFailed && hasCartIssue && onReviewIssue && (
        <p
          role="status"
          className={cx('text-caption text-on-surface-variant', isPage && 'lg:col-span-3')}
        >
          This item change could not be confirmed.{' '}
          <button
            type="button"
            className="min-h-9 cursor-pointer font-semibold text-primary underline underline-offset-4"
            onClick={onReviewIssue}
          >
            Review bag message
          </button>
        </p>
      )}

      {showVariantEditor && (
        <div
          className={cx(
            editorExpanded
              ? isPage && 'lg:col-span-3'
              : isPage
                ? 'pl-[5.75rem] sm:pl-[7rem] lg:col-span-1 lg:col-start-1'
                : isSheet
                  ? 'pl-[5.25rem]'
                  : '',
          )}
        >
          <CartVariantEditor
            cart={cart}
            line={line}
            busy={busy}
            hasCartIssue={hasCartIssue}
            onExpandedChange={setEditorExpanded}
            triggerClassName="min-h-8 rounded-full px-3 text-caption"
            {...(onReviewIssue ? { onReviewIssue } : {})}
          />
        </div>
      )}
    </article>
  );
}

function CartLineWishlistAction({
  line,
  productId,
  recoverLabel,
}: {
  line: CartView['lines'][number];
  productId: string;
  recoverLabel?: string | undefined;
}) {
  const { saved } = useWishlistItemState(productId);
  const isSaved = saved === true;

  function handleToggle() {
    const wasSaved = isSaved;
    const nowSaved = toggleWishlistItem(
      {
        id: productId,
        handle: line.productHandle,
        title: line.productTitle,
        subtitle: '',
        alt: line.productTitle,
        category: 'all',
        categoryLabel: '',
        imageUrl: line.mediaAssetId ? publicMediaPath(line.mediaAssetId, 'card') : '',
        inStock: line.availability === 'AVAILABLE',
        price: line.unitPrice ?? '0',
      },
      line.variantId,
    );

    if (nowSaved === wasSaved) {
      showStorefrontToast({
        message: "Couldn't update your Wishlist. Please try again.",
        icon: 'alert',
        tone: 'danger',
      });
      return;
    }

    showStorefrontToast({
      message: nowSaved
        ? `Saved “${line.productTitle}” to Wishlist`
        : `Removed “${line.productTitle}” from Wishlist`,
      icon: nowSaved ? 'heart' : 'heart-outline',
    });
  }

  return (
    <Button
      aria-label={
        isSaved
          ? `Saved ${line.productTitle} in Wishlist`
          : `Save ${line.productTitle} to Wishlist`
      }
      aria-pressed={isSaved}
      className={cx(
        'rounded-full',
        isSaved ? 'text-primary' : 'text-on-surface-variant hover:text-primary',
      )}
      onClick={handleToggle}
      size="sm"
      variant="ghost"
    >
      <HeartIcon aria-hidden="true" filled={isSaved} size={14} />
      <span>{isSaved ? 'Saved' : (recoverLabel ?? 'Save')}</span>
    </Button>
  );
}

function LineAmount({ line, currency }: { line: CartView['lines'][number]; currency: string }) {
  return (
    <div className="break-words text-body-sm tabular-nums">
      {Number(line.discount) > 0 ? (
        <>
          <p className="font-semibold text-on-surface">
            <RollingNumber
              minWidthClassName="min-w-[6ch]"
              numericValue={Number(line.net)}
              value={formatMoney(line.net, currency)}
            />{' '}
            <span className="text-caption font-normal text-on-surface-variant">after discount</span>
          </p>
          <p className="text-caption text-on-surface-variant">
            <span className="sr-only">Before discount: </span>
            <span className="line-through">
              <RollingNumber
                numericValue={Number(line.gross)}
                value={formatMoney(line.gross, currency)}
              />
            </span>
          </p>
        </>
      ) : (
        <p className="font-semibold text-on-surface">
          <span className="sr-only">Line total: </span>
          <RollingNumber
            minWidthClassName="min-w-[6ch]"
            numericValue={Number(line.gross)}
            value={formatMoney(line.gross, currency)}
          />
        </p>
      )}
    </div>
  );
}
