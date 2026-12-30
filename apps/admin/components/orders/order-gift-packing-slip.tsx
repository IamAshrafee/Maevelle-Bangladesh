'use client';

import type { OrderDetailDto } from '@maevelle/contracts';
import { formatQuantity } from '@/lib/format/numbers';

/**
 * Price-redacted printable packing slip for gift/third-party orders.
 * Deliberately excludes unit prices, totals, discounts, fees, payment status,
 * and buyer email/phone when `hidePricesOnParcel` is enabled.
 */
export function OrderGiftPackingSlip({ order }: { readonly order: OrderDetailDto }) {
  const activeLines = order.lines.filter((line) => line.status === 'ACTIVE');

  return (
    <section
      aria-label={`Gift packing slip for order ${order.displayReference ?? order.orderNumber}`}
      className="printable-document hidden print:block space-y-6 bg-white p-6 text-black"
    >
      <header className="flex items-start justify-between border-b border-neutral-300 pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-neutral-600">
            Maevelle Bangladesh
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Gift Packing Slip</h1>
          <p className="mt-1 text-xs text-neutral-600">
            Prepared with care · Prices omitted for gifting
          </p>
        </div>
        <div className="text-right font-mono">
          <p className="text-xs uppercase text-neutral-600">Order Reference</p>
          <p className="text-lg font-bold">{order.displayReference ?? order.orderNumber}</p>
        </div>
      </header>

      <div className="space-y-1 border-b border-neutral-200 pb-4 text-xs">
        <p className="font-semibold uppercase tracking-wider text-neutral-600">
          {order.deliveryMethod === 'CUSTOMER_PICKUP' ? 'Customer Pickup' : 'Delivering To'}
        </p>
        {order.deliveryMethod === 'CUSTOMER_PICKUP' && order.pickup ? (
          <>
            <p className="text-sm font-semibold">{order.pickup.locationName}</p>
            {order.pickup.effectiveAddress ? <p>{order.pickup.effectiveAddress}</p> : null}
            {order.pickup.instructions ? (
              <p className="pt-0.5 text-neutral-700">Note: {order.pickup.instructions}</p>
            ) : null}
          </>
        ) : order.address ? (
          <>
            <p className="text-sm font-semibold">{order.address.recipientName}</p>
            <p className="font-mono">{order.address.phone}</p>
            <p>{order.address.addressLine1}</p>
            {order.address.addressLine2 ? <p>{order.address.addressLine2}</p> : null}
            <p className="text-neutral-700">
              {[order.address.area, order.address.city, order.address.district]
                .filter(Boolean)
                .join(', ')}
            </p>
          </>
        ) : null}
      </div>

      {order.giftMessage ? (
        <div className="rounded-lg border border-neutral-300 bg-neutral-50 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-600">
            A Note For You
          </p>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-black">
            {order.giftMessage}
          </p>
        </div>
      ) : null}

      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-b border-neutral-300 text-left uppercase text-neutral-600">
            <th className="py-2 pr-3 font-semibold">Item</th>
            <th className="py-2 pl-3 text-right font-semibold">Qty</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-200">
          {activeLines.map((line) => (
            <tr key={line.id}>
              <td className="py-2 pr-3">
                <p className="font-semibold">{line.productTitle}</p>
                {line.variantTitle ? (
                  <p className="text-[11px] text-neutral-700">{line.variantTitle}</p>
                ) : null}
                <p className="font-mono text-[11px] text-neutral-600">
                  SKU: {line.sku}
                  {line.options.length > 0
                    ? ` · ${line.options.map((opt) => `${opt.name}: ${opt.value}`).join(', ')}`
                    : ''}
                </p>
              </td>
              <td className="py-2 pl-3 text-right font-mono tabular-nums">
                {formatQuantity(line.quantity)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <footer className="border-t border-neutral-200 pt-3 text-[11px] text-neutral-600">
        Need help with sizing or exchanges? Visit maevelle.bd or contact our concierge team.
      </footer>
    </section>
  );
}
