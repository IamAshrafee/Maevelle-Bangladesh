'use client';

import { presentMoney, type OrderDetailDto } from '@maevelle/contracts';
import { formatQuantity } from '@/lib/format/numbers';

function formatInvoiceMoney(amount: string | null | undefined, currency = 'BDT'): string {
  if (amount == null) return '—';
  return presentMoney(amount, { currency }).text;
}

export function OrderPrintableInvoice({ order }: { readonly order: OrderDetailDto }) {
  const activeLines = order.lines.filter((line) => line.status === 'ACTIVE');
  const activeDelivery = order.deliveries?.[0];
  const tracking = activeDelivery?.trackingNumber || null;
  const isPickup = order.deliveryMethod === 'CUSTOMER_PICKUP';
  const currency = order.currency || 'BDT';
  const paymentMethodText =
    order.paymentMethod === 'COD'
      ? isPickup
        ? 'Pay at Pickup'
        : 'Cash on Delivery'
      : order.paymentMethod === 'BKASH_MANUAL'
        ? 'bKash'
        : order.paymentMethod === 'NAGAD_MANUAL'
          ? 'Nagad'
          : order.paymentMethod;
  const showTax = Number(order.taxAmount ?? 0) > 0;
  const showFees = Number(order.paymentFees ?? 0) > 0;
  const showRounding = Number(order.roundingAdjustment ?? 0) !== 0;

  return (
    <section
      aria-label={`Printable invoice for order ${order.displayReference ?? order.orderNumber}`}
      className="printable-document hidden print:block space-y-6 bg-white p-6 text-black"
    >
      <header className="flex items-start justify-between border-b border-neutral-300 pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-neutral-600">
            Maevelle Bangladesh
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">
            Customer Invoice & Packing Slip
          </h1>
          <p className="mt-1 text-xs text-neutral-600">
            Placed{' '}
            {new Intl.DateTimeFormat('en-BD', {
              dateStyle: 'medium',
              timeStyle: 'short',
            }).format(new Date(order.createdAt))}
          </p>
        </div>
        <div className="text-right font-mono">
          <p className="text-xs uppercase text-neutral-600">Order Number</p>
          <p className="text-lg font-bold">{order.displayReference ?? order.orderNumber}</p>
          {order.displayReference && <p className="text-xs">Order number: {order.orderNumber}</p>}
          <p className="mt-1 text-xs uppercase text-neutral-600">{paymentMethodText}</p>
        </div>
      </header>

      <div
        className={`grid gap-6 border-b border-neutral-200 pb-4 text-xs ${
          order.billingAddress ? 'grid-cols-3' : 'grid-cols-2'
        }`}
      >
        <div className="space-y-1">
          <p className="font-semibold uppercase tracking-wider text-neutral-600">
            {order.isGift ? 'Buyer (Customer)' : 'Customer'}
          </p>
          <p className="text-sm font-semibold">{order.customer.displayName || 'Customer'}</p>
          <p className="font-mono">{order.customer.phone}</p>
          {order.customer.email ? <p>{order.customer.email}</p> : null}
        </div>
        <div className="space-y-1">
          <p className="font-semibold uppercase tracking-wider text-neutral-600">
            {order.deliveryMethod === 'CUSTOMER_PICKUP'
              ? 'Customer Pickup'
              : order.isGift
                ? 'Recipient (Delivery)'
                : 'Delivery Address'}
          </p>
          {order.deliveryMethod === 'CUSTOMER_PICKUP' && order.pickup ? (
            <>
              <p className="text-sm font-semibold">{order.pickup.locationName}</p>
              {order.pickup.effectiveAddress ? <p>{order.pickup.effectiveAddress}</p> : null}
              {order.pickup.recipientName || order.pickup.recipientPhone ? (
                <p className="font-mono">
                  {[order.pickup.recipientName, order.pickup.recipientPhone]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              ) : null}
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
          {tracking ? <p className="pt-1 font-mono text-[11px]">Tracking: {tracking}</p> : null}
        </div>
        {order.billingAddress ? (
          <div className="space-y-1">
            <p className="font-semibold uppercase tracking-wider text-neutral-600">
              Billing Address
            </p>
            <p className="text-sm font-semibold">{order.billingAddress.recipientName}</p>
            <p className="font-mono">{order.billingAddress.phone}</p>
            <p>{order.billingAddress.addressLine1}</p>
            {order.billingAddress.addressLine2 ? <p>{order.billingAddress.addressLine2}</p> : null}
            <p className="text-neutral-700">
              {[
                order.billingAddress.area,
                order.billingAddress.city,
                order.billingAddress.district,
              ]
                .filter(Boolean)
                .join(', ')}
            </p>
          </div>
        ) : null}
      </div>

      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-b border-neutral-300 text-left uppercase text-neutral-600">
            <th className="py-2 pr-3 font-semibold">Item & SKU</th>
            <th className="py-2 px-3 text-right font-semibold">Qty</th>
            <th className="py-2 px-3 text-right font-semibold">Unit Price</th>
            <th className="py-2 pl-3 text-right font-semibold">Line Total</th>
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
              <td className="py-2 px-3 text-right font-mono tabular-nums">
                {formatQuantity(line.quantity)}
              </td>
              <td className="py-2 px-3 text-right font-mono tabular-nums">
                {formatInvoiceMoney(line.unitPrice, currency)}
              </td>
              <td className="py-2 pl-3 text-right font-mono font-semibold tabular-nums">
                {formatInvoiceMoney(line.net, currency)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <footer className="ml-auto w-72 space-y-1.5 border-t border-neutral-300 pt-3 text-xs">
        <div className="flex justify-between">
          <span className="text-neutral-600">Merchandise Subtotal</span>
          <span className="font-mono tabular-nums">
            {formatInvoiceMoney(order.merchandiseGross, currency)}
          </span>
        </div>
        {Number(order.discountTotal) > 0 ? (
          <div className="flex justify-between">
            <span className="text-neutral-600">Discounts</span>
            <span className="font-mono tabular-nums">
              −{formatInvoiceMoney(order.discountTotal, currency)}
            </span>
          </div>
        ) : null}
        {!isPickup || Number(order.deliveryAmount) > 0 ? (
          <div className="flex justify-between">
            <span className="text-neutral-600">
              {isPickup ? 'Pickup Fee' : 'Delivery Charge'}
            </span>
            <span className="font-mono tabular-nums">
              {formatInvoiceMoney(order.deliveryAmount, currency)}
            </span>
          </div>
        ) : null}
        {showTax ? (
          <div className="flex justify-between">
            <span className="text-neutral-600">Tax / VAT</span>
            <span className="font-mono tabular-nums">
              {formatInvoiceMoney(order.taxAmount, currency)}
            </span>
          </div>
        ) : null}
        {showFees ? (
          <div className="flex justify-between">
            <span className="text-neutral-600">Payment Fees</span>
            <span className="font-mono tabular-nums">
              {formatInvoiceMoney(order.paymentFees, currency)}
            </span>
          </div>
        ) : null}
        {showRounding ? (
          <div className="flex justify-between">
            <span className="text-neutral-600">Rounding Adjustment</span>
            <span className="font-mono tabular-nums">
              {Number(order.roundingAdjustment) > 0 ? '+' : ''}
              {formatInvoiceMoney(order.roundingAdjustment, currency)}
            </span>
          </div>
        ) : null}
        <div className="flex justify-between border-t border-neutral-300 pt-2 text-sm font-bold">
          <span>Payable Total ({currency})</span>
          <span className="font-mono tabular-nums">
            {formatInvoiceMoney(order.total, currency)}
          </span>
        </div>
        <div className="flex justify-between pt-1 text-[11px] text-neutral-700">
          <span>Paid</span>
          <span className="font-mono tabular-nums">
            {formatInvoiceMoney(order.payment.collected, currency)}
          </span>
        </div>
        <div className="flex justify-between text-[11px] font-semibold">
          <span>
            {order.paymentMethod === 'COD'
              ? isPickup
                ? 'Pay at Pickup Due'
                : 'COD Collectible'
              : 'Balance Due'}
          </span>
          <span className="font-mono tabular-nums">
            {formatInvoiceMoney(order.payment.outstanding, currency)}
          </span>
        </div>
      </footer>
    </section>
  );
}
