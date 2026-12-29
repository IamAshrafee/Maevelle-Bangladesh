'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { ShopperPendingReviewItemDto } from '@maevelle/contracts';
import { IntentPrefetchLink } from '@/components/navigation/intent-prefetch-link';
import { Button } from '@/components/ui/button';
import { StarIcon, ShoppingBagIcon } from '@/components/ui/icons';
import { StorefrontImage } from '@/components/ui/storefront-image';
import { ACTION_TOAST_DURATION_MS, showStorefrontToast } from '@/components/ui/storefront-toast';
import { accountReadCache } from '../account-read-cache';
import { orderDetailHref } from '../account-routes';
import { formatOrderDate, isOrderSessionError } from '../orders/order-api';
import {
  buildReviewSubmitHref,
  listPendingReviews,
  requestShopperReviewAccess,
} from './shopper-review-api';

const PENDING_REVIEWS_CACHE_KEY = 'reviews:pending';

export function PendingReviewsCard({
  partition,
  recheck,
}: {
  readonly partition: string;
  readonly recheck: () => void;
}) {
  const router = useRouter();
  const [items, setItems] = useState<readonly ShopperPendingReviewItemDto[] | null>(() => {
    return (
      accountReadCache().read<readonly ShopperPendingReviewItemDto[]>(
        partition,
        PENDING_REVIEWS_CACHE_KEY,
      ) ?? null
    );
  });
  const [openingId, setOpeningId] = useState<string | null>(null);

  useEffect(() => {
    const cache = accountReadCache();
    cache.authorize(partition);
    const cached = cache.read<readonly ShopperPendingReviewItemDto[]>(
      partition,
      PENDING_REVIEWS_CACHE_KEY,
    );
    if (cached) {
      setItems(cached);
    }
    const abort = new AbortController();
    const ticket = cache.ticket();
    void listPendingReviews(partition, abort.signal, 3)
      .then((next) => {
        if (abort.signal.aborted) return;
        cache.write(partition, PENDING_REVIEWS_CACHE_KEY, next, ticket);
        setItems(next);
      })
      .catch((cause) => {
        if (abort.signal.aborted) return;
        if (isOrderSessionError(cause)) {
          setItems(null);
          recheck();
        }
      });
    return () => abort.abort();
  }, [partition, recheck]);

  async function handleWriteReview(orderLineId: string) {
    if (openingId) return;
    setOpeningId(orderLineId);
    try {
      const access = await requestShopperReviewAccess(partition, orderLineId);
      router.push(buildReviewSubmitHref(access));
    } catch (cause) {
      if (isOrderSessionError(cause)) {
        recheck();
        return;
      }
      showStorefrontToast({
        message:
          cause instanceof Error && cause.message
            ? cause.message
            : 'Could not open the review form right now. Please try again.',
        icon: 'alert',
        tone: 'danger',
        durationMs: ACTION_TOAST_DURATION_MS,
      });
    } finally {
      setOpeningId(null);
    }
  }

  if (!items || items.length === 0) return null;

  return (
    <section
      aria-labelledby="account-pending-reviews-heading"
      className="mt-4 min-w-0 rounded-2xl border border-border-subtle bg-surface-container-lowest p-5 sm:p-6"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <StarIcon aria-hidden="true" className="text-primary" size={18} />
          <h2
            id="account-pending-reviews-heading"
            className="font-serif text-headline-md font-semibold text-on-surface"
          >
            Awaiting your review
          </h2>
        </div>
        <span className="text-caption tabular-nums text-on-surface-variant">
          {items.length} {items.length === 1 ? 'piece delivered' : 'pieces delivered'}
        </span>
      </div>

      <ul className="divide-y divide-border-subtle">
        {items.map((item) => (
          <li
            key={item.orderLineId}
            className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="size-12 shrink-0 overflow-hidden rounded-xl border border-border-subtle bg-surface-container-low">
                {item.thumbnailUrl ? (
                  <StorefrontImage
                    alt={item.productTitle}
                    className="size-full object-cover"
                    height={48}
                    src={item.thumbnailUrl}
                    width={48}
                  />
                ) : (
                  <div className="flex size-full items-center justify-center text-on-surface-variant/60">
                    <ShoppingBagIcon size={16} />
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <p className="truncate text-body-sm font-medium text-on-surface">
                  {item.productTitle}
                </p>
                <p className="text-caption tabular-nums text-on-surface-variant">
                  {item.variantLabel ? `${item.variantLabel} · ` : ''}
                  <IntentPrefetchLink
                    href={orderDetailHref(item.orderId)}
                    className="underline decoration-border-strong underline-offset-4 hover:text-primary"
                  >
                    Order {item.displayReference ?? item.orderNumber}
                  </IntentPrefetchLink>
                  {' · '}
                  {formatOrderDate(item.deliveredAt ?? item.placedAt)}
                </p>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-9 shrink-0 rounded-full px-4"
              loading={openingId === item.orderLineId}
              disabled={Boolean(openingId)}
              onClick={() => void handleWriteReview(item.orderLineId)}
            >
              Write a review
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
