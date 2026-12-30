'use client';

import { Copy, PackageSearch } from 'lucide-react';
import Link from 'next/link';

import type { OrderSummaryDto, PaginatedEnvelope } from '@maevelle/contracts';

import { formatOrderDateTime, formatOrderMoney } from '@/components/orders/workspace/order-formatters';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { EmptyState, ErrorState } from '@/components/ui/page-shell';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { TableSkeletonRows } from '@/components/ui/table-skeleton';
import { cn } from '@/lib/utils';

import { enumLabel, listPaymentMethodLabel } from './order-list-constants';
import {
  copyOrderValue,
  OrderBalanceNote,
  OrderDestinationLine,
  OrderItemThumbnail,
  OrderRiskBadge,
  OrderRowActions,
  OrderTagsRow,
  type OrderRowActionHandlers,
} from './order-row-helpers';

export function OrdersTable({
  orders,
  state,
  isRefreshing,
  errorMessage,
  hasFilters,
  isOutOfRange,
  selectedIds,
  actionHandlers,
  onToggleSelect,
  onToggleSelectAll,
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
  readonly onToggleSelectAll: (checked: boolean) => void;
  readonly onRetry: () => void;
  readonly onClearFilters: () => void;
  readonly onGoToFirstPage: () => void;
}) {
  if (state === 'error' && !orders) {
    return (
      <div className="hidden lg:block">
        <ErrorState
          title="Could not load orders"
          message={errorMessage || 'Please check your connection and try again.'}
          onRetry={onRetry}
        />
      </div>
    );
  }

  const items = orders?.items ?? [];
  const allSelected = items.length > 0 && items.every((item) => selectedIds.has(item.id));
  const someSelected = items.some((item) => selectedIds.has(item.id)) && !allSelected;

  if (state !== 'loading' && items.length === 0) {
    return (
      <div className="hidden lg:block">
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
                ? 'Try clearing a filter, broadening your date range, or searching by phone or order reference.'
                : 'Orders from the storefront and manual entries will appear here.'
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
    <div className="hidden lg:block">
      <Table stickyHeader density="comfortable">
        <TableHeader>
          <TableRow>
            <TableHead className="w-10">
              <Checkbox
                checked={allSelected}
                indeterminate={someSelected}
                onCheckedChange={(checked) => onToggleSelectAll(Boolean(checked))}
                aria-label="Select all orders on this page"
              />
            </TableHead>
            <TableHead className="min-w-[168px]">Order</TableHead>
            <TableHead className="min-w-[180px]">Customer &amp; Destination</TableHead>
            <TableHead className="min-w-[140px]">Items</TableHead>
            <TableHead className="w-[132px] text-right">Total &amp; Payment</TableHead>
            <TableHead className="min-w-[190px]">Lifecycle</TableHead>
            <TableHead className="w-[88px] text-right">Risk</TableHead>
            <TableHead className="w-11 text-right">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody
          className={cn(
            (state === 'loading' || isRefreshing) && orders && 'opacity-65 transition-opacity',
          )}
        >
          {state === 'loading' && !orders ? (
            <TableSkeletonRows
              columns={8}
              rows={8}
              columnWidths={[
                'w-5',
                'w-32',
                'w-36',
                'w-24',
                'w-24 ml-auto',
                'w-40',
                'w-14 ml-auto',
                'w-8 ml-auto',
              ]}
            />
          ) : (
            items.map((order) => {
              const ref = order.displayReference ?? order.orderNumber;
              const isSelected = selectedIds.has(order.id);
              const isRepeat = (order.customerOrderCount ?? 0) >= 2;

              return (
                <TableRow
                  key={order.id}
                  data-state={isSelected ? 'selected' : undefined}
                  className="hover:bg-muted/40 transition-colors"
                >
                  <TableCell className="align-top pt-4">
                    <Checkbox
                      checked={isSelected}
                      onCheckedChange={(checked) => onToggleSelect(order.id, Boolean(checked))}
                      aria-label={`Select order ${ref}`}
                    />
                  </TableCell>

                  <TableCell className="align-top whitespace-normal">
                    <div className="flex items-center gap-1">
                      <Link
                        href={`/orders/${order.id}`}
                        className="font-mono tabular-nums font-semibold text-foreground hover:text-primary transition-colors whitespace-nowrap"
                      >
                        {ref}
                      </Link>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="size-6 shrink-0 text-muted-foreground hover:text-foreground"
                        aria-label={`Copy order reference ${ref}`}
                        onClick={() => void copyOrderValue(ref, 'Order reference')}
                      >
                        <Copy className="size-3" aria-hidden="true" />
                      </Button>
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-muted-foreground whitespace-nowrap">
                      {formatOrderDateTime(order.createdAt)}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      <span className="inline-block rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        {enumLabel(order.salesChannel)}
                      </span>
                      {order.deliveryMethod === 'CUSTOMER_PICKUP' ? (
                        <span className="inline-block rounded border border-primary/30 bg-primary-subtle px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                          Pickup
                        </span>
                      ) : null}
                    </div>
                    <OrderTagsRow order={order} />
                  </TableCell>

                  <TableCell className="align-top whitespace-normal">
                    <div className="flex flex-col gap-0.5 min-w-0 max-w-[220px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-medium text-foreground truncate">
                          {order.customerName || 'Guest'}
                        </span>
                        {isRepeat ? (
                          <span
                            className="shrink-0 rounded bg-primary-subtle px-1.5 py-0.5 text-[10px] font-semibold font-mono tabular-nums text-primary"
                            title={`${order.customerOrderCount} non-cancelled orders`}
                          >
                            {order.customerOrderCount}×
                          </span>
                        ) : null}
                      </div>
                      {order.customerPhone ? (
                        <div className="flex items-center gap-1 text-xs font-mono tabular-nums text-muted-foreground">
                          <span className="truncate">{order.customerPhone}</span>
                          {!order.piiMasked ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              className="size-5 shrink-0 text-muted-foreground hover:text-foreground"
                              aria-label="Copy customer phone"
                              onClick={() =>
                                void copyOrderValue(order.customerPhone!, 'Customer phone')
                              }
                            >
                              <Copy className="size-2.5" aria-hidden="true" />
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                      <OrderDestinationLine order={order} />
                    </div>
                  </TableCell>

                  <TableCell className="align-top whitespace-normal">
                    <div className="flex items-start gap-2 min-w-0 max-w-[180px]">
                      <OrderItemThumbnail src={order.firstItemImageUrl} />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold font-mono tabular-nums text-foreground">
                          {order.itemCount ?? 0} item{(order.itemCount ?? 0) === 1 ? '' : 's'}
                        </div>
                        {order.firstItemTitle ? (
                          <p className="text-[11px] text-muted-foreground truncate">
                            {order.firstItemTitle}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </TableCell>

                  <TableCell className="align-top text-right">
                    <div className="font-semibold text-foreground font-mono tabular-nums whitespace-nowrap">
                      {formatOrderMoney(order.total, order.currency)}
                    </div>
                    <div className="text-[11px] text-muted-foreground whitespace-nowrap">
                      {listPaymentMethodLabel(order.paymentMethod, order.deliveryMethod)}
                    </div>
                    <div className="flex justify-end">
                      <OrderBalanceNote order={order} />
                    </div>
                  </TableCell>

                  <TableCell className="align-top whitespace-normal">
                    <div className="flex flex-wrap gap-1 max-w-[230px]">
                      <StatusBadge status={order.status} />
                      <StatusBadge status={order.paymentStatus} />
                      <StatusBadge status={order.fulfillmentStatus} />
                      <StatusBadge status={order.deliveryStatus} />
                    </div>
                  </TableCell>

                  <TableCell className="align-top text-right">
                    <OrderRiskBadge riskLevel={order.riskLevel} />
                  </TableCell>

                  <TableCell className="align-top text-right">
                    <OrderRowActions order={order} handlers={actionHandlers} />
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
    </div>
  );
}
