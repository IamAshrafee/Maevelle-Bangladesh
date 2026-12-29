'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ShopperProductPurchaseContextDto } from '@maevelle/contracts';
import { CheckIcon, StarIcon } from '@/components/ui/icons';
import { ACTION_TOAST_DURATION_MS, showStorefrontToast } from '@/components/ui/storefront-toast';
import { accountReadCache } from '@/features/account/account-read-cache';
import { orderDetailHref } from '@/features/account/account-routes';
import { formatOrderDate, isOrderSessionError } from '@/features/account/orders/order-api';
import {
  buildReviewSubmitHref,
  getProductPurchaseContext,
  requestShopperReviewAccess,
  reviewModerationLabel,
} from '@/features/account/reviews/shopper-review-api';
import { useShopperAuthority } from '@/lib/auth/use-shopper-authority';

/**
 * Non-blocking client island displaying prior purchase & review state on PDP.
 * Returns null for guests, unpurchased products, or loading states (zero CLS impact on hero).
 */
export function PdpPurchaseBadge({ productId }: { readonly productId: string }) {
  const router = useRouter();
  const { scope, check } = useShopperAuthority();
  const partition = scope.status === 'account' ? scope.partition : null;
  const cacheKey = `pdp-purchase:${productId}`;
  const cacheVersion = useSyncExternalStore(
    (onChange) => accountReadCache().subscribe(onChange),
    () => accountReadCache().getVersion(),
    () => 0,
  );
  const [fetched, setFetched] = useState<{
    partition: string;
    productId: string;
    version: number;
    context: ShopperProductPurchaseContextDto;
  } | null>(null);
  const [openingReview, setOpeningReview] = useState(false);

  const cached = partition
    ? accountReadCache().read<ShopperProductPurchaseContextDto>(partition, cacheKey)
    : undefined;
  const context =
    !partition
      ? null
      : cached !== undefined
        ? cached
        : fetched?.partition === partition &&
            fetched.productId === productId &&
            fetched.version === cacheVersion
          ? fetched.context
          : null;

  useEffect(() => {
    if (!partition) {
      setFetched(null);
      return;
    }
    if (cached !== undefined) return;
    const cache = accountReadCache();
    cache.authorize(partition);
    const abort = new AbortController();
    const ticket = cache.ticket();
    void getProductPurchaseContext(partition, productId, abort.signal)
      .then((next) => {
        if (abort.signal.aborted) return;
        cache.write(partition, cacheKey, next, ticket);
        setFetched({ partition, productId, version: cache.getVersion(), context: next });
      })
      .catch((cause) => {
        if (abort.signal.aborted) return;
        if (isOrderSessionError(cause)) {
          setFetched(null);
          void check();
        }
      });
    return () => abort.abort();
  }, [cacheKey, cacheVersion, cached, check, partition, productId]);

  if (!partition || !context || !context.hasPurchased || !context.latestOrder) {
    return null;
  }

  const { latestOrder, canReview, existingReviewId, reviewStatus } = context;
  const orderLineId = latestOrder.orderLineId;

  async function handleWriteReview() {
    if (!partition || openingReview) return;
    setOpeningReview(true);
    try {
      const access = await requestShopperReviewAccess(partition, orderLineId);
      router.push(buildReviewSubmitHref(access));
    } catch (cause) {
      setOpeningReview(false);
      if (isOrderSessionError(cause)) {
        void check();
        return;
      }
      showStorefrontToast({
        message:
          cause instanceof Error && cause.message
            ? cause.message
            : 'Could not open the review form right now.',
        icon: 'alert',
        tone: 'danger',
        durationMs: ACTION_TOAST_DURATION_MS,
      });
    }
  }

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-subtle bg-surface-container-low/70 px-3.5 py-2.5 text-caption text-on-surface"
    >
      <div className="flex min-w-0 items-center gap-2">
        <span
          aria-hidden="true"
          className="flex size-5 shrink-0 items-center justify-center rounded-full bg-success-subtle text-success"
        >
          <CheckIcon size={12} strokeWidth="2.75" />
        </span>
        <span className="truncate">
          You ordered this on{' '}
          <span className="font-semibold tabular-nums">
            {formatOrderDate(latestOrder.placedAt)}
          </span>
        </span>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <Link
          href={orderDetailHref(latestOrder.id)}
          className="font-semibold text-primary underline decoration-primary/40 underline-offset-4 transition-colors hover:text-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          View order
        </Link>
        {canReview ? (
          <button
            type="button"
            disabled={openingReview}
            onClick={() => void handleWriteReview()}
            className="inline-flex cursor-pointer items-center gap-1 font-semibold text-primary underline decoration-primary/40 underline-offset-4 transition-colors hover:text-primary-hover disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            <StarIcon aria-hidden="true" size={12} />
            <span>{openingReview ? 'Opening…' : 'Write a review'}</span>
          </button>
        ) : existingReviewId ? (
          <span className="text-on-surface-variant">{reviewModerationLabel(reviewStatus)}</span>
        ) : null}
      </div>
    </div>
  );
}
