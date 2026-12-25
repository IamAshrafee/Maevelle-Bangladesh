'use client';

import { MotionCollapse } from '@/components/motion/storefront-motion';
import { formatMoney } from '@/lib/format/money';
import type { CartView } from '../types';

export function MerchandiseTotals({ cart }: { cart: CartView }) {
  const hasDiscount = Number(cart.discountTotal) > 0;

  return (
    <dl className="text-body-sm tabular-nums">
      <div className="flex flex-wrap justify-between gap-x-3 pb-2.5 text-on-surface-variant">
        <dt>Subtotal</dt>
        <dd className="font-medium text-on-surface">
          {formatMoney(cart.merchandiseGross, cart.currency)}
        </dd>
      </div>
      <MotionCollapse innerClassName="pb-2.5" open={hasDiscount}>
        <div className="flex flex-wrap justify-between gap-x-3 text-primary">
          <dt>Current discounts</dt>
          <dd className="font-medium">−{formatMoney(cart.discountTotal, cart.currency)}</dd>
        </div>
      </MotionCollapse>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-border-subtle pt-3 text-on-surface">
        <dt className="font-semibold">Merchandise total</dt>
        <dd className="text-price-md font-semibold">
          {formatMoney(cart.merchandiseNet, cart.currency)}
        </dd>
      </div>
    </dl>
  );
}
