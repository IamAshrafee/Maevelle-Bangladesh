'use client';

import Link from 'next/link';

import type { CartView } from '../types';
import { CartCoupons } from './cart-coupons';
import { MerchandiseTotals } from './merchandise-totals';
import { CartPricingNote } from './cart-pricing-note';
import { CartCheckout } from './cart-checkout';

export function CartSummary({
  cart,
  busy,
  refreshing,
  hasIssue,
  onReviewIssue,
  firstIssueId,
}: {
  cart: CartView;
  busy: boolean;
  refreshing: boolean;
  hasIssue: boolean;
  onReviewIssue: () => void;
  firstIssueId?: string | undefined;
}) {
  return (
    <aside
      id="bag-summary"
      tabIndex={-1}
      className="min-w-0 scroll-mt-36 space-y-4 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 sm:p-6 [@media(min-width:64rem)_and_(min-height:44rem)]:sticky [@media(min-width:64rem)_and_(min-height:44rem)]:top-36 [@media(min-width:64rem)_and_(min-height:44rem)]:max-h-[calc(100dvh-10rem)] [@media(min-width:64rem)_and_(min-height:44rem)]:overflow-y-auto"
      aria-label="Merchandise summary"
    >
      <h2 className="font-serif text-xl font-semibold">Merchandise summary</h2>
      <MerchandiseTotals cart={cart} />
      <div
        id="cart-coupons"
        tabIndex={-1}
        className="scroll-mt-24 border-t border-border-subtle pt-4"
      >
        <CartCoupons cart={cart} busy={busy} onReviewIssue={onReviewIssue} />
      </div>
      <div className="space-y-1 border-t border-border-subtle pt-3 text-sm text-on-surface-variant">
        <CartPricingNote />
        {cart.lines.length > 0 ? (
          <CartCheckout
            cart={cart}
            busy={busy}
            refreshing={refreshing}
            hasIssue={hasIssue}
            onReviewIssue={onReviewIssue}
            firstIssueId={firstIssueId}
          />
        ) : (
          <div className="space-y-2">
            <p>Add an item to your bag to continue to checkout.</p>
            <Link
              href="/shop"
              className="inline-flex min-h-12 items-center font-semibold text-primary underline underline-offset-4"
            >
              Continue shopping
            </Link>
          </div>
        )}
      </div>
    </aside>
  );
}
