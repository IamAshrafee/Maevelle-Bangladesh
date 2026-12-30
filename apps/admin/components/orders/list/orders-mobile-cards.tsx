'use client';

import { ArrowRight, Copy, PackageSearch } from 'lucide-react';
import Link from 'next/link';

import type { OrderSummaryDto, PaginatedEnvelope } from '@maevelle/contracts';

import { formatOrderDateTime, formatOrderMoney } from '@/components/orders/workspace/order-formatters';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { EmptyState, ErrorState } from '@/components/ui/page-shell';
import { CardSkeletonStack } from '@/components/ui/table-skeleton';
import { cn } from '@/lib/utils';

import { enumLabel, listPaymentMethodLabel } from './order-list-constants';
import {
  copyOrderValue,
  OrderBalanceNote,
  OrderDestinationLine,
  OrderRiskBadge,
  OrderRowActions,
  OrderTagsRow,
  type OrderRowActionHandlers,
} from './order-row-helpers';

export function OrdersMobileCards({
  orders,
  state,
  isRefreshing,
  errorMessage,
  hasFilters,
  isOutOfRange,
  selectedIds,
  actionHandlers,
  onToggleSelect,
  onRetry,
  onClearFilters,
  onGoToFirstPage,
}: {
  readonly orders: PaginatedEnvelope<OrderSummaryDto> | null;
  readonly state: 'loading' | 'ready' | 'error';
  readonly isRefreshing: boolean;
  readonly errorMessage: string;
  readonly hasFilters: boolean;
  readonly isOutOfRange: boolean;
  readonly selectedIds: ReadonlySet<string>;
  readonly actionHandlers: OrderRowActionHandlers;
  readonly onToggleSelect: (orderId: string, checked: boolean) => void;
  readonly onRetry: () => void;
  readonly onClearFilters: () => void;
  readonly onGoToFirstPage: () => void;
}) {
  if (state === 'error' && !orders) {
    return (
      <div className="lg:hidden">
        <ErrorState
          title="Could not load orders"
          message={errorMessage || 'Please check your connection and try again.'}
          onRetry={onRetry}
        />
      </div>
    );
  }

  const items = orders?.items ?? [];

  if (state === 'loading' && !orders) {
    return (
      <div className="lg:hidden">
        <CardSkeletonStack count={4} />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="lg:hidden">
        <EmptyState
          icon={PackageSearch}
          title={
            isOutOfRange
              ? 'This page has no orders'
              : hasFilters
                ? 'No orders match these filters'
                : 'No orders yet'
          }
          description={
            isOutOfRange
              ? 'You jumped past the last page of matching results.'
              : hasFilters
                ? 'Try clearing filters or searching by order ref or phone.'
                : 'New orders will appear here.'
          }
          action={
            isOutOfRange ? (
              <Button variant="outline" size="sm" onClick={onGoToFirstPage}>
                Go to page 1
              </Button>
            ) : hasFilters ? (
              <Button variant="outline" size="sm" onClick={onClearFilters}>
                Clear all filters
              </Button>
            ) : undefined
          }
        />
      </div>
    );
  }

  return (
    <div
      className={cn(
        'lg:hidden space-y-2.5',
        (state === 'loading' || isRefreshing) && orders && 'opacity-65 transition-opacity',
      )}
    >
      {items.map((order) => {
        const ref = order.displayReference ?? order.orderNumber;
        const isSelected = selectedIds.has(order.id);
        const isRepeat = (order.customerOrderCount ?? 0) >= 2;

        return (
          <article
            key={order.id}
            className={cn(
              'rounded-xl border bg-card p-3.5 space-y-2.5 transition-colors',
              isSelected ? 'border-primary/60 bg-primary-subtle/20' : 'border-border',
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="pt-0.5">
                  <Checkbox
                    checked={isSelected}
                    onCheckedChange={(checked) => onToggleSelect(order.id, Boolean(checked))}
                    aria-label={`Select order ${ref}`}
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link
                      href={`/orders/${order.id}`}
                      className="font-mono tabular-nums font-bold text-sm text-foreground hover:text-primary"
                    >
                      {ref}
                    </Link>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="size-6 text-muted-foreground"
                      aria-label={`Copy order reference ${ref}`}
                      onClick={() => void copyOrderValue(ref, 'Order reference')}
                    >
                      <Copy className="size-3" aria-hidden="true" />
                    </Button>
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {enumLabel(order.salesChannel)}
                    </span>
                    {order.deliveryMethod === 'CUSTOMER_PICKUP' ? (
                      <span className="rounded border border-primary/30 bg-primary-subtle px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                        Pickup
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[11px] font-mono tabular-nums text-muted-foreground mt-0.5">
                    {formatOrderDateTime(order.createdAt)}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-1 shrink-0">
                <div className="text-right">
                  <div className="font-bold text-sm text-foreground font-mono tabular-nums">
                    {formatOrderMoney(order.total, order.currency)}
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    {listPaymentMethodLabel(order.paymentMethod, order.deliveryMethod)}
                  </div>
                </div>
                <OrderRowActions order={order} handlers={actionHandlers} />
              </div>
            </div>

            <div className="flex items-start justify-between gap-2 border-t border-border pt-2 text-xs">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="font-medium text-foreground truncate">
                    {order.customerName || 'Guest'}
                  </span>
                  {isRepeat ? (
                    <span className="shrink-0 rounded bg-primary-subtle px-1.5 py-0.5 text-[10px] font-semibold font-mono tabular-nums text-primary">
                      {order.customerOrderCount}×
                    </span>
                  ) : null}
                </div>
                {order.customerPhone ? (
                  <p className="font-mono tabular-nums text-muted-foreground text-[11px]">
                    {order.customerPhone}
                  </p>
                ) : null}
                <OrderDestinationLine order={order} />
              </div>

              <div className="flex flex-col items-end gap-1 shrink-0">
                <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                  {order.itemCount ?? 0} item{(order.itemCount ?? 0) === 1 ? '' : 's'}
                </span>
                <OrderRiskBadge riskLevel={order.riskLevel} />
              </div>
            </div>

            <OrderTagsRow order={order} maxVisible={3} />
            <OrderBalanceNote order={order} />

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
              <div className="flex flex-wrap gap-1">
                <StatusBadge status={order.status} />
                <StatusBadge status={order.paymentStatus} />
                <StatusBadge status={order.fulfillmentStatus} />
                <StatusBadge status={order.deliveryStatus} />
              </div>
              <Link
                href={`/orders/${order.id}`}
                className="inline-flex min-h-8 items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                Open <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
          </article>
        );
      })}
    </div>
  );
}
