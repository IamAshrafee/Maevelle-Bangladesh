import type { ShopperOrderDetail } from '@maevelle/contracts';
import { Money } from '@/components/commerce/price';
import {
  orderStatusLabel,
  paymentMethodLabel,
  paymentStatusLabel,
} from '@/features/checkout/placement-labels';
import { formatOrderDate } from './order-api';

const hasAmount = (amount: string) => !/^0(?:\.0+)?$/.test(amount);

/**
 * Print-only boutique invoice/receipt rendered invisibly on screen (`hidden print:block`).
 * Driven strictly by authoritative `ShopperOrderDetail` snapshots.
 */
export function OrderInvoicePrint({ order }: { readonly order: ShopperOrderDetail }) {
  const merchantName = order.merchant?.name ?? 'Maevelle Bangladesh';
  const supportEmail = order.merchant?.supportEmail ?? order.supportEmail ?? null;
  const supportPhone = order.merchant?.supportPhone ?? null;
  const billing = order.billingAddress ?? order.deliveryAddress;

  return (
    <section
      aria-label="Printable order invoice"
      className="hidden print:block print:bg-white print:p-6 print:text-on-surface"
    >
      <header className="flex items-start justify-between border-b border-border pb-5">
        <div>
          <p className="font-serif text-3xl font-semibold tracking-tight">{merchantName}</p>
          <p className="mt-1 text-xs uppercase tracking-widest text-on-surface-variant">
            Order Receipt / Invoice
          </p>
          {(supportEmail || supportPhone) && (
            <p className="mt-2 text-xs text-on-surface-variant">
              {[supportEmail, supportPhone].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
        <div className="text-right text-sm tabular-nums">
          <p className="font-semibold">Order {order.displayReference ?? order.number}</p>
          <p className="text-xs text-on-surface-variant">
            Placed {formatOrderDate(order.placedAt)}
          </p>
          <p className="mt-1 text-xs font-medium">{orderStatusLabel[order.status]}</p>
          <p className="text-xs font-medium">{paymentStatusLabel(order.paymentStatus)}</p>
        </div>
      </header>

      <div className="mt-5 grid grid-cols-2 gap-6 text-xs">
        {order.deliveryAddress && (
          <div>
            <p className="mb-1 font-semibold uppercase tracking-wide text-on-surface-variant">
              Delivery address
            </p>
            <p className="font-medium">{order.deliveryAddress.recipient}</p>
            {order.deliveryAddress.phone && (
              <p className="tabular-nums">{order.deliveryAddress.phone}</p>
            )}
            <p>{order.deliveryAddress.line1}</p>
            {order.deliveryAddress.line2 && <p>{order.deliveryAddress.line2}</p>}
            <p>
              {[
                order.deliveryAddress.area,
                order.deliveryAddress.city,
                order.deliveryAddress.district,
                order.deliveryAddress.postalCode,
              ]
                .filter(Boolean)
                .join(', ')}
            </p>
          </div>
        )}
        {billing && (
          <div>
            <p className="mb-1 font-semibold uppercase tracking-wide text-on-surface-variant">
              Billing details
            </p>
            <p className="font-medium">{billing.recipient}</p>
            {billing.phone && <p className="tabular-nums">{billing.phone}</p>}
            <p>{billing.line1}</p>
            {billing.line2 && <p>{billing.line2}</p>}
            <p>
              {[billing.area, billing.city, billing.district, billing.postalCode]
                .filter(Boolean)
                .join(', ')}
            </p>
            <p className="mt-2 text-on-surface-variant">
              Payment method: {paymentMethodLabel[order.payment.method]}
            </p>
          </div>
        )}
      </div>

      <table className="mt-6 w-full border-collapse text-xs">
        <thead>
          <tr className="border-b border-border text-left uppercase tracking-wide text-on-surface-variant">
            <th className="py-2 pr-3 font-semibold">Item</th>
            <th className="py-2 pr-3 font-semibold">SKU</th>
            <th className="py-2 pr-3 text-right font-semibold">Qty</th>
            <th className="py-2 pr-3 text-right font-semibold">Unit price</th>
            <th className="py-2 text-right font-semibold">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border-subtle">
          {order.lines.map((line) => (
            <tr key={line.id}>
              <td className="py-2.5 pr-3">
                <p className="font-medium">{line.title}</p>
                {line.variant && <p className="text-on-surface-variant">{line.variant}</p>}
              </td>
              <td className="py-2.5 pr-3 font-mono tabular-nums text-on-surface-variant">
                {line.sku}
              </td>
              <td className="py-2.5 pr-3 text-right tabular-nums">
                {line.quantity.replace(/\.(\d*?[1-9])?0+$/, (_, d: string | undefined) =>
                  d ? `.${d}` : '',
                )}
              </td>
              <td className="py-2.5 pr-3 text-right tabular-nums">
                <Money amount={line.unitPrice} currency={order.currency} />
              </td>
              <td className="py-2.5 text-right font-medium tabular-nums">
                <Money amount={line.total} currency={order.currency} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-5 flex justify-end">
        <dl className="grid w-64 grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-xs">
          <dt>Subtotal</dt>
          <dd className="text-right tabular-nums">
            <Money amount={order.subtotal} currency={order.currency} />
          </dd>
          {hasAmount(order.discount) && (
            <>
              <dt>Discount</dt>
              <dd className="text-right tabular-nums">
                -<Money amount={order.discount} currency={order.currency} />
              </dd>
            </>
          )}
          <dt>Delivery</dt>
          <dd className="text-right tabular-nums">
            <Money amount={order.deliveryCharge} currency={order.currency} />
          </dd>
          {hasAmount(order.tax) && (
            <>
              <dt>Tax</dt>
              <dd className="text-right tabular-nums">
                <Money amount={order.tax} currency={order.currency} />
              </dd>
            </>
          )}
          {hasAmount(order.paymentFee) && (
            <>
              <dt>Payment fee</dt>
              <dd className="text-right tabular-nums">
                <Money amount={order.paymentFee} currency={order.currency} />
              </dd>
            </>
          )}
          <dt className="border-t border-border pt-2 text-sm font-semibold">Order total</dt>
          <dd className="border-t border-border pt-2 text-right text-sm font-semibold tabular-nums">
            <Money amount={order.total} currency={order.currency} />
          </dd>
          <dt>Amount received</dt>
          <dd className="text-right tabular-nums">
            <Money amount={order.payment.allocated} currency={order.currency} />
          </dd>
          <dt className="font-semibold">Outstanding</dt>
          <dd className="text-right font-semibold tabular-nums">
            <Money amount={order.payment.outstanding} currency={order.currency} />
          </dd>
        </dl>
      </div>

      <footer className="mt-8 border-t border-border pt-4 text-center text-xs text-on-surface-variant">
        Thank you for shopping with {merchantName}.
      </footer>
    </section>
  );
}
