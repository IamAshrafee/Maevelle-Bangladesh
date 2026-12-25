'use client';

import { createContext, useContext, type ReactNode } from 'react';
import {
  CheckoutEntry,
  useCheckoutEntryController,
  type CheckoutEntryController,
} from '@/features/checkout/components/checkout-entry';
import { cartStore } from '../browser-runtime';
import { cartCheckoutBlocker } from '../checkout-readiness';
import type { CartView } from '../types';

const CartCheckoutContext = createContext<CheckoutEntryController | null>(null);

/** Shares one checkout availability & pending/error controller across desktop and mobile triggers. */
export function CartCheckoutScope({ children }: { children: ReactNode }) {
  const controller = useCheckoutEntryController();
  return <CartCheckoutContext.Provider value={controller}>{children}</CartCheckoutContext.Provider>;
}

/** Optional compact inline notice for the mobile sticky Checkout bar when checkout needs attention. */
export function CartCheckoutMobileNotice({ onReviewIssue }: { onReviewIssue: () => void }) {
  const controller = useContext(CartCheckoutContext);
  if (!controller) return null;
  if (controller.loading) return null;
  const text = controller.availabilityError
    ? 'We could not check checkout availability.'
    : !controller.available
      ? 'Checkout is temporarily unavailable. Your bag is saved.'
      : controller.message;
  if (!text) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-warning-foreground">
      <span role="status" className="min-w-0 flex-1">
        {text}
      </span>
      {controller.availabilityError && (
        <button
          className="shrink-0 cursor-pointer font-semibold text-primary underline underline-offset-4"
          onClick={controller.retryAvailability}
          type="button"
        >
          Try again
        </button>
      )}
      {controller.needsBagReview && (
        <button
          className="shrink-0 cursor-pointer font-semibold text-primary underline underline-offset-4"
          onClick={onReviewIssue}
          type="button"
        >
          Review
        </button>
      )}
    </div>
  );
}

export function CartCheckout({
  cart,
  busy,
  optimisticOnly = false,
  refreshing,
  hasIssue,
  onReviewIssue,
  firstIssueId,
  checkoutPending = false,
  compact = false,
  onContinue,
  onPendingChange,
  getContinuationGuard,
}: {
  cart: CartView;
  busy: boolean;
  optimisticOnly?: boolean;
  refreshing: boolean;
  hasIssue: boolean;
  onReviewIssue: () => void;
  firstIssueId?: string | undefined;
  checkoutPending?: boolean;
  compact?: boolean;
  onContinue?: () => void;
  onPendingChange?: (pending: boolean) => void;
  getContinuationGuard?: () => () => boolean;
}) {
  const sharedController = useContext(CartCheckoutContext);
  const reason = cartCheckoutBlocker({
    cart,
    busy,
    optimisticOnly,
    refreshing,
    hasIssue,
    checkoutPending,
  });
  return (
    <div className={compact ? 'shrink-0' : 'space-y-1'}>
      <CheckoutEntry
        compact={compact}
        controller={sharedController}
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
      {!compact && !busy && !checkoutPending && hasIssue && (
        <button
          type="button"
          className="min-h-10 cursor-pointer text-caption font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          onClick={onReviewIssue}
        >
          Review bag message
        </button>
      )}
      {!compact &&
        !busy &&
        !checkoutPending &&
        !hasIssue &&
        !cart.commerceReview?.merchandiseReady &&
        (firstIssueId ? (
          <button
            type="button"
            className="min-h-10 cursor-pointer text-caption font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            onClick={() => document.getElementById(firstIssueId)?.focus()}
          >
            Review affected item
          </button>
        ) : (
          <button
            type="button"
            className="min-h-10 cursor-pointer text-caption font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            onClick={() => void cartStore.reconcile().catch(() => undefined)}
          >
            Check bag again
          </button>
        ))}
    </div>
  );
}
