'use client';

import Link from 'next/link';
import { ExternalLink, RotateCcw } from 'lucide-react';

import type { OrderWorkspaceDto } from '@maevelle/contracts';

import { StatusBadge } from '@/components/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

import { formatOrderDateTime, formatOrderMoney } from './order-formatters';

export function OrderReturnsCard({ order }: { readonly order: OrderWorkspaceDto }) {
  const hasCases = order.returnCases.length > 0;
  const hasRefunds = order.payments.refunds.length > 0;
  const hasCancellation = Boolean(order.cancellation);

  return (
    <section
      id="section-returns"
      className="scroll-mt-32 rounded-2xl border border-border bg-card shadow-2xs"
      aria-labelledby="returns-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
        <div className="flex items-center gap-2">
          <RotateCcw className="size-4 text-muted-foreground" aria-hidden="true" />
          <h2 id="returns-heading" className="text-base font-semibold text-foreground">
            Returns, RTO & Refunds
          </h2>
          {hasCases ? (
            <Badge variant="secondary" className="font-mono tabular-nums">
              {order.returnCases.length}
            </Badge>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/returns"
            className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
          >
            Returns Workspace
            <ExternalLink className="size-3" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="p-5 sm:p-6 space-y-4">
        {hasCancellation && order.cancellation ? (
          <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-foreground">
                Order Cancelled ({order.cancellation.initiatedBy})
              </span>
              <StatusBadge status={order.cancellation.refundSettlement} />
            </div>
            <p className="text-muted-foreground">
              Reason: {order.cancellation.reasonCode.replaceAll('_', ' ')}
              {order.cancellation.reasonText ? ` — ${order.cancellation.reasonText}` : ''}
            </p>
            <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
              {formatOrderDateTime(order.cancellation.createdAt)}
            </p>
          </div>
        ) : null}

        {hasCases ? (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {order.returnCases.map((rc) => (
              <li key={rc.id} className="p-3.5 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/returns/${encodeURIComponent(rc.id)}`}
                      className="font-mono text-sm font-semibold text-primary hover:underline"
                    >
                      {rc.caseNumber}
                    </Link>
                    <Badge variant="outline" className="text-[10px]">
                      {rc.caseType}
                    </Badge>
                    <StatusBadge status={rc.caseStatus} />
                  </div>
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    {formatOrderDateTime(rc.createdAt)}
                  </span>
                </div>
                {rc.reasonCode ? (
                  <p className="text-xs text-muted-foreground">
                    {rc.reasonCode.replaceAll('_', ' ')}
                    {rc.reasonText ? ` — ${rc.reasonText}` : ''}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-1.5 text-[10px] text-muted-foreground">
                  {rc.receiptStatus ? <span>Receipt: {rc.receiptStatus}</span> : null}
                  {rc.inspectionStatus ? <span>· Inspection: {rc.inspectionStatus}</span> : null}
                  {rc.linkedRefundCount > 0 ? (
                    <span className="font-mono tabular-nums">
                      · {rc.linkedRefundCount} linked refund{rc.linkedRefundCount === 1 ? '' : 's'}
                    </span>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : null}

        {hasRefunds ? (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Refunds ({order.payments.refunds.length})
            </h3>
            <ul className="divide-y divide-border rounded-xl border border-border">
              {order.payments.refunds.map((refund) => (
                <li
                  key={refund.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-foreground">
                        {refund.displayReference ?? refund.refundNumber}
                      </span>
                      <StatusBadge status={refund.status} />
                    </div>
                    <p className="text-muted-foreground">
                      {refund.reasonCode.replaceAll('_', ' ')}
                      {refund.reasonText ? ` — ${refund.reasonText}` : ''}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-sm font-semibold tabular-nums text-foreground">
                      {formatOrderMoney(refund.amount, order.currency)}
                    </p>
                    <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      {formatOrderDateTime(refund.completedAt ?? refund.createdAt)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {!hasCases && !hasRefunds && !hasCancellation ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border px-4 py-4">
            <p className="text-xs text-muted-foreground">
              No returns, RTO cases, or refunds recorded for this order.
            </p>
            {order.capabilities.canInitiateReturn && order.permissions.canManageReturns ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                nativeButton={false}
                render={<Link href={`/returns?orderId=${encodeURIComponent(order.id)}`} />}
              >
                Open Return
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
