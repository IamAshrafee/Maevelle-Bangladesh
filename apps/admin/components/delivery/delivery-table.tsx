'use client';

import React from 'react';
import Link from 'next/link';
import { ExternalLink, FilterX, Loader2, Truck } from 'lucide-react';
import type { DeliveryDto } from '@maevelle/contracts';

import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { DeliveryOutcomeBadge, DeliveryStatusBadge } from './delivery-status-badges';
import { formatDeliveryMoney } from './delivery-formatters';

interface DeliveryTableProps {
  readonly items: readonly DeliveryDto[];
  readonly loading: boolean;
  readonly selectedId?: string | undefined;
  readonly onSelectDelivery: (id: string) => void;
  readonly checkedIds: Set<string>;
  readonly onToggleCheck: (id: string) => void;
  readonly onToggleCheckAll: () => void;
  readonly page: number;
  readonly totalPages: number;
  readonly totalCount: number;
  readonly pageSize: number;
  readonly onPageChange: (page: number) => void;
  readonly hasActiveFilters?: boolean;
  readonly onResetFilters?: () => void;
}

export function DeliveryTable({
  items,
  loading,
  selectedId,
  onSelectDelivery,
  checkedIds,
  onToggleCheck,
  onToggleCheckAll,
  page,
  totalPages,
  totalCount,
  pageSize,
  onPageChange,
  hasActiveFilters = false,
  onResetFilters,
}: DeliveryTableProps) {
  const allChecked = items.length > 0 && items.every((i) => checkedIds.has(i.id));
  const someChecked = items.some((i) => checkedIds.has(i.id)) && !allChecked;

  const startRecord = (page - 1) * pageSize + 1;
  const endRecord = Math.min(page * pageSize, totalCount);

  return (
    <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
      {loading ? (
        <div className="flex items-center justify-center p-12 text-muted-foreground text-xs gap-2">
          <Loader2 className="size-4 animate-spin text-primary" /> Loading shipments…
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center p-12 text-center text-muted-foreground">
          {hasActiveFilters ? (
            <>
              <FilterX className="size-8 opacity-40 mb-2 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">No matching shipments found.</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                No deliveries match your current search query or status filter.
              </p>
              {onResetFilters ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={onResetFilters}
                  className="mt-3 gap-1.5"
                >
                  Clear all filters
                </Button>
              ) : null}
            </>
          ) : (
            <>
              <Truck className="size-8 opacity-20 mb-2" />
              <p className="text-sm font-medium text-foreground">No deliveries recorded yet.</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                Deliveries are prepared from packed fulfillments once orders are verified.
              </p>
              <Button
                render={<Link href="/fulfillments" />}
                size="sm"
                variant="outline"
                className="mt-3"
              >
                Go to Fulfillments
              </Button>
            </>
          )}
        </div>
      ) : (
        <>
          <Table density="compact" stickyHeader>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 px-3">
                  <input
                    type="checkbox"
                    checked={allChecked}
                    ref={(el) => {
                      if (el) el.indeterminate = someChecked;
                    }}
                    onChange={onToggleCheckAll}
                    aria-label="Select all deliveries on page"
                    className="size-3.5 rounded border-muted-foreground/30 text-primary cursor-pointer"
                  />
                </TableHead>
                <TableHead>Delivery / Fulfillment</TableHead>
                <TableHead>Order</TableHead>
                <TableHead>Recipient</TableHead>
                <TableHead>Carrier & Tracking</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">COD Amount</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => {
                const isSelected = item.id === selectedId;
                const isChecked = checkedIds.has(item.id);
                const carrier =
                  item.manualCarrierName || item.activeBooking?.providerCode || 'Unassigned';
                const tracking =
                  item.trackingReference ||
                  item.activeBooking?.trackingNumber ||
                  item.activeBooking?.status ||
                  '—';

                return (
                  <TableRow
                    key={item.id}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-primary/5 font-medium'
                        : isChecked
                          ? 'bg-muted/30'
                          : 'hover:bg-muted/40'
                    }`}
                    onClick={() => onSelectDelivery(item.id)}
                  >
                    <TableCell className="w-10 px-3" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => onToggleCheck(item.id)}
                        aria-label={`Select delivery ${item.deliveryNumber}`}
                        className="size-3.5 rounded border-muted-foreground/30 text-primary cursor-pointer"
                      />
                    </TableCell>
                    <TableCell>
                      <span className="font-semibold text-foreground font-mono">
                        {item.deliveryNumber}
                      </span>
                      <span className="block text-[11px] text-muted-foreground font-mono">
                        {item.fulfillmentNumber}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Link
                        href={`/orders/${item.orderId}`}
                        onClick={(e) => e.stopPropagation()}
                        className="text-primary hover:underline font-mono text-xs flex items-center gap-1"
                      >
                        {item.orderNumber}
                        <ExternalLink className="size-2.5 opacity-60" />
                      </Link>
                    </TableCell>
                    <TableCell className="text-xs">
                      <p className="font-medium text-foreground">{item.recipient.name}</p>
                      <p className="text-[11px] text-muted-foreground font-mono">
                        {item.recipient.phone}
                      </p>
                    </TableCell>
                    <TableCell className="text-xs">
                      <p className="font-medium text-foreground">{carrier}</p>
                      <p className="text-[11px] font-mono text-muted-foreground truncate max-w-32">
                        {tracking}
                      </p>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-1 items-start">
                        <DeliveryStatusBadge status={item.operationalStatus} />
                        <DeliveryOutcomeBadge outcome={item.outcomeStatus} />
                      </div>
                    </TableCell>
                    <TableCell className="text-right text-xs font-mono tabular-nums font-medium">
                      {item.cod.required ? (
                        formatDeliveryMoney(item.cod.expectedAmount, item.cod.currency)
                      ) : (
                        <span className="text-muted-foreground text-[11px]">Prepaid</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                      <Button
                        variant={isSelected ? 'default' : 'ghost'}
                        size="xs"
                        onClick={() => onSelectDelivery(item.id)}
                      >
                        Details
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>

          {/* Pagination Bar */}
          <div className="flex items-center justify-between border-t px-4 py-2.5 text-xs text-muted-foreground bg-card">
            <span>
              Showing <strong className="font-mono text-foreground">{totalCount === 0 ? 0 : startRecord}</strong>–
              <strong className="font-mono text-foreground">{endRecord}</strong> of{' '}
              <strong className="font-mono text-foreground">{totalCount}</strong> shipments
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="xs"
                onClick={() => onPageChange(page - 1)}
                disabled={page <= 1}
              >
                Previous
              </Button>
              <span className="font-mono text-[11px]">
                Page {page} of {Math.max(1, totalPages)}
              </span>
              <Button
                variant="outline"
                size="xs"
                onClick={() => onPageChange(page + 1)}
                disabled={page >= totalPages}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
