'use client';

import React, { useEffect, useState } from 'react';
import { Printer, Search, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';

interface DeliveryToolbarProps {
  readonly query: string;
  readonly onQueryChange: (q: string) => void;
  readonly statusFilter: string;
  readonly onStatusFilterChange: (status: string) => void;
  readonly totalItemsCount: number;
  readonly selectedCount: number;
  readonly onClearSelection: () => void;
  readonly onBatchPrint: () => void;
}

export function DeliveryToolbar({
  query,
  onQueryChange,
  statusFilter,
  onStatusFilterChange,
  totalItemsCount,
  selectedCount,
  onClearSelection,
  onBatchPrint,
}: DeliveryToolbarProps) {
  const [localQuery, setLocalQuery] = useState(query);

  useEffect(() => {
    setLocalQuery(query);
  }, [query]);

  useEffect(() => {
    const handler = setTimeout(() => {
      if (localQuery !== query) {
        onQueryChange(localQuery);
      }
    }, 300);
    return () => clearTimeout(handler);
  }, [localQuery, onQueryChange, query]);

  const handleClear = () => {
    setLocalQuery('');
    onQueryChange('');
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Search Input with Debounce */}
        <div className="flex flex-1 items-center gap-2 min-w-64 max-w-md">
          <div className="relative w-full">
            <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
            <Input
              placeholder="Search delivery #, order #, recipient, carrier, tracking…"
              value={localQuery}
              onChange={(e) => setLocalQuery(e.target.value)}
              className="pl-8 pr-8 text-xs h-9 bg-card"
            />
            {localQuery ? (
              <button
                type="button"
                onClick={handleClear}
                className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                aria-label="Clear search"
              >
                <X className="size-3.5" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Status Filter */}
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground whitespace-nowrap">Status:</span>
          <NativeSelect
            value={statusFilter}
            onChange={(e) => onStatusFilterChange(e.target.value)}
            className="w-auto h-9 text-xs bg-card"
          >
            <NativeSelectOption value="ALL">All Statuses ({totalItemsCount})</NativeSelectOption>
            <NativeSelectOption value="READY">Needs Booking</NativeSelectOption>
            <NativeSelectOption value="BOOKING">Booking</NativeSelectOption>
            <NativeSelectOption value="BOOKED">Booked</NativeSelectOption>
            <NativeSelectOption value="HANDED_OVER">Handed Over</NativeSelectOption>
            <NativeSelectOption value="IN_TRANSIT">In Transit</NativeSelectOption>
            <NativeSelectOption value="OUT_FOR_DELIVERY">Out for Delivery</NativeSelectOption>
            <NativeSelectOption value="DELIVERED">Delivered</NativeSelectOption>
            <NativeSelectOption value="FAILED">Delivery Failed</NativeSelectOption>
            <NativeSelectOption value="RTO_INITIATED">RTO Initiated</NativeSelectOption>
            <NativeSelectOption value="RETURNING">Returning</NativeSelectOption>
            <NativeSelectOption value="RETURNED_TO_ORIGIN">Returned to Origin</NativeSelectOption>
            <NativeSelectOption value="LOST">Lost</NativeSelectOption>
            <NativeSelectOption value="DAMAGED">Damaged</NativeSelectOption>
            <NativeSelectOption value="CANCELLED">Cancelled</NativeSelectOption>
          </NativeSelect>
        </div>
      </div>

      {/* Floating Bulk Action Bar when rows are checked */}
      {selectedCount > 0 ? (
        <div className="flex items-center justify-between rounded-lg border border-primary/20 bg-primary/5 p-2.5 px-3 text-xs shadow-xs animate-in fade-in-50">
          <span className="font-medium text-foreground">
            <strong className="font-mono text-primary">{selectedCount}</strong> shipment
            {selectedCount > 1 ? 's' : ''} selected
          </span>
          <div className="flex items-center gap-2">
            <Button
              size="xs"
              variant="outline"
              onClick={onBatchPrint}
              className="gap-1.5 text-xs"
            >
              <Printer className="size-3.5" /> Batch Print Labels
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={onClearSelection}
              className="text-muted-foreground text-xs"
            >
              Deselect All
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
