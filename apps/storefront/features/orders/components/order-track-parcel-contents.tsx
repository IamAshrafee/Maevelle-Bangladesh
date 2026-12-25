'use client';

import {
  formatTrackingQuantity,
  hasNonZeroAmount,
  type ConsignmentData,
} from '../types';
import { ReceiptIcon, ShoppingBagIcon } from '@/components/ui/icons';
import { formatMoney } from '@/lib/format/money';

export interface OrderTrackParcelContentsProps {
  readonly consignment: ConsignmentData;
}

export function OrderTrackParcelContents({ consignment }: OrderTrackParcelContentsProps) {
  const activeCount = consignment.items.filter((i) => !i.cancelled).length;
  const countBase = activeCount > 0 ? activeCount : consignment.items.length;
  const itemCountLabel = countBase === 1 ? '1 item' : `${countBase} items`;
  const currency = consignment.currency;
  const isCancelled = consignment.orderStatus === 'CANCELLED';

  const summaryRows: readonly { label: string; value: string; emphasize?: boolean }[] = [
    { label: 'Subtotal', value: consignment.merchandiseGross },
    ...(hasNonZeroAmount(consignment.discountTotal)
      ? [{ label: 'Discount', value: `-${consignment.discountTotal.replace(/^-/, '')}` }]
      : []),
    { label: 'Delivery', value: consignment.deliveryAmount },
    ...(hasNonZeroAmount(consignment.taxAmount)
      ? [{ label: 'Tax', value: consignment.taxAmount }]
      : []),
    ...(hasNonZeroAmount(consignment.paymentFeeAmount)
      ? [{ label: 'Payment fee', value: consignment.paymentFeeAmount }]
      : []),
    ...(hasNonZeroAmount(consignment.roundingAdjustment)
      ? [{ label: 'Rounding adjustment', value: consignment.roundingAdjustment }]
      : []),
  ];

  return (
    <section
      aria-label="Order items and payment summary"
      className="flex w-full flex-col gap-4 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 shadow-xs sm:p-5"
    >
      <div className="flex items-center justify-between border-b border-border-subtle pb-3">
        <div className="flex items-center gap-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-subtle text-primary">
            <ShoppingBagIcon aria-hidden="true" size={16} />
          </span>
          <h3 className="font-serif text-base font-semibold text-on-surface sm:text-lg">
            Order summary
          </h3>
        </div>
        <span className="text-caption font-medium text-on-surface-variant">{itemCountLabel}</span>
      </div>

      {/* Items */}
      <ul className="divide-y divide-border-subtle">
        {consignment.items.map((item) => (
          <li
            className="flex items-start gap-3 py-3 first:pt-0 last:pb-0"
            key={item.id}
          >
            <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border-subtle bg-surface-container-low sm:size-16">
              {item.imageUrl ? (
                <img
                  alt={item.title}
                  className="size-full object-cover"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                    if (e.currentTarget.nextElementSibling) {
                      (e.currentTarget.nextElementSibling as HTMLElement).style.display = 'flex';
                    }
                  }}
                  src={item.imageUrl}
                />
              ) : null}
              <div
                className={`size-full items-center justify-center text-outline ${
                  item.imageUrl ? 'hidden' : 'flex'
                }`}
              >
                <ReceiptIcon aria-hidden="true" size={20} />
              </div>
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <p
                  className={`min-w-0 text-body-sm font-semibold ${
                    item.cancelled ? 'text-on-surface-variant line-through' : 'text-on-surface'
                  }`}
                >
                  {item.title}
                </p>
                <span className="shrink-0 font-mono text-body-sm font-semibold text-on-surface tabular-nums">
                  {formatMoney(item.netPrice, currency)}
                </span>
              </div>
              <p className="mt-0.5 truncate text-caption text-on-surface-variant">
                {item.variantDescription}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-caption text-on-surface-variant">
                <span className="font-mono tabular-nums">
                  Qty {formatTrackingQuantity(item.quantity)} ×{' '}
                  {formatMoney(item.unitPrice, currency)}
                </span>
                {item.cancelled ? (
                  <span className="rounded-full bg-error-container px-2 py-0.5 text-[11px] font-semibold text-on-error-container">
                    Cancelled
                  </span>
                ) : null}
              </div>
            </div>
          </li>
        ))}
      </ul>

      {/* Totals Breakdown */}
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 border-t border-border-subtle pt-3 text-body-sm">
        {summaryRows.map((row) => (
          <div className="contents" key={row.label}>
            <dt className="text-on-surface-variant">{row.label}</dt>
            <dd className="text-right font-mono tabular-nums text-on-surface">
              {formatMoney(row.value, currency)}
            </dd>
          </div>
        ))}

        <div className="contents">
          <dt className="border-t border-border-subtle pt-2.5 font-semibold text-on-surface">
            Order total
          </dt>
          <dd className="border-t border-border-subtle pt-2.5 text-right font-mono text-base font-bold tabular-nums text-on-surface">
            {formatMoney(consignment.originalPayable, currency)}
          </dd>
        </div>

        {hasNonZeroAmount(consignment.amountPaid) ? (
          <div className="contents">
            <dt className="text-caption text-on-surface-variant">Amount paid</dt>
            <dd className="text-right font-mono text-caption font-semibold tabular-nums text-success">
              {formatMoney(consignment.amountPaid, currency)}
            </dd>
          </div>
        ) : null}

        {!isCancelled && hasNonZeroAmount(consignment.outstandingAmount) ? (
          <div className="contents">
            <dt className="text-caption text-on-surface-variant">Balance due</dt>
            <dd className="text-right font-mono text-caption font-semibold tabular-nums text-on-surface">
              {formatMoney(consignment.outstandingAmount, currency)}
            </dd>
          </div>
        ) : null}
      </dl>

      {/* Payment Info */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-container-low px-3.5 py-2.5 text-caption">
        <span className="font-medium text-on-surface">{consignment.paymentMethodText}</span>
        <span className="font-semibold text-on-surface-variant">
          {consignment.paymentStatusText}
        </span>
      </div>
    </section>
  );
}
