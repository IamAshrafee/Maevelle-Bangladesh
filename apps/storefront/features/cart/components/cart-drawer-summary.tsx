'use client';

import { ChevronDownIcon } from '@/components/ui/icons';
import type { CartView } from '../types';
import { CartCoupons } from './cart-coupons';
import { CartPricingNote } from './cart-pricing-note';
import { MerchandiseTotals } from './merchandise-totals';

/**
 * Collapsible breakdown & coupon disclosure placed inside the scrollable sheet body
 * so opening the mobile keyboard for coupon entry never expands the pinned footer.
 */
export function CartDrawerSummary({
  cart,
  busy,
  onReviewIssue,
}: {
  cart: CartView;
  busy: boolean;
  onReviewIssue: () => void;
}) {
  return (
    <details className="group rounded-2xl bg-surface-container-low/75">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 text-body-sm font-semibold text-on-surface transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
        <span>Order summary &amp; coupons</span>
        <ChevronDownIcon
          aria-hidden="true"
          className="shrink-0 text-on-surface-variant transition-transform duration-150 motion-reduce:transition-none group-open:rotate-180"
          size={16}
        />
      </summary>
      <div className="space-y-4 border-t border-border-subtle/80 px-4 py-3.5">
        <MerchandiseTotals cart={cart} />
        <CartCoupons cart={cart} busy={busy} onReviewIssue={onReviewIssue} />
        <CartPricingNote />
      </div>
    </details>
  );
}
