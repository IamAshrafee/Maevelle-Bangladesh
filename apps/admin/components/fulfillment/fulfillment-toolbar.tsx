'use client';

import React, { useEffect, useRef, useState } from 'react';
import { FilterX, RefreshCw, RotateCcw, Search, Warehouse, X } from 'lucide-react';
import type { WarehouseLocationDto } from '@maevelle/contracts';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

export const FULFILLMENT_STATUS_FILTERS = [
  { id: 'ALL', label: 'All' },
  { id: 'READY', label: 'Ready' },
  { id: 'PICKING', label: 'Picking' },
  { id: 'PACKED', label: 'Packed' },
  { id: 'DISPATCHED', label: 'Dispatched' },
  { id: 'DRAFT', label: 'Draft' },
  { id: 'CANCELLED', label: 'Cancelled' },
] as const;

interface FulfillmentToolbarProps {
  readonly query: string;
  readonly onQueryChange: (q: string) => void;
  readonly statusFilter: string;
  readonly onStatusFilterChange: (status: string) => void;
  readonly locationFilter: string;
  readonly onLocationFilterChange: (locationId: string) => void;
  readonly locations: readonly WarehouseLocationDto[];
  readonly totalCount: number;
  readonly filteredCount: number;
  readonly loading: boolean;
  readonly onRefresh: () => void;
  readonly onResetFilters: () => void;
}

export function FulfillmentToolbar({
  query,
  onQueryChange,
  statusFilter,
  onStatusFilterChange,
  locationFilter,
  onLocationFilterChange,
  locations,
  totalCount,
  filteredCount,
  loading,
  onRefresh,
  onResetFilters,
}: FulfillmentToolbarProps) {
  const [localQuery, setLocalQuery] = useState(query);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setLocalQuery(query);
  }, [query]);

  // Debounced search
  useEffect(() => {
    const handler = setTimeout(() => {
      if (localQuery !== query) {
        onQueryChange(localQuery);
      }
    }, 250);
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

  const hasActiveFilters = query.trim() !== '' || statusFilter !== 'ALL' || locationFilter !== 'ALL';

  return (
    <TooltipProvider>
      <div className="space-y-3">
        {/* Top search & selectors row */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          {/* Search Box */}
          <div className="relative flex-1 min-w-[260px] max-w-lg">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none" />
            <Input
              ref={searchInputRef}
              type="text"
              value={localQuery}
              onChange={(e) => setLocalQuery(e.target.value)}
              placeholder="Search fulfillment #, order #, customer, phone, SKU, warehouse…"
              className="pl-9 pr-16 h-9 text-xs bg-card"
            />
            {localQuery ? (
              <button
                type="button"
                onClick={() => {
                  setLocalQuery('');
                  onQueryChange('');
                  searchInputRef.current?.focus();
                }}
                className="absolute right-8 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1"
                title="Clear search"
              >
                <X className="size-3.5" />
              </button>
            ) : null}
            <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 hidden sm:inline-flex items-center gap-0.5 rounded border border-border/80 bg-muted/60 px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground select-none pointer-events-none">
              /
            </kbd>
          </div>

          {/* Right controls: Warehouse Location + Reset + Refresh */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Warehouse location selector */}
            <div className="flex items-center gap-1.5">
              <Warehouse className="size-3.5 text-muted-foreground shrink-0 hidden sm:block" />
              <NativeSelect
                value={locationFilter}
                onChange={(e) => onLocationFilterChange(e.target.value)}
                className="h-9 text-xs w-full sm:w-44"
              >
                <NativeSelectOption value="ALL">All Warehouses</NativeSelectOption>
                {locations.map((loc) => (
                  <NativeSelectOption key={loc.id} value={loc.id}>
                    {loc.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>

            {/* Reset Filters */}
            {hasActiveFilters ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={onResetFilters}
                className="h-9 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1.5"
                title="Reset all search filters"
              >
                <FilterX className="size-3.5" />
                <span className="hidden sm:inline">Reset</span>
              </Button>
            ) : null}

            {/* Refresh */}
            <Tooltip>
              <TooltipTrigger render={<span />}>
                <Button
                  variant="outline"
                  size="icon"
                  onClick={onRefresh}
                  disabled={loading}
                  className="size-9 shrink-0"
                  aria-label="Refresh fulfillment records"
                >
                  <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="text-xs">
                Refresh records
              </TooltipContent>
            </Tooltip>
          </div>
        </div>

        {/* Quick Status Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none text-xs">
          {FULFILLMENT_STATUS_FILTERS.map((f) => {
            const isActive = statusFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => onStatusFilterChange(f.id)}
                className={cn(
                  'px-3 py-1.5 rounded-full font-medium transition-colors shrink-0 text-xs flex items-center gap-1.5',
                  isActive
                    ? 'bg-primary text-primary-foreground shadow-2xs font-semibold'
                    : 'bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground border border-border/60',
                )}
              >
                <span>{f.label}</span>
                {isActive && filteredCount !== totalCount ? (
                  <span className="text-[10px] font-mono tabular-nums opacity-90">
                    ({filteredCount})
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    </TooltipProvider>
  );
}
