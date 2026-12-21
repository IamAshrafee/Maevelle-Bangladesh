import { formatMoney } from '@/lib/format/money';
import type { CartView } from '../types';

export function MerchandiseTotals({ cart }: { cart: CartView }) {
  return (
    <dl className="space-y-2 text-sm tabular-nums">
      <div className="flex flex-wrap justify-between gap-x-3">
        <dt>Subtotal</dt>
        <dd>{formatMoney(cart.merchandiseGross, cart.currency)}</dd>
      </div>
      {Number(cart.discountTotal) > 0 && (
        <div className="flex flex-wrap justify-between gap-x-3 text-primary">
          <dt>Current discounts</dt>
          <dd>−{formatMoney(cart.discountTotal, cart.currency)}</dd>
        </div>
      )}
      <div className="flex flex-wrap justify-between gap-x-3 border-t border-border-subtle pt-2 font-semibold">
        <dt>Merchandise total</dt>
        <dd>{formatMoney(cart.merchandiseNet, cart.currency)}</dd>
      </div>
    </dl>
  );
}
