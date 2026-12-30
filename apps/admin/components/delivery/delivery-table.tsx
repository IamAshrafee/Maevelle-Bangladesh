'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Boxes,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FilterX,
  PackagePlus,
  Phone,
  Truck,
} from 'lucide-react';
import type { DeliveryDto } from '@maevelle/contracts';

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
import { cn } from '@/lib/utils';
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
  readonly onPrepareDelivery?: () => void;
}

function CopyConsignmentButton({ text }: { readonly text: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    void navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <Tooltip>
      <TooltipTrigger render={<span />}>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center text-muted-foreground hover:text-foreground transition-colors p-1 rounded hover:bg-muted"
          aria-label={copied ? 'Copied' : `Copy ${text}`}
        >
          {copied ? (
            <Check className="size-3 text-success stroke-[2.5]" />
          ) : (
            <Copy className="size-3" />
          )}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="text-[11px] font-mono">
        {copied ? 'Copied to clipboard!' : `Copy: ${text}`}
      </TooltipContent>
    </Tooltip>
  );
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
  onPrepareDelivery,
}: DeliveryTableProps) {
  const allChecked = items.length > 0 && items.every((i) => checkedIds.has(i.id));
  const someChecked = items.some((i) => checkedIds.has(i.id)) && !allChecked;

  const startRecord = (page - 1) * pageSize + 1;
  const endRecord = Math.min(page * pageSize, totalCount);

  return (
    <TooltipProvider>
      <div className="rounded-xl border border-border bg-card shadow-2xs overflow-hidden">
        {loading ? (
          <div className="overflow-x-auto">
            <Table density="compact">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10 px-3" />
                  <TableHead>Delivery / Fulfillment</TableHead>
                  <TableHead>Order</TableHead>
                  <TableHead>Recipient</TableHead>
                  <TableHead>Carrier & Tracking</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">COD</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableSkeletonRows columns={8} rows={7} />
              </TableBody>
            </Table>
          </div>
        ) : items.length === 0 ? (
          <div className="p-8">
            {hasActiveFilters ? (
              <EmptyState
                icon={FilterX}
                title="No matching shipments found"
                description="No deliveries match your current search query or active status filters."
                action={
                  onResetFilters ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={onResetFilters}
                      className="gap-1.5 text-xs"
                    >
                      Clear all filters
                    </Button>
                  ) : null
                }
              />
            ) : (
              <EmptyState
                icon={Truck}
                title="No deliveries prepared yet"
                description="Deliveries are prepared from packed warehouse fulfillments once orders are verified."
                action={
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {onPrepareDelivery ? (
                      <Button
                        size="sm"
                        variant="default"
                        onClick={onPrepareDelivery}
                        className="gap-1.5 text-xs"
                      >
                        <PackagePlus className="size-3.5" /> Prepare Delivery
                      </Button>
                    ) : null}
                    <Button
                      render={<Link href="/fulfillments" />}
                      size="sm"
                      variant="outline"
                      className="gap-1.5 text-xs"
                    >
                      <Boxes className="size-3.5" /> View Fulfillments
                    </Button>
                  </div>
                }
              />
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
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
                        aria-label="Select all shipments on this page"
                        className="size-3.5 rounded border-muted-foreground/30 text-primary cursor-pointer accent-primary"
                      />
                    </TableHead>
                    <TableHead>Delivery / Consignment</TableHead>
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

                    const isPickup =
                      item.methodCode === 'CUSTOMER_PICKUP' ||
                      item.operationalStatus === 'READY_FOR_PICKUP';
                    const carrierName = isPickup
                      ? 'Customer Pickup'
                      : item.manualCarrierName ||
                        (item.activeBooking?.providerCode === 'PATHAO'
                          ? 'Pathao'
                          : item.activeBooking?.providerCode === 'STEADFAST'
                            ? 'Steadfast'
                            : item.activeBooking?.providerCode) ||
                        'Unassigned';

                    const tracking =
                      item.trackingReference ||
                      item.activeBooking?.trackingNumber ||
                      item.activeBooking?.externalConsignmentId ||
                      null;

                    return (
                      <TableRow
                        key={item.id}
                        className={cn(
                          'cursor-pointer transition-colors duration-120 text-xs',
                          isSelected
                            ? 'bg-primary/5 font-medium border-l-2 border-l-primary'
                            : isChecked
                              ? 'bg-muted/30'
                              : 'hover:bg-muted/40',
                        )}
                        onClick={() => onSelectDelivery(item.id)}
                      >
                        {/* Checkbox */}
                        <TableCell className="w-10 px-3" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => onToggleCheck(item.id)}
                            aria-label={`Select delivery ${item.deliveryNumber}`}
                            className="size-3.5 rounded border-muted-foreground/30 text-primary cursor-pointer accent-primary"
                          />
                        </TableCell>

                        {/* Delivery & Fulfillment Number */}
                        <TableCell>
                          <div className="space-y-0.5">
                            <span className="font-semibold text-foreground font-mono block">
                              {item.deliveryNumber}
                            </span>
                            <span className="text-[11px] text-muted-foreground font-mono block">
                              Fulfillment #{item.fulfillmentNumber}
                            </span>
                          </div>
                        </TableCell>

                        {/* Order Link */}
                        <TableCell>
                          <div className="flex flex-col items-start gap-1">
                            <Link
                              href={`/orders/${item.orderId}`}
                              onClick={(e) => e.stopPropagation()}
                              className="text-primary hover:underline font-mono text-xs inline-flex items-center gap-1 font-medium"
                            >
                              {item.orderNumber}
                              <ExternalLink className="size-2.5 opacity-60" />
                            </Link>
                            {isPickup ? (
                              <span className="inline-block rounded border border-primary/30 bg-primary-subtle px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                                Pickup
                              </span>
                            ) : null}
                          </div>
                        </TableCell>

                        {/* Recipient */}
                        <TableCell>
                          <div className="space-y-0.5 max-w-44">
                            <p className="font-medium text-foreground truncate">
                              {item.recipient.name}
                            </p>
                            <a
                              href={`tel:${item.recipient.phone}`}
                              onClick={(e) => e.stopPropagation()}
                              className="text-[11px] text-muted-foreground hover:text-primary font-mono inline-flex items-center gap-1"
                            >
                              <Phone className="size-2.5 opacity-70" />
                              {item.recipient.phone}
                            </a>
                          </div>
                        </TableCell>

                        {/* Carrier & Consignment */}
                        <TableCell>
                          <div className="space-y-0.5 max-w-44">
                            <span
                              className={cn(
                                'text-[11px] font-semibold block truncate',
                                carrierName === 'Unassigned'
                                  ? 'text-warning font-medium italic'
                                  : 'text-foreground',
                              )}
                            >
                              {carrierName}
                            </span>

                            {tracking ? (
                              <div className="flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
                                <span className="truncate max-w-28">{tracking}</span>
                                <CopyConsignmentButton text={tracking} />
                              </div>
                            ) : (
                              <span className="text-[10px] text-muted-foreground/70 block">
                                Pending assignment
                              </span>
                            )}
                          </div>
                        </TableCell>

                        {/* Status Badges */}
                        <TableCell>
                          <div className="flex flex-col gap-1 items-start">
                            <DeliveryStatusBadge status={item.operationalStatus} />
                            <DeliveryOutcomeBadge outcome={item.outcomeStatus} />
                          </div>
                        </TableCell>

                        {/* COD Amount */}
                        <TableCell className="text-right font-mono tabular-nums font-medium text-xs">
                          {item.cod.required ? (
                            <span className="text-foreground font-bold">
                              {formatDeliveryMoney(item.cod.expectedAmount, item.cod.currency)}
                            </span>
                          ) : (
                            <span className="text-muted-foreground text-[11px]">Prepaid (৳0)</span>
                          )}
                        </TableCell>

                        {/* Action Details */}
                        <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1">
                            {isPickup && item.operationalStatus === 'READY_FOR_PICKUP' ? (
                              <Button
                                render={<Link href={`/orders/${item.orderId}`} />}
                                variant="default"
                                size="xs"
                                className="h-7 text-xs"
                              >
                                Hand Over
                              </Button>
                            ) : null}
                            <Button
                              variant={isSelected ? 'default' : 'ghost'}
                              size="xs"
                              onClick={() => onSelectDelivery(item.id)}
                              className="h-7 text-xs"
                            >
                              {isSelected ? 'Viewing' : 'Details'}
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
            <div className="flex flex-col sm:flex-row items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground bg-card gap-2">
              <span className="text-[11px]">
                Showing{' '}
                <strong className="font-mono text-foreground">
                  {totalCount === 0 ? 0 : startRecord}
                </strong>
                –<strong className="font-mono text-foreground">{endRecord}</strong> of{' '}
                <strong className="font-mono text-foreground">{totalCount}</strong> shipments
              </span>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => onPageChange(page - 1)}
                  disabled={page <= 1}
                  className="gap-1 h-7 text-xs bg-card"
                >
                  <ChevronLeft className="size-3.5" /> Previous
                </Button>

                <span className="font-mono text-[11px] px-1">
                  Page <strong className="text-foreground">{page}</strong> of{' '}
                  <strong className="text-foreground">{Math.max(1, totalPages)}</strong>
                </span>

                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => onPageChange(page + 1)}
                  disabled={page >= totalPages}
                  className="gap-1 h-7 text-xs bg-card"
                >
                  Next <ChevronRight className="size-3.5" />
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </TooltipProvider>
  );
}
