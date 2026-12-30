'use client';

import { SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import type {
  ManualOrderLocationOptionDto,
  OrderListSortDto,
  OrderTagDto,
} from '@maevelle/contracts';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { SearchInput } from '@/components/ui/search-input';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';

import {
  dhakaDateKey,
  dhakaDaysAgoKey,
  enumLabel,
  ORDER_DELIVERY_METHODS,
  ORDER_DELIVERY_STATUSES,
  ORDER_FULFILLMENT_STATUSES,
  ORDER_GIFT_FILTERS,
  ORDER_PAGE_SIZES,
  ORDER_PAYMENT_METHODS,
  ORDER_PAYMENT_STATUSES,
  ORDER_RISK_LEVELS,
  ORDER_SALES_CHANNELS,
  ORDER_SORT_OPTIONS,
  ORDER_SOURCES,
  ORDER_STATUSES,
} from './order-list-constants';
import type { OrdersListFilterValues } from './use-orders-list';

function FilterFieldsGrid({
  filters,
  tags,
  locations,
  onChange,
  idPrefix,
}: {
  readonly filters: OrdersListFilterValues;
  readonly tags: readonly OrderTagDto[];
  readonly locations: readonly ManualOrderLocationOptionDto[];
  readonly onChange: (changes: Record<string, string | undefined>) => void;
  readonly idPrefix: string;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-status`} className="text-xs text-muted-foreground">
          Order State
        </Label>
        <NativeSelect
          id={`${idPrefix}-status`}
          value={filters.status}
          onChange={(e) => onChange({ status: e.target.value, page: '1' })}
        >
          {ORDER_STATUSES.map((v) => (
            <NativeSelectOption key={v} value={v}>
              {enumLabel(v)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-payment`} className="text-xs text-muted-foreground">
          Payment Status
        </Label>
        <NativeSelect
          id={`${idPrefix}-payment`}
          value={filters.paymentStatus}
          onChange={(e) => onChange({ paymentStatus: e.target.value, page: '1' })}
        >
          {ORDER_PAYMENT_STATUSES.map((v) => (
            <NativeSelectOption key={v} value={v}>
              {enumLabel(v)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-fulfillment`} className="text-xs text-muted-foreground">
          Fulfillment
        </Label>
        <NativeSelect
          id={`${idPrefix}-fulfillment`}
          value={filters.fulfillmentStatus}
          onChange={(e) => onChange({ fulfillmentStatus: e.target.value, page: '1' })}
        >
          {ORDER_FULFILLMENT_STATUSES.map((v) => (
            <NativeSelectOption key={v} value={v}>
              {enumLabel(v)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-delivery`} className="text-xs text-muted-foreground">
          Delivery Status
        </Label>
        <NativeSelect
          id={`${idPrefix}-delivery`}
          value={filters.deliveryStatus}
          onChange={(e) => onChange({ deliveryStatus: e.target.value, page: '1' })}
        >
          {ORDER_DELIVERY_STATUSES.map((v) => (
            <NativeSelectOption key={v} value={v}>
              {enumLabel(v)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-delivery-method`} className="text-xs text-muted-foreground">
          Delivery Method
        </Label>
        <NativeSelect
          id={`${idPrefix}-delivery-method`}
          value={filters.deliveryMethod}
          onChange={(e) => onChange({ deliveryMethod: e.target.value, page: '1' })}
        >
          {ORDER_DELIVERY_METHODS.map((v) => (
            <NativeSelectOption key={v} value={v}>
              {enumLabel(v)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      {locations.length > 0 ? (
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-pickup-loc`} className="text-xs text-muted-foreground">
            Pickup Location
          </Label>
          <NativeSelect
            id={`${idPrefix}-pickup-loc`}
            value={filters.pickupLocationId}
            onChange={(e) => onChange({ pickupLocationId: e.target.value, page: '1' })}
          >
            <NativeSelectOption value="">All locations</NativeSelectOption>
            {locations.map((loc) => (
              <NativeSelectOption key={loc.id} value={loc.id}>
                {loc.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      ) : null}

      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-payment-method`} className="text-xs text-muted-foreground">
          Payment Method
        </Label>
        <NativeSelect
          id={`${idPrefix}-payment-method`}
          value={filters.paymentMethod}
          onChange={(e) => onChange({ paymentMethod: e.target.value, page: '1' })}
        >
          {ORDER_PAYMENT_METHODS.map((v) => (
            <NativeSelectOption key={v} value={v}>
              {enumLabel(v)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-channel`} className="text-xs text-muted-foreground">
          Sales Channel
        </Label>
        <NativeSelect
          id={`${idPrefix}-channel`}
          value={filters.salesChannel}
          onChange={(e) => onChange({ salesChannel: e.target.value, page: '1' })}
        >
          {ORDER_SALES_CHANNELS.map((v) => (
            <NativeSelectOption key={v} value={v}>
              {enumLabel(v)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-source`} className="text-xs text-muted-foreground">
          Order Source
        </Label>
        <NativeSelect
          id={`${idPrefix}-source`}
          value={filters.source}
          onChange={(e) => onChange({ source: e.target.value, page: '1' })}
        >
          {ORDER_SOURCES.map((v) => (
            <NativeSelectOption key={v} value={v}>
              {enumLabel(v)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-risk`} className="text-xs text-muted-foreground">
          Risk Level
        </Label>
        <NativeSelect
          id={`${idPrefix}-risk`}
          value={filters.riskLevel}
          onChange={(e) => onChange({ riskLevel: e.target.value, page: '1' })}
        >
          {ORDER_RISK_LEVELS.map((v) => (
            <NativeSelectOption key={v} value={v}>
              {enumLabel(v)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-gift`} className="text-xs text-muted-foreground">
          Gift Orders
        </Label>
        <NativeSelect
          id={`${idPrefix}-gift`}
          value={filters.gift}
          onChange={(e) => onChange({ isGift: e.target.value, page: '1' })}
        >
          {ORDER_GIFT_FILTERS.map((v) => (
            <NativeSelectOption key={v} value={v}>
              {enumLabel(v)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      {tags.length > 0 ? (
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-tag`} className="text-xs text-muted-foreground">
            Tag
          </Label>
          <NativeSelect
            id={`${idPrefix}-tag`}
            value={filters.tagId}
            onChange={(e) => onChange({ tagId: e.target.value, page: '1' })}
          >
            <NativeSelectOption value="">All tags</NativeSelectOption>
            {tags.map((t) => (
              <NativeSelectOption key={t.id} value={t.id}>
                {t.label ?? t.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      ) : null}

      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-from`} className="text-xs text-muted-foreground">
          From (Dhaka)
        </Label>
        <Input
          id={`${idPrefix}-from`}
          type="date"
          value={filters.from}
          max={filters.to || undefined}
          onChange={(e) => onChange({ from: e.target.value, page: '1' })}
          className="h-9 bg-card font-mono text-sm"
        />
      </div>

      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-to`} className="text-xs text-muted-foreground">
          To (Dhaka)
        </Label>
        <Input
          id={`${idPrefix}-to`}
          type="date"
          value={filters.to}
          min={filters.from || undefined}
          onChange={(e) => onChange({ to: e.target.value, page: '1' })}
          className="h-9 bg-card font-mono text-sm"
        />
      </div>
    </div>
  );
}

export function OrdersFilterBar({
  query,
  onQueryChange,
  filters,
  tags,
  locations,
  customerChipLabel,
  advancedFilterCount,
  hasFilters,
  onChange,
  onClearAll,
}: {
  readonly query: string;
  readonly onQueryChange: (value: string) => void;
  readonly filters: OrdersListFilterValues;
  readonly tags: readonly OrderTagDto[];
  readonly locations: readonly ManualOrderLocationOptionDto[];
  readonly customerChipLabel?: string | null;
  readonly advancedFilterCount: number;
  readonly hasFilters: boolean;
  readonly onChange: (changes: Record<string, string | undefined>) => void;
  readonly onClearAll: () => void;
}) {
  const [desktopExpanded, setDesktopExpanded] = useState(advancedFilterCount > 0);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (advancedFilterCount > 0) setDesktopExpanded(true);
  }, [advancedFilterCount]);

  // Press "/" anywhere outside text controls to focus the orders search bar.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      searchInputRef.current?.focus();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const activeChips: { key: string; label: string; onRemove: () => void }[] = [];
  if (filters.unpaidOnly) {
    activeChips.push({
      key: 'unpaidOnly',
      label: 'Open balance only',
      onRemove: () => onChange({ unpaidOnly: undefined, page: '1' }),
    });
  }
  if (filters.status !== 'ALL') {
    activeChips.push({
      key: 'status',
      label: `Order: ${enumLabel(filters.status)}`,
      onRemove: () => onChange({ status: undefined, page: '1' }),
    });
  }
  if (filters.paymentStatus !== 'ALL') {
    activeChips.push({
      key: 'paymentStatus',
      label: `Payment: ${enumLabel(filters.paymentStatus)}`,
      onRemove: () => onChange({ paymentStatus: undefined, page: '1' }),
    });
  }
  if (filters.fulfillmentStatus !== 'ALL') {
    activeChips.push({
      key: 'fulfillmentStatus',
      label: `Fulfillment: ${enumLabel(filters.fulfillmentStatus)}`,
      onRemove: () => onChange({ fulfillmentStatus: undefined, page: '1' }),
    });
  }
  if (filters.deliveryStatus !== 'ALL') {
    activeChips.push({
      key: 'deliveryStatus',
      label: `Delivery: ${enumLabel(filters.deliveryStatus)}`,
      onRemove: () => onChange({ deliveryStatus: undefined, page: '1' }),
    });
  }
  if (filters.deliveryMethod !== 'ALL') {
    activeChips.push({
      key: 'deliveryMethod',
      label: `Method: ${enumLabel(filters.deliveryMethod)}`,
      onRemove: () => onChange({ deliveryMethod: undefined, page: '1' }),
    });
  }
  if (filters.pickupLocationId) {
    const loc = locations.find((l) => l.id === filters.pickupLocationId);
    activeChips.push({
      key: 'pickupLocationId',
      label: `Location: ${loc?.name ?? 'Selected'}`,
      onRemove: () => onChange({ pickupLocationId: undefined, page: '1' }),
    });
  }
  if (filters.paymentMethod !== 'ALL') {
    activeChips.push({
      key: 'paymentMethod',
      label: `Pay via: ${enumLabel(filters.paymentMethod)}`,
      onRemove: () => onChange({ paymentMethod: undefined, page: '1' }),
    });
  }
  if (filters.salesChannel !== 'ALL') {
    activeChips.push({
      key: 'salesChannel',
      label: `Channel: ${enumLabel(filters.salesChannel)}`,
      onRemove: () => onChange({ salesChannel: undefined, page: '1' }),
    });
  }
  if (filters.source !== 'ALL') {
    activeChips.push({
      key: 'source',
      label: `Source: ${enumLabel(filters.source)}`,
      onRemove: () => onChange({ source: undefined, page: '1' }),
    });
  }
  if (filters.gift !== 'ALL') {
    activeChips.push({
      key: 'isGift',
      label: enumLabel(filters.gift),
      onRemove: () => onChange({ isGift: undefined, page: '1' }),
    });
  }
  if (filters.riskLevel !== 'ALL') {
    activeChips.push({
      key: 'riskLevel',
      label: `Risk: ${enumLabel(filters.riskLevel)}`,
      onRemove: () => onChange({ riskLevel: undefined, page: '1' }),
    });
  }
  if (filters.tagId) {
    const tag = tags.find((t) => t.id === filters.tagId);
    activeChips.push({
      key: 'tagId',
      label: `Tag: ${tag?.label ?? tag?.name ?? 'Selected'}`,
      onRemove: () => onChange({ tagId: undefined, page: '1' }),
    });
  }
  if (filters.from || filters.to) {
    activeChips.push({
      key: 'dates',
      label: `Date: ${filters.from || '…'} → ${filters.to || '…'}`,
      onRemove: () => onChange({ from: undefined, to: undefined, page: '1' }),
    });
  }
  if (filters.customerId) {
    activeChips.push({
      key: 'customerId',
      label: customerChipLabel ? `Customer: ${customerChipLabel}` : 'Customer filter',
      onRemove: () => onChange({ customerId: undefined, page: '1' }),
    });
  }

  const today = dhakaDateKey();
  const yesterday = dhakaDaysAgoKey(1);
  const last7From = dhakaDaysAgoKey(6);
  const last30From = dhakaDaysAgoKey(29);

  return (
    <section
      className="space-y-3 rounded-xl border border-border bg-card p-3.5 sm:p-4"
      aria-label="Order search and filters"
    >
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex-1 max-w-lg">
          <SearchInput
            ref={searchInputRef}
            value={query}
            onChange={onQueryChange}
            onClear={() => onQueryChange('')}
            shortcut="/"
            placeholder="Search ref, order #, customer, phone, email…"
            aria-label="Search orders"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <Label htmlFor="orders-sort" className="sr-only">
              Sort orders
            </Label>
            <NativeSelect
              id="orders-sort"
              value={filters.sort}
              onChange={(e) => onChange({ sort: e.target.value as OrderListSortDto, page: '1' })}
              className="w-[144px]"
            >
              {ORDER_SORT_OPTIONS.map((opt) => (
                <NativeSelectOption key={opt.value} value={opt.value}>
                  {opt.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>

          <div className="hidden sm:flex items-center gap-1.5">
            <Label htmlFor="orders-page-size" className="sr-only">
              Rows per page
            </Label>
            <NativeSelect
              id="orders-page-size"
              value={String(filters.pageSize)}
              onChange={(e) => onChange({ pageSize: e.target.value, page: '1' })}
              className="w-[104px] font-mono tabular-nums"
            >
              {ORDER_PAGE_SIZES.map((sz) => (
                <NativeSelectOption key={sz} value={String(sz)}>
                  {sz} / page
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>

          <Button
            variant={desktopExpanded ? 'secondary' : 'outline'}
            size="default"
            className="hidden md:inline-flex"
            onClick={() => setDesktopExpanded((prev) => !prev)}
          >
            <SlidersHorizontal className="mr-1.5 size-4" aria-hidden="true" />
            Filters
            {advancedFilterCount > 0 ? (
              <Badge variant="secondary" className="ml-1.5 font-mono tabular-nums">
                {advancedFilterCount}
              </Badge>
            ) : null}
          </Button>

          <Button
            variant={advancedFilterCount > 0 ? 'secondary' : 'outline'}
            size="default"
            className="md:hidden"
            onClick={() => setMobileSheetOpen(true)}
          >
            <SlidersHorizontal className="mr-1.5 size-4" aria-hidden="true" />
            Filters
            {advancedFilterCount > 0 ? (
              <Badge variant="secondary" className="ml-1.5 font-mono tabular-nums">
                {advancedFilterCount}
              </Badge>
            ) : null}
          </Button>

          {hasFilters ? (
            <Button variant="ghost" size="default" onClick={onClearAll}>
              <X className="mr-1 size-4" aria-hidden="true" />
              Clear
            </Button>
          ) : null}
        </div>
      </div>

      {desktopExpanded ? (
        <div className="hidden md:block space-y-3 border-t border-border pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-medium text-muted-foreground mr-1">Quick dates:</span>
            <Button
              type="button"
              variant={filters.from === today && filters.to === today ? 'secondary' : 'outline'}
              size="sm"
              onClick={() => onChange({ from: today, to: today, page: '1' })}
            >
              Today
            </Button>
            <Button
              type="button"
              variant={
                filters.from === yesterday && filters.to === yesterday ? 'secondary' : 'outline'
              }
              size="sm"
              onClick={() => onChange({ from: yesterday, to: yesterday, page: '1' })}
            >
              Yesterday
            </Button>
            <Button
              type="button"
              variant={
                filters.from === last7From && filters.to === today ? 'secondary' : 'outline'
              }
              size="sm"
              onClick={() => onChange({ from: last7From, to: today, page: '1' })}
            >
              Last 7 days
            </Button>
            <Button
              type="button"
              variant={
                filters.from === last30From && filters.to === today ? 'secondary' : 'outline'
              }
              size="sm"
              onClick={() => onChange({ from: last30From, to: today, page: '1' })}
            >
              Last 30 days
            </Button>
          </div>
          <FilterFieldsGrid
            filters={filters}
            tags={tags}
            locations={locations}
            onChange={onChange}
            idPrefix="orders-desktop"
          />
        </div>
      ) : null}

      {activeChips.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {activeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={chip.onRemove}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted cursor-pointer"
              aria-label={`Remove filter ${chip.label}`}
            >
              <span>{chip.label}</span>
              <X className="size-3 text-muted-foreground" aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : null}

      <Sheet open={mobileSheetOpen} onOpenChange={setMobileSheetOpen}>
        <SheetContent side="bottom" className="max-h-[88dvh]">
          <SheetHeader>
            <SheetTitle>Filter Orders</SheetTitle>
            <SheetDescription>
              Narrow orders by lifecycle state, payment, delivery, location, tag, or Dhaka date.
            </SheetDescription>
          </SheetHeader>
          <SheetBody className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                variant={filters.from === today && filters.to === today ? 'secondary' : 'outline'}
                size="sm"
                onClick={() => onChange({ from: today, to: today, page: '1' })}
              >
                Today
              </Button>
              <Button
                type="button"
                variant={
                  filters.from === yesterday && filters.to === yesterday ? 'secondary' : 'outline'
                }
                size="sm"
                onClick={() => onChange({ from: yesterday, to: yesterday, page: '1' })}
              >
                Yesterday
              </Button>
              <Button
                type="button"
                variant={
                  filters.from === last7From && filters.to === today ? 'secondary' : 'outline'
                }
                size="sm"
                onClick={() => onChange({ from: last7From, to: today, page: '1' })}
              >
                Last 7d
              </Button>
              <Button
                type="button"
                variant={
                  filters.from === last30From && filters.to === today ? 'secondary' : 'outline'
                }
                size="sm"
                onClick={() => onChange({ from: last30From, to: today, page: '1' })}
              >
                Last 30d
              </Button>
            </div>
            <div className="space-y-1">
              <Label htmlFor="orders-mobile-page-size" className="text-xs text-muted-foreground">
                Rows per page
              </Label>
              <NativeSelect
                id="orders-mobile-page-size"
                value={String(filters.pageSize)}
                onChange={(e) => onChange({ pageSize: e.target.value, page: '1' })}
              >
                {ORDER_PAGE_SIZES.map((sz) => (
                  <NativeSelectOption key={sz} value={String(sz)}>
                    {sz} per page
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <FilterFieldsGrid
              filters={filters}
              tags={tags}
              locations={locations}
              onChange={onChange}
              idPrefix="orders-mobile"
            />
          </SheetBody>
          <SheetFooter className="flex-row justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onClearAll();
                setMobileSheetOpen(false);
              }}
            >
              Clear all
            </Button>
            <Button type="button" onClick={() => setMobileSheetOpen(false)}>
              Done
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </section>
  );
}
