'use client';

import { CircleDollarSign, ExternalLink } from 'lucide-react';
import Link from 'next/link';

import type { OrderDetailDto } from '@maevelle/contracts';
import { useAdminCapability } from '@/components/admin-capabilities';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { CashSettlementPanel } from '@/components/payments/cash-settlement-panel';
import { presentMoney } from '@maevelle/contracts';

interface OrderPaymentCardProps {
  readonly order: OrderDetailDto;
}

function formatMoney(amount: number | string | undefined | null, currency = 'BDT'): string {
  return presentMoney(amount == null ? null : String(amount), { currency }).text;
}

export function OrderPaymentCard({ order }: OrderPaymentCardProps) {
  const { payment } = order;
  const canViewPayments = useAdminCapability('payments.view');
  const canViewRefunds = useAdminCapability('refunds.view');
  const isCod = order.paymentMethod === 'COD';
  const isPickup = order.deliveryMethod === 'CUSTOMER_PICKUP';

  return (
    <section className="rounded-xl border bg-card shadow-sm" aria-label="Payment Summary">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-6 py-4">
        <div className="flex items-center gap-2">
          <CircleDollarSign className="size-5 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-base font-semibold text-foreground">Payment Summary</h2>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={payment.status} />
          {canViewPayments ? (
            <Button
              render={
                <Link href={`/payments?tab=payments&orderId=${encodeURIComponent(order.id)}`} />
              }
              nativeButton={false}
              size="sm"
              variant="outline"
              className="text-xs"
            >
              Payments Console
              <ExternalLink className="ml-1 size-3" />
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 px-6 py-4 sm:grid-cols-4">
        <div>
          <p className="text-xs text-muted-foreground">Payment Method</p>
          <p className="mt-1 font-semibold text-foreground">
            {order.paymentMethod === 'COD'
              ? isPickup
                ? 'Pay at Pickup (Cash)'
                : 'Cash on Delivery (COD)'
              : order.paymentMethod.replaceAll('_', ' ')}
          </p>
        </div>

        <div>
          <p className="text-xs text-muted-foreground">Expected Total</p>
          <p className="mt-1 font-semibold text-foreground">
            {formatMoney(payment.expected, order.currency)}
          </p>
        </div>

        <div>
          <p className="text-xs text-muted-foreground">Collected / Paid</p>
          <p className="mt-1 font-semibold text-emerald-600 dark:text-emerald-400">
            {formatMoney(payment.collected, order.currency)}
          </p>
        </div>

        <div>
          <p className="text-xs text-muted-foreground">
            {isCod ? (isPickup ? 'Due at Pickup' : 'COD Collectible') : 'Outstanding Balance'}
          </p>
          <p className="mt-1 font-semibold text-rose-600 dark:text-rose-400">
            {formatMoney(payment.outstanding, order.currency)}
          </p>
        </div>
      </div>

      {Number(payment.authorizedWaiver ?? 0) > 0 && (
        <div className="border-t bg-muted/20 px-6 py-2.5 text-xs text-muted-foreground flex justify-between">
          <span>
            Authorized Cash Waiver
            {payment.settlementStatus === 'SETTLED_WITH_ADJUSTMENT'
              ? ' (Settled with adjustment)'
              : ''}
          </span>
          <span className="font-mono font-medium tabular-nums text-foreground">
            {formatMoney(payment.authorizedWaiver, order.currency)}
          </span>
        </div>
      )}

      {Number(payment.refunded) > 0 && (
        <div className="border-t bg-muted/20 px-6 py-2.5 text-xs text-muted-foreground flex justify-between">
          <span>Total Refunded to Customer</span>
          <span className="font-mono font-medium tabular-nums text-destructive">
            {formatMoney(payment.refunded, order.currency)}
          </span>
        </div>
      )}

      <CashSettlementPanel orderId={order.id} />
      {/* Cancellation Refund Obligations Alert */}
      {order.cancellation?.refundSettlement &&
      order.cancellation.refundSettlement !== 'NOT_REQUIRED' ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-amber-50/70 px-6 py-4 text-xs text-amber-950 dark:bg-amber-950/40 dark:text-amber-200">
          <div>
            <p className="font-semibold">
              Cancellation Refund: {order.cancellation.refundSettlement.replaceAll('_', ' ')}
            </p>
            <p className="mt-0.5 opacity-90">
              {order.cancellation.refundObligations.length} linked refund request(s) must be settled
              through Payment operations.
            </p>
          </div>
          {canViewRefunds ? (
            <Button
              render={
                <Link href={`/payments?tab=refunds&orderId=${encodeURIComponent(order.id)}`} />
              }
              nativeButton={false}
              size="sm"
              variant="outline"
              className="text-xs bg-background/80"
            >
              Review Refunds
              <ExternalLink className="ml-1 size-3" />
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
