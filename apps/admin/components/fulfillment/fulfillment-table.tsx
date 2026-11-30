'use client';

import React from 'react';
import Link from 'next/link';
import {
  Boxes,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  MapPin,
  Package,
  Printer,
  Truck,
  User,
  Warehouse,
} from 'lucide-react';
import type { FulfillmentDto } from '@maevelle/contracts';

import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/page-shell';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { TableSkeletonRows } from '@/components/ui/table-skeleton';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { formatMoney, formatQuantity } from '@/lib/format/numbers';
import { cn } from '@/lib/utils';

import { FulfillmentStatusBadge } from '../delivery/delivery-status-badges';

interface FulfillmentTableProps {
  readonly items: readonly FulfillmentDto[];
  readonly loading: boolean;
  readonly selectedId?: string | undefined;
  readonly onSelectFulfillment: (id: string) => void;
  readonly onPrintPicklist?: (fulfillment: FulfillmentDto) => void;
  readonly hasActiveFilters?: boolean;
  readonly onResetFilters?: () => void;
  readonly onCreateNew?: () => void;
  readonly page?: number;
  readonly pageSize?: number;
  readonly onPageChange?: (page: number) => void;
}

function formatDate(value?: string | null): string {
  if (!value) return '—';
  try {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return value;
    return new Intl.DateTimeFormat('en-BD', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(d);
  } catch {
    return value;
  }
}

export function FulfillmentTable({
  items,
  loading,
  selectedId,
  onSelectFulfillment,
  onPrintPicklist,
  hasActiveFilters,
  onResetFilters,
  onCreateNew,
  page = 1,
  pageSize = 20,
  onPageChange,
}: FulfillmentTableProps) {
  if (loading) {
    return (
      <div className="rounded-xl border border-border/80 bg-card overflow-hidden shadow-2xs">
        <Table density="compact">
          <TableHeader>
            <TableRow>
              <TableHead className="w-36">Fulfillment #</TableHead>
              <TableHead>Order & Value</TableHead>
              <TableHead>Customer / City</TableHead>
              <TableHead>Warehouse</TableHead>
              <TableHead className="text-center">Items</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Delivery</TableHead>
              <TableHead className="text-right w-24">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableSkeletonRows columns={8} rows={6} />
          </TableBody>
        </Table>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-border/80 bg-card p-8 shadow-2xs">
        <EmptyState
          icon={Boxes}
          title={hasActiveFilters ? 'No matching fulfillments' : 'No fulfillments yet'}
          description={
            hasActiveFilters
              ? 'Try adjusting your search query, status tab, or warehouse filter to see more items.'
              : 'Create a fulfillment from an unfulfilled order to start warehouse picking and dispatch.'
          }
          action={
            hasActiveFilters ? (
              <Button variant="outline" size="sm" onClick={onResetFilters}>
                Clear All Filters
              </Button>
            ) : onCreateNew ? (
              <Button size="sm" onClick={onCreateNew} className="gap-1.5">
                <Package className="size-4" /> Create First Fulfillment
              </Button>
            ) : undefined
          }
        />
      </div>
    );
  }

  // Client-side pagination calculations
  const totalCount = items.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalCount);
  const paginatedItems = items.slice(startIndex, endIndex);

  return (
    <TooltipProvider>
      <div className="rounded-xl border border-border/80 bg-card overflow-hidden shadow-2xs">
        {/* Table View */}
        <div className="overflow-x-auto touch-pan-x">
          <Table density="compact" stickyHeader className="min-w-[760px] lg:min-w-full">
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40 border-b border-border/80">
                <TableHead className="w-44 font-semibold text-foreground py-3">
                  Fulfillment
                </TableHead>
                <TableHead className="font-semibold text-foreground py-3">Order & Amount</TableHead>
                <TableHead className="font-semibold text-foreground py-3">Destination</TableHead>
                <TableHead className="font-semibold text-foreground py-3">Warehouse</TableHead>
                <TableHead className="text-center font-semibold text-foreground py-3">
                  Qty / Lines
                </TableHead>
                <TableHead className="font-semibold text-foreground py-3">Status</TableHead>
                <TableHead className="font-semibold text-foreground py-3">Consignment</TableHead>
                <TableHead className="text-right font-semibold text-foreground w-28 py-3">
                  Actions
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedItems.map((item) => {
                const isSelected = item.id === selectedId;
                const totalUnits =
                  item.totalUnits ??
                  item.lines.reduce((acc, l) => acc + (Number(l.quantity) || 0), 0);
                const recipientName = item.recipient?.name;
                const recipientCity = item.recipient?.city || item.recipient?.district;
                const hasDelivery = Boolean(item.delivery);

                return (
                  <TableRow
                    key={item.id}
                    onClick={() => onSelectFulfillment(item.id)}
                    className={cn(
                      'cursor-pointer transition-colors group select-none min-h-[48px]',
                      isSelected
                        ? 'bg-primary/10 ring-1 ring-inset ring-primary/40'
                        : 'hover:bg-muted/30 active:bg-muted/50',
                    )}
                  >
                    {/* Fulfillment # */}
                    <TableCell className="py-3">
                      <div className="flex flex-col">
                        <span className="font-mono text-xs font-semibold text-foreground group-hover:text-primary transition-colors">
                          {item.fulfillmentNumber}
                        </span>
                        <span className="text-[11px] text-muted-foreground mt-0.5">
                          {formatDate(item.createdAt)}
                        </span>
                      </div>
                    </TableCell>

                    {/* Order # & Amount */}
                    <TableCell className="py-3">
                      <div className="flex flex-col gap-0.5">
                        <Link
                          href={`/orders/${item.orderId}`}
                          onClick={(e) => e.stopPropagation()}
                          className="font-mono text-xs font-medium text-primary hover:underline inline-flex items-center gap-1 w-fit"
                          title="Open commercial order"
                        >
                          {item.orderNumber}
                          <ExternalLink className="size-2.5 opacity-60" />
                        </Link>
                        {item.totalAmount ? (
                          <span className="text-[11px] text-muted-foreground font-mono tabular-nums">
                            {formatMoney(item.totalAmount)}{' '}
                            {item.paymentMethod ? (
                              <span className="font-sans text-[10px] uppercase font-semibold text-muted-foreground/80">
                                · {item.paymentMethod}
                              </span>
                            ) : null}
                          </span>
                        ) : null}
                      </div>
                    </TableCell>

                    {/* Customer & City */}
                    <TableCell className="py-3">
                      {recipientName ? (
                        <div className="flex flex-col">
                          <span className="text-xs font-medium text-foreground truncate max-w-[160px] flex items-center gap-1">
                            <User className="size-3 text-muted-foreground shrink-0" />
                            {recipientName}
                          </span>
                          {recipientCity ? (
                            <span className="text-[11px] text-muted-foreground truncate max-w-[160px] flex items-center gap-1 mt-0.5">
                              <MapPin className="size-2.5 text-muted-foreground shrink-0" />
                              {recipientCity}
                            </span>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground italic">—</span>
                      )}
                    </TableCell>

                    {/* Warehouse */}
                    <TableCell className="py-3">
                      <span className="text-xs text-muted-foreground flex items-center gap-1 truncate max-w-[140px]">
                        <Warehouse className="size-3 text-muted-foreground shrink-0" />
                        {item.locationName}
                      </span>
                    </TableCell>

                    {/* Quantity / Lines */}
                    <TableCell className="py-3 text-center">
                      <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                        {formatQuantity(totalUnits)}
                      </span>
                      <span className="block text-[10px] text-muted-foreground">
                        {item.lines.length} {item.lines.length === 1 ? 'line' : 'lines'}
                      </span>
                    </TableCell>

                    {/* Fulfillment Status */}
                    <TableCell className="py-3">
                      <FulfillmentStatusBadge status={item.status} />
                    </TableCell>

                    {/* Delivery / Logistics */}
                    <TableCell className="py-3">
                      {hasDelivery && item.delivery ? (
                        <div className="flex flex-col gap-0.5">
                          <Link
                            href={`/deliveries?search=${encodeURIComponent(
                              item.delivery.deliveryNumber,
                            )}`}
                            onClick={(e) => e.stopPropagation()}
                            className="font-mono text-[11px] text-primary hover:underline flex items-center gap-1 w-fit"
                          >
                            <Truck className="size-3 text-muted-foreground" />
                            {item.delivery.deliveryNumber}
                          </Link>
                          {item.delivery.courierName ? (
                            <span className="text-[10px] text-muted-foreground truncate max-w-[120px]">
                              {item.delivery.courierName}
                              {item.delivery.trackingReference
                                ? ` · ${item.delivery.trackingReference}`
                                : ''}
                            </span>
                          ) : (
                            <span className="text-[10px] text-muted-foreground">
                              {item.delivery.operationalStatus}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-muted-foreground/60 italic">
                          Not prepared
                        </span>
                      )}
                    </TableCell>

                    {/* Actions */}
                    <TableCell className="py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {onPrintPicklist ? (
                          <Tooltip>
                            <TooltipTrigger render={<span />}>
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onPrintPicklist(item);
                                }}
                                className="size-8 text-muted-foreground hover:text-foreground"
                                aria-label="Print picklist"
                              >
                                <Printer className="size-4" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent side="left" className="text-xs">
                              Print Picklist
                            </TooltipContent>
                          </Tooltip>
                        ) : null}

                        <Button
                          variant={isSelected ? 'default' : 'ghost'}
                          size="xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectFulfillment(item.id);
                          }}
                          className="h-8 text-xs px-2.5 gap-1"
                        >
                          <span>View</span>
                          <ChevronRight className="size-3.5 opacity-60" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        {/* Pagination Controls */}
        {totalCount > pageSize ? (
          <div className="flex flex-col sm:flex-row items-center justify-between border-t border-border/80 px-4 py-3 text-xs text-muted-foreground bg-card gap-2 select-none">
            <span className="text-[11px]">
              Showing <strong className="font-mono text-foreground">{startIndex + 1}</strong>–
              <strong className="font-mono text-foreground">{endIndex}</strong> of{' '}
              <strong className="font-mono text-foreground">{totalCount}</strong> fulfillments
            </span>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => onPageChange?.(currentPage - 1)}
                disabled={currentPage <= 1}
                className="gap-1 h-7 text-xs bg-card"
              >
                <ChevronLeft className="size-3.5" /> Previous
              </Button>

              <span className="font-mono text-[11px] px-1">
                Page <strong className="text-foreground">{currentPage}</strong> of{' '}
                <strong className="text-foreground">{totalPages}</strong>
              </span>

              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => onPageChange?.(currentPage + 1)}
                disabled={currentPage >= totalPages}
                className="gap-1 h-7 text-xs bg-card"
              >
                Next <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </TooltipProvider>
  );
}
