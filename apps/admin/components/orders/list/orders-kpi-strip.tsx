'use client';

import type { OrderQueueSummaryDto } from '@maevelle/contracts';

import { formatOrderMoney } from '@/components/orders/workspace/order-formatters';
import { Stats, StatsCard, StatsDescription, StatsTitle, StatsValue } from '@/components/ui/stats';
import { cn } from '@/lib/utils';

import type { OperationalQueue } from './order-list-constants';

export function OrdersKpiStrip({
  summary,
  activeQueue,
  unpaidOnly,
  onSelectQueue,
  onSelectUnpaidOnly,
}: {
  readonly summary: OrderQueueSummaryDto | null;
  readonly activeQueue: OperationalQueue;
  readonly unpaidOnly: boolean;
  readonly onSelectQueue: (queue: OperationalQueue) => void;
  readonly onSelectUnpaidOnly: () => void;
}) {
  const currency = summary?.currency ?? 'BDT';
  const currencyLabel = summary?.currencyMismatch ? 'Mixed currencies' : undefined;

  return (
    <Stats aria-label="Order queue metrics">
      <StatsCard className="p-0">
        <button
          type="button"
          onClick={() => onSelectQueue('ALL')}
          className="w-full h-full px-4 py-3.5 sm:px-5 sm:py-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring cursor-pointer transition-colors hover:bg-muted/40"
        >
          <StatsTitle>Orders Today</StatsTitle>
          <StatsValue>{summary ? summary.todayOrdersCount.toLocaleString() : '—'}</StatsValue>
          <StatsDescription className="truncate">
            {summary
              ? (currencyLabel ?? `${formatOrderMoney(summary.todayRevenue, currency)} today (Dhaka)`)
              : 'Loading today’s totals…'}
          </StatsDescription>
        </button>
      </StatsCard>

      <StatsCard
        className={cn(
          'p-0',
          (activeQueue === 'NEEDS_REVIEW' || activeQueue === 'ON_HOLD') && 'bg-primary-subtle/40',
        )}
      >
        <div className="px-4 py-3.5 sm:px-5 sm:py-4 h-full flex flex-col justify-between">
          <button
            type="button"
            onClick={() => onSelectQueue('NEEDS_REVIEW')}
            className="text-left outline-none focus-visible:ring-2 focus-visible:ring-ring rounded cursor-pointer group"
          >
            <StatsTitle>Needs Review</StatsTitle>
            <StatsValue
              className={cn(summary && summary.needsReviewCount > 0 && 'text-warning')}
            >
              {summary ? summary.needsReviewCount.toLocaleString() : '—'}
            </StatsValue>
          </button>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.72rem] text-muted-foreground">
            <button
              type="button"
              onClick={() => onSelectQueue('ON_HOLD')}
              className="hover:text-foreground hover:underline cursor-pointer font-mono tabular-nums"
            >
              {summary ? `${summary.onHoldCount} on hold` : '—'}
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => onSelectQueue('PAYMENT_REVIEW')}
              className="hover:text-foreground hover:underline cursor-pointer font-mono tabular-nums"
            >
              {summary ? `${summary.paymentReviewCount} claims` : '—'}
            </button>
          </div>
        </div>
      </StatsCard>

      <StatsCard
        className={cn(
          'p-0',
          (activeQueue === 'TO_FULFILL' || activeQueue === 'READY_FOR_PICKUP') &&
            'bg-primary-subtle/40',
        )}
      >
        <div className="px-4 py-3.5 sm:px-5 sm:py-4 h-full flex flex-col justify-between">
          <button
            type="button"
            onClick={() => onSelectQueue('TO_FULFILL')}
            className="text-left outline-none focus-visible:ring-2 focus-visible:ring-ring rounded cursor-pointer"
          >
            <StatsTitle>To Fulfill</StatsTitle>
            <StatsValue>{summary ? summary.toFulfillCount.toLocaleString() : '—'}</StatsValue>
          </button>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.72rem] text-muted-foreground">
            <button
              type="button"
              onClick={() => onSelectQueue('READY_FOR_PICKUP')}
              className={cn(
                'hover:underline cursor-pointer font-mono tabular-nums',
                summary && summary.readyForPickupCount > 0
                  ? 'text-info font-medium'
                  : 'hover:text-foreground',
              )}
            >
              {summary ? `${summary.readyForPickupCount} ready pickup` : '—'}
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => onSelectQueue('IN_DELIVERY')}
              className="hover:text-foreground hover:underline cursor-pointer font-mono tabular-nums"
            >
              {summary ? `${summary.inDeliveryCount} in transit` : '—'}
            </button>
          </div>
        </div>
      </StatsCard>

      <StatsCard className={cn('p-0', unpaidOnly && 'bg-primary-subtle/40')}>
        <div className="px-4 py-3.5 sm:px-5 sm:py-4 h-full flex flex-col justify-between">
          <button
            type="button"
            onClick={onSelectUnpaidOnly}
            className="text-left outline-none focus-visible:ring-2 focus-visible:ring-ring rounded cursor-pointer"
          >
            <StatsTitle>Open Balance</StatsTitle>
            <StatsValue
              className={cn(summary?.currencyMismatch && 'text-warning')}
            >
              {summary
                ? summary.currencyMismatch
                  ? 'Mixed'
                  : formatOrderMoney(summary.unpaidBalanceTotal, currency)
                : '—'}
            </StatsValue>
          </button>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.72rem] text-muted-foreground">
            {summary && summary.deliveryIssuesCount > 0 ? (
              <button
                type="button"
                onClick={() => onSelectQueue('DELIVERY_ISSUES')}
                className="text-destructive font-medium hover:underline cursor-pointer font-mono tabular-nums"
              >
                {summary.deliveryIssuesCount} delivery issue
                {summary.deliveryIssuesCount === 1 ? '' : 's'}
              </button>
            ) : (
              <button
                type="button"
                onClick={onSelectUnpaidOnly}
                className="hover:text-foreground hover:underline cursor-pointer"
              >
                {summary
                  ? `${summary.pickupActiveCount} active pickup`
                  : 'View unpaid orders'}
              </button>
            )}
          </div>
        </div>
      </StatsCard>
    </Stats>
  );
}
