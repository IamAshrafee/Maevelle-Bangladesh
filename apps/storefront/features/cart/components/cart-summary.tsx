'use client';

import Link from 'next/link';
import type { CartView } from '../types';
import { CartCheckout } from './cart-checkout';
import { CartCoupons } from './cart-coupons';
import { CartDeliveryEstimate } from './cart-delivery-estimate';
import { CartPricingNote } from './cart-pricing-note';
import { MerchandiseTotals } from './merchandise-totals';

export function CartSummary({
  cart,
  busy,
  optimisticOnly = false,
  discountPending = false,
  refreshing,
  hasIssue,
  onReviewIssue,
  firstIssueId,
  hideCheckoutOnMobile = false,
}: {
  cart: CartView;
  busy: boolean;
  optimisticOnly?: boolean;
  discountPending?: boolean;
  refreshing: boolean;
  hasIssue: boolean;
  onReviewIssue: () => void;
  firstIssueId?: string | undefined;
  hideCheckoutOnMobile?: boolean;
}) {
  return (
    <aside
      id="bag-summary"
      tabIndex={-1}
      className="min-w-0 scroll-mt-36 space-y-5 rounded-3xl bg-surface-container-low/80 p-5 sm:p-6 lg:col-span-4 [@media(min-width:64rem)_and_(min-height:44rem)]:sticky [@media(min-width:64rem)_and_(min-height:44rem)]:top-32 [@media(min-width:64rem)_and_(min-height:44rem)]:max-h-[calc(100dvh-9rem)] [@media(min-width:64rem)_and_(min-height:44rem)]:overflow-y-auto"
      aria-label="Merchandise summary"
    >
      <h2 className="font-serif text-headline-md font-semibold text-on-surface">
        Merchandise summary
      </h2>
      <MerchandiseTotals cart={cart} discountPending={discountPending} />
      <div
        id="cart-coupons"
        tabIndex={-1}
        className="scroll-mt-24 border-t border-border-subtle pt-4"
      >
        <CartCoupons cart={cart} busy={busy} onReviewIssue={onReviewIssue} />
      </div>
      <div className="space-y-3 border-t border-border-subtle pt-4 text-body-sm text-on-surface-variant">
        {cart.lines.length > 0 && <CartDeliveryEstimate />}
        <CartPricingNote />
        {cart.lines.length > 0 ? (
          <div className={hideCheckoutOnMobile ? 'hidden lg:block' : undefined}>
            <CartCheckout
              cart={cart}
              busy={busy}
              optimisticOnly={optimisticOnly}
              refreshing={refreshing}
              hasIssue={hasIssue}
              onReviewIssue={onReviewIssue}
              firstIssueId={firstIssueId}
            />
          </div>
        ) : (
          <div className="space-y-2.5">
            <p>Add an item to your bag to continue to checkout.</p>
            <Link
              href="/shop"
              className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-primary px-6 text-label-md font-semibold text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              Continue shopping
            </Link>
          </div>
        )}
        <nav
          aria-label="Shopping policies"
          className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-1 text-caption text-on-surface-variant"
        >
          <Link
            className="underline decoration-border-strong underline-offset-4 transition-colors hover:text-primary"
            href="/policies/shipping"
          >
            Shipping &amp; Delivery
          </Link>
          <span aria-hidden="true" className="text-border-strong">
            ·
          </span>
          <Link
            className="underline decoration-border-strong underline-offset-4 transition-colors hover:text-primary"
            href="/policies/returns"
          >
            Returns &amp; Refunds
          </Link>
        </nav>
      </div>
    </aside>
  );
}
