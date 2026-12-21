'use client';

import { formatMoney } from '@/lib/format/money';
import type { CartView } from '../types';
import { CartCoupons } from './cart-coupons';
import { MerchandiseTotals } from './merchandise-totals';
import { CartPricingNote } from './cart-pricing-note';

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
    <details className="group rounded-lg border border-border-subtle">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
        <span>
          Summary &amp; coupons{' '}
          <span
            aria-hidden="true"
            className="inline-block transition-transform duration-150 motion-reduce:transition-none group-open:rotate-180"
          >
            ⌄
          </span>
        </span>
        <span className="text-right tabular-nums">
          <span className="block text-xs font-normal text-on-surface-variant">
            Merchandise total
          </span>
          {formatMoney(cart.merchandiseNet, cart.currency)}
        </span>
      </summary>
      <div className="space-y-4 border-t border-border-subtle px-3 py-3">
        <MerchandiseTotals cart={cart} />
        <CartPricingNote />
        <CartCoupons cart={cart} busy={busy} onReviewIssue={onReviewIssue} />
      </div>
    </details>
  );
}
