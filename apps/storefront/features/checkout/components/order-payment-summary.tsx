'use client';

import type { CheckoutOrderPaymentDto } from '@maevelle/contracts';
import { Money } from '@/components/commerce/price';
import { Notice } from '@/components/ui/notice';
import { paymentMethodLabel, paymentStatusLabel } from '../placement-labels';

const refundStateLabels: Record<string, string> = {
  REQUESTED: 'Requested',
  PROCESSING: 'Processing',
  UNKNOWN_EXTERNAL_OUTCOME: 'Under confirmation',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  CANCELLED_BEFORE_PROCESSING: 'Cancelled',
};

export function OrderPaymentSummary({ payment }: { payment: CheckoutOrderPaymentDto }) {
  const adjusted = payment.settlementStatus === 'SETTLED_WITH_ADJUSTMENT';
  const cancelled = payment.orderStatus === 'CANCELLED' || payment.obligationStatus === 'CANCELLED';
  const isSettled = adjusted || payment.settlementStatus === 'SETTLED_BY_RECEIPTS';
  const hasFundsReceived = payment.allocated !== '0.0000';
  const hasWaiver =
    payment.authorizedWaiver !== undefined && payment.authorizedWaiver !== '0.0000';
  const hasRefunds =
    payment.refundedFromAllocation !== '0.0000' || payment.refundStates.length > 0;
  const hasExceptions =
    payment.hasLateReceipt ||
    payment.hasReceiptReversal ||
    payment.unallocatedAtVerification !== '0.0000';

  const isSimpleUnpaidCod =
    payment.method === 'COD' &&
    !cancelled &&
    !isSettled &&
    !hasFundsReceived &&
    !hasWaiver &&
    !hasRefunds &&
    !hasExceptions;

  const isPartial =
    hasFundsReceived &&
    payment.outstanding !== '0.0000' &&
    !isSettled &&
    !cancelled &&
    payment.refundStates.length === 0;

  if (isSimpleUnpaidCod) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface-container-lowest p-4">
        <div className="space-y-0.5">
          <p className="text-caption font-medium text-on-surface-variant">Payment method</p>
          <p className="text-body-sm font-semibold text-on-surface">
            {paymentMethodLabel[payment.method]}
          </p>
        </div>
        <span className="inline-flex items-center rounded-full bg-surface-container-low px-3 py-1 text-caption font-semibold text-on-surface">
          {paymentStatusLabel(payment.paymentStatus)}
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-4 rounded-xl border border-border-subtle bg-surface-container-lowest p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
        <div>
          <span className="text-caption font-medium text-on-surface-variant">
            Payment method
          </span>
          <p className="font-semibold text-on-surface">{paymentMethodLabel[payment.method]}</p>
        </div>
        <div className="text-right">
          <span className="text-caption font-medium text-on-surface-variant">
            Payment status
          </span>
          <p className="font-semibold text-on-surface">
            {paymentStatusLabel(payment.paymentStatus)}
          </p>
        </div>
      </div>

      <dl className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2.5 text-sm">
        <dt className="text-on-surface-variant">Original payable</dt>
        <dd className="whitespace-nowrap text-right font-medium tabular-nums">
          <Money amount={payment.originalPayable} currency={payment.currency} />
        </dd>

        <dt className="text-on-surface-variant">Actual funds received</dt>
        <dd className="whitespace-nowrap text-right font-medium tabular-nums text-success">
          <Money amount={payment.allocated} currency={payment.currency} />
        </dd>
        {payment.authorizedWaiver !== undefined && (
          <>
            <dt className="text-on-surface-variant">Small cash adjustment</dt>
            <dd className="whitespace-nowrap text-right tabular-nums">
              <Money amount={payment.authorizedWaiver} currency={payment.currency} />
            </dd>
          </>
        )}
        {payment.settlementStatus && (
          <>
            <dt>Settlement</dt>
            <dd className="text-right font-semibold">
              {cancelled
                ? 'Order cancelled'
                : adjusted
                  ? 'Settled with adjustment'
                  : isSettled
                    ? 'Settled by receipts'
                    : 'Open balance'}
            </dd>
          </>
        )}

        {payment.refundedFromAllocation !== '0.0000' && (
          <>
            <dt className="text-on-surface-variant">Refunded from allocation</dt>
            <dd className="whitespace-nowrap text-right font-medium tabular-nums text-warning">
              <Money amount={payment.refundedFromAllocation} currency={payment.currency} />
            </dd>
          </>
        )}

        {payment.unallocatedAtVerification !== '0.0000' && (
          <>
            <dt className="text-on-surface-variant">Unallocated at verification</dt>
            <dd className="whitespace-nowrap text-right font-medium tabular-nums text-on-surface-variant">
              <Money amount={payment.unallocatedAtVerification} currency={payment.currency} />
            </dd>
          </>
        )}

        <dt className="border-t border-border-subtle pt-2 font-semibold text-on-surface">
          {cancelled
            ? 'Historical balance (not a payment request)'
            : isSettled
              ? 'Balance settled'
              : 'Outstanding balance due'}
        </dt>
        <dd
          className={`whitespace-nowrap border-t border-border-subtle pt-2 text-right font-bold tabular-nums ${
            isSettled ? 'text-success' : 'text-primary'
          }`}
        >
          <Money amount={payment.outstanding} currency={payment.currency} />
        </dd>
      </dl>

      {isPartial && (
        <Notice variant="info">
          A partial payment of <Money amount={payment.allocated} currency={payment.currency} /> has
          been verified. An outstanding balance of{' '}
          <Money amount={payment.outstanding} currency={payment.currency} /> remains due.
        </Notice>
      )}

      {payment.hasLateReceipt && (
        <Notice variant="warning">
          <strong>Late receipt recorded:</strong> A payment transfer was received after the deadline
          or order cancellation. Our management team is reviewing this receipt for resolution.
        </Notice>
      )}

      {payment.hasReceiptReversal && (
        <Notice variant="warning">
          <strong>Receipt reversal recorded:</strong> A previously recorded payment receipt was
          reversed. Please check your current outstanding balance.
        </Notice>
      )}

      {payment.refundStates.length > 0 && (
        <Notice variant="neutral">
          <strong>Refund status:</strong>{' '}
          {payment.refundStates
            .map((state) => refundStateLabels[state] ?? state.toLowerCase().replaceAll('_', ' '))
            .join(', ')}
          .
        </Notice>
      )}
    </div>
  );
}
