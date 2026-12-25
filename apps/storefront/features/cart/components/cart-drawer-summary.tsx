'use client';

import { useId, useState } from 'react';
import { MotionChevron, MotionCollapse } from '@/components/motion/storefront-motion';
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
  discountPending = false,
  onReviewIssue,
}: {
  cart: CartView;
  busy: boolean;
  discountPending?: boolean;
  onReviewIssue: () => void;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div className="rounded-2xl bg-surface-container-low/75">
      <button
        aria-controls={panelId}
        aria-expanded={open}
        className="flex min-h-11 w-full cursor-pointer select-none items-center justify-between gap-3 rounded-2xl px-4 text-left text-body-sm font-semibold text-on-surface transition-colors duration-150 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus press-row"
        onClick={() => setOpen((current) => !current)}
        type="button"
      >
        <span>Order summary &amp; coupons</span>
        <MotionChevron className="text-on-surface-variant" open={open}>
          <ChevronDownIcon size={16} />
        </MotionChevron>
      </button>
      <MotionCollapse
        id={panelId}
        innerClassName="space-y-4 border-t border-border-subtle/80 px-4 py-3.5"
        open={open}
      >
        <MerchandiseTotals cart={cart} discountPending={discountPending} />
        <CartCoupons cart={cart} busy={busy} onReviewIssue={onReviewIssue} />
        <CartPricingNote />
      </MotionCollapse>
    </div>
  );
}
