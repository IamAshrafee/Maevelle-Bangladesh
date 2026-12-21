'use client';

import { CheckoutEntry } from '@/features/checkout/components/checkout-entry';
import { cartStore } from '../browser-runtime';
import { cartCheckoutBlocker } from '../checkout-readiness';
import type { CartView } from '../types';

export function CartCheckout({
  cart,
  busy,
  refreshing,
  hasIssue,
  onReviewIssue,
  firstIssueId,
  checkoutPending = false,
  onContinue,
  onPendingChange,
  getContinuationGuard,
}: {
  cart: CartView;
  busy: boolean;
  refreshing: boolean;
  hasIssue: boolean;
  onReviewIssue: () => void;
  firstIssueId?: string | undefined;
  checkoutPending?: boolean;
  onContinue?: () => void;
  onPendingChange?: (pending: boolean) => void;
  getContinuationGuard?: () => () => boolean;
}) {
  const reason = cartCheckoutBlocker({ cart, busy, refreshing, hasIssue, checkoutPending });
  return (
    <div className="space-y-1">
      <CheckoutEntry
        label="Checkout"
        disabled={Boolean(reason)}
        disabledReason={reason}
        source={{ kind: 'CART', cartId: cart.id, cartRevision: cart.intentRevision }}
        handles={Object.fromEntries(
          cart.lines
            .filter((line) => line.productHandle)
            .map((line) => [line.variantId, line.productHandle]),
        )}
        {...(onContinue ? { onContinue } : {})}
        {...(onPendingChange ? { onPendingChange } : {})}
        {...(getContinuationGuard ? { getContinuationGuard } : {})}
      />
      {!busy && !checkoutPending && hasIssue && (
        <button
          type="button"
          className="min-h-11 font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          onClick={onReviewIssue}
        >
          Review bag message
        </button>
      )}
      {!busy &&
        !checkoutPending &&
        !hasIssue &&
        !cart.commerceReview?.merchandiseReady &&
        (firstIssueId ? (
          <button
            type="button"
            className="min-h-11 font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            onClick={() => document.getElementById(firstIssueId)?.focus()}
          >
            Review affected item
          </button>
        ) : (
          <button
            type="button"
            className="min-h-11 font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            onClick={() => void cartStore.reconcile().catch(() => undefined)}
          >
            Check bag again
          </button>
        ))}
    </div>
  );
}
