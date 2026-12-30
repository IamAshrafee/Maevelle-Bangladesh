'use client';

import React, { useEffect, useRef, useState } from 'react';
import { FilterX, Printer, Search, X } from 'lucide-react';
import type { CourierAccountDto } from '@maevelle/contracts';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

const QUICK_FILTERS = [
  { id: 'ALL', label: 'All' },
  { id: 'READY', label: 'Needs Booking' },
  { id: 'ACTIVE_TRANSIT', label: 'In Transit' },
  { id: 'DELIVERED', label: 'Delivered' },
  { id: 'ISSUES_RTO', label: 'Issues & RTO' },
] as const;

interface DeliveryToolbarProps {
  readonly query: string;
  readonly onQueryChange: (q: string) => void;
  readonly statusFilter: string;
  readonly onStatusFilterChange: (status: string) => void;
  readonly carrierFilter?: string;
  readonly onCarrierFilterChange?: (carrier: string) => void;
  readonly methodFilter?: string;
  readonly onMethodFilterChange?: (methodCode: string) => void;
  readonly courierAccounts?: readonly CourierAccountDto[];
  readonly totalItemsCount: number;
  readonly selectedCount: number;
  readonly onClearSelection: () => void;
  readonly onBatchPrint: () => void;
  readonly onResetFilters?: () => void;
}

export function DeliveryToolbar({
  query,
  onQueryChange,
  statusFilter,
  onStatusFilterChange,
  carrierFilter = 'ALL',
  onCarrierFilterChange,
  methodFilter = 'ALL',
  onMethodFilterChange,
  totalItemsCount,
  selectedCount,
  onClearSelection,
  onBatchPrint,
  onResetFilters,
}: DeliveryToolbarProps) {
  const [localQuery, setLocalQuery] = useState(query);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setLocalQuery(query);
  }, [query]);

  // Debounced search query propagation
  useEffect(() => {
    const handler = setTimeout(() => {
      if (localQuery !== query) {
        onQueryChange(localQuery);
      }
    }, 280);
    return () => clearTimeout(handler);
  }, [localQuery, onQueryChange, query]);

  // Keyboard shortcut: Press "/" to focus search bar
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleClear = () => {
    setLocalQuery('');
    onQueryChange('');
  };

  const hasActiveFilters = Boolean(
    localQuery.trim() ||
    (statusFilter && statusFilter !== 'ALL') ||
    (carrierFilter && carrierFilter !== 'ALL') ||
    (methodFilter && methodFilter !== 'ALL'),
  );

  return (
    <TooltipProvider>
      <div className="space-y-3">
        {/* Top Filter Bar: Quick segmented pills & Search input */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          {/* Quick status pill filters (scrollable on mobile) */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
            {QUICK_FILTERS.map((f) => {
              const isActive = statusFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onStatusFilterChange(f.id)}
                  className={cn(
                    'text-xs font-medium px-3 py-1.5 rounded-full whitespace-nowrap transition-colors select-none',
                    isActive
                      ? 'bg-primary text-primary-foreground shadow-2xs font-semibold'
                      : 'bg-muted/50 hover:bg-muted text-muted-foreground hover:text-foreground',
                  )}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          {/* Right side: Method, Carrier & Detailed status selects */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onMethodFilterChange ? (
              <NativeSelect
                value={methodFilter}
                onChange={(e) => onMethodFilterChange(e.target.value)}
                className="h-9 text-xs bg-card w-auto max-w-44"
                aria-label="Filter by delivery method"
              >
                <NativeSelectOption value="ALL">All Methods</NativeSelectOption>
                <NativeSelectOption value="HOME_DELIVERY">Home Delivery</NativeSelectOption>
                <NativeSelectOption value="CUSTOMER_PICKUP">Customer Pickup</NativeSelectOption>
              </NativeSelect>
            ) : null}

            {/* Carrier Filter (if accounts or manual exist) */}
            {onCarrierFilterChange ? (
              <NativeSelect
                value={carrierFilter}
                onChange={(e) => onCarrierFilterChange(e.target.value)}
                className="h-9 text-xs bg-card w-auto max-w-44"
                aria-label="Filter by carrier"
              >
                <NativeSelectOption value="ALL">All Carriers</NativeSelectOption>
                <NativeSelectOption value="PATHAO">Pathao Courier</NativeSelectOption>
                <NativeSelectOption value="STEADFAST">Steadfast</NativeSelectOption>
                <NativeSelectOption value="MANUAL">Manual Fleet / Rider</NativeSelectOption>
              </NativeSelect>
            ) : null}

            {/* Granular status select for deep logistics filtering */}
            <NativeSelect
              value={statusFilter}
              onChange={(e) => onStatusFilterChange(e.target.value)}
              className="h-9 text-xs bg-card w-auto"
              aria-label="Detailed status filter"
            >
              <NativeSelectOption value="ALL">All Statuses ({totalItemsCount})</NativeSelectOption>
              <NativeSelectOption value="READY">Needs Booking</NativeSelectOption>
              <NativeSelectOption value="READY_FOR_PICKUP">Ready for Pickup</NativeSelectOption>
              <NativeSelectOption value="BOOKING">Booking</NativeSelectOption>
              <NativeSelectOption value="BOOKED">Booked / Ready for Handover</NativeSelectOption>
              <NativeSelectOption value="HANDED_OVER">Handed Over to Courier</NativeSelectOption>
              <NativeSelectOption value="IN_TRANSIT">In Transit</NativeSelectOption>
              <NativeSelectOption value="OUT_FOR_DELIVERY">Out for Delivery</NativeSelectOption>
              <NativeSelectOption value="DELIVERED">Delivered</NativeSelectOption>
              <NativeSelectOption value="FAILED">Delivery Failed</NativeSelectOption>
              <NativeSelectOption value="RTO_INITIATED">RTO Initiated</NativeSelectOption>
              <NativeSelectOption value="RETURNING">Returning to Origin</NativeSelectOption>
              <NativeSelectOption value="RETURNED_TO_ORIGIN">Returned to Origin</NativeSelectOption>
              <NativeSelectOption value="LOST">Lost Consignment</NativeSelectOption>
              <NativeSelectOption value="DAMAGED">Damaged</NativeSelectOption>
              <NativeSelectOption value="CANCELLED">Cancelled</NativeSelectOption>
            </NativeSelect>

            {/* Clear All Filters */}
            {hasActiveFilters && onResetFilters ? (
              <Tooltip>
                <TooltipTrigger render={<div />}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={onResetFilters}
                    className="h-9 px-2 text-muted-foreground hover:text-foreground text-xs gap-1"
                    aria-label="Reset all filters"
                  >
                    <FilterX className="size-3.5" />
                    <span className="hidden md:inline">Reset</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="text-xs">
                  Reset search query and status filters
                </TooltipContent>
              </Tooltip>
            ) : null}
          </div>
        </div>

        {/* Second Row: Full-width responsive Search bar with shortcut hint */}
        <div className="relative w-full">
          <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground pointer-events-none" />
          <Input
            ref={searchInputRef}
            placeholder="Search delivery consignment #, order #, recipient name, phone, carrier or tracking code… (Press '/' to focus)"
            value={localQuery}
            onChange={(e) => setLocalQuery(e.target.value)}
            className="pl-9 pr-9 text-xs h-9 bg-card w-full"
          />
          {localQuery ? (
            <button
              type="button"
              onClick={handleClear}
              className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground p-0.5 rounded transition-colors"
              aria-label="Clear search"
            >
              <X className="size-4" />
            </button>
          ) : (
            <kbd className="absolute right-3 top-2.5 hidden sm:inline-block pointer-events-none text-[10px] text-muted-foreground font-mono bg-muted/60 px-1.5 py-0.5 rounded border border-border">
              /
            </kbd>
          )}
        </div>

        {/* Floating Bulk Action Bar when items are checked */}
        {selectedCount > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/20 bg-primary/5 p-2.5 px-4 text-xs shadow-2xs animate-in fade-in-50 duration-150">
            <span className="font-medium text-foreground">
              <strong className="font-mono text-primary font-bold">{selectedCount}</strong> shipment
              {selectedCount > 1 ? 's' : ''} selected
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={onBatchPrint}
                className="gap-1.5 text-xs bg-card"
              >
                <Printer className="size-3.5 text-primary" /> Batch Print Labels ({selectedCount})
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={onClearSelection}
                className="text-muted-foreground hover:text-foreground text-xs"
              >
                Deselect All
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </TooltipProvider>
  );
}
