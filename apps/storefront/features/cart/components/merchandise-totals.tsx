'use client';

import { MotionCollapse, RollingNumber } from '@/components/motion/storefront-motion';
import { cx } from '@/components/ui/classnames';
import { formatMoney } from '@/lib/format/money';
import type { CartView } from '../types';

export function MerchandiseTotals({
  cart,
  discountPending = false,
}: {
  cart: CartView;
  /** True while coupon validation or optimistic quantity sync awaits server discount recalculation. */
  discountPending?: boolean;
}) {
  const hasDiscount = Number(cart.discountTotal) > 0 || discountPending;

  return (
    <dl className="text-body-sm tabular-nums">
      <div className="flex flex-wrap justify-between gap-x-3 pb-2.5 text-on-surface-variant">
        <dt>Subtotal</dt>
        <dd className="font-medium text-on-surface">
          <RollingNumber
            align="right"
            minWidthClassName="min-w-[8ch]"
            numericValue={Number(cart.merchandiseGross)}
            value={formatMoney(cart.merchandiseGross, cart.currency)}
          />
        </dd>
      </div>
      <MotionCollapse innerClassName="pb-2.5" open={hasDiscount}>
        <div className="flex flex-wrap justify-between gap-x-3 text-primary">
          <dt>Current discounts</dt>
          <dd className={cx('font-medium transition-opacity duration-150', discountPending && 'opacity-70')}>
            <RollingNumber
              align="right"
              minWidthClassName="min-w-[8ch]"
              numericValue={Number(cart.discountTotal)}
              value={`−${formatMoney(cart.discountTotal, cart.currency)}`}
            />
          </dd>
        </div>
      </MotionCollapse>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-border-subtle pt-3 text-on-surface">
        <dt className="font-semibold">Merchandise total</dt>
        <dd className={cx('text-price-md font-semibold transition-opacity duration-150', discountPending && 'opacity-70')}>
          <RollingNumber
            align="right"
            minWidthClassName="min-w-[9ch]"
            numericValue={Number(cart.merchandiseNet)}
            value={formatMoney(cart.merchandiseNet, cart.currency)}
          />
        </dd>
      </div>
    </dl>
  );
}
