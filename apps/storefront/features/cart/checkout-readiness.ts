import type { CartView } from './types';

export function firstProblemLineIndex(cart: CartView | null): number {
  if (!cart) return -1;
  for (const issue of cart.commerceReview?.issues ?? []) {
    if (!('lineId' in issue)) continue;
    const index = cart.lines.findIndex((line) => line.id === issue.lineId);
    if (index >= 0) return index;
  }
  return cart.lines.findIndex((line) => line.availability !== 'AVAILABLE');
}

export function cartCheckoutBlocker(input: {
  cart: CartView;
  busy: boolean;
  refreshing: boolean;
  hasIssue: boolean;
  checkoutPending: boolean;
  /** True when only local optimistic quantity/removal updates are pending (Checkout flushes them). */
  optimisticOnly?: boolean | undefined;
}): string | undefined {
  if (input.checkoutPending) return 'Preparing checkout…';
  if (input.busy && !input.optimisticOnly)
    return input.refreshing
      ? 'Checking your bag before checkout…'
      : 'Please wait while your bag is updated.';
  if (input.hasIssue) return 'Check the bag message before checkout.';
  if (!input.cart.commerceReview) return 'Your bag needs to be checked before checkout.';
  if (!input.cart.commerceReview.merchandiseReady && !input.optimisticOnly)
    return 'Review the affected items before checkout.';
  return undefined;
}
