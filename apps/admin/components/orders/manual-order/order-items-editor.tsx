'use client';

import * as React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Box,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Warehouse,
  X,
} from 'lucide-react';
import type {
  ManualOrderLocationStockBreakdownDto,
  ManualOrderVariantOptionDto,
  ManualOrderVariantPageDto,
} from '@maevelle/contracts';

import { ADMIN_MOTION, AnimatePresence, motion } from '@/components/motion/motion-primitives';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { fetchApiData } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  formatBdtAmount,
  formatBdtFromMinor,
  formatDecimal4Plain,
  isValidNonNegativeDecimal,
  multiplyDecimal4Minor,
  parseDecimal4,
  sanitizeDecimalInput,
  type EditableOrderLine,
} from './types';

function ProductThumb({
  src,
  sizeClass,
}: {
  readonly src: string | null | undefined;
  readonly sizeClass: string;
}) {
  const [broken, setBroken] = React.useState(false);
  if (!src || broken) {
    return (
      <div
        className={cn(
          'flex shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground',
          sizeClass,
        )}
      >
        <Box className="size-4" aria-hidden="true" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      onError={() => setBroken(true)}
      className={cn(
        'shrink-0 rounded-lg border border-border bg-muted object-cover',
        sizeClass,
      )}
    />
  );
}

function OtherLocationsPopover({
  locations,
  onSwitchLocation,
  disabled,
}: {
  readonly locations: readonly ManualOrderLocationStockBreakdownDto[];
  readonly onSwitchLocation?: ((locationId: string) => void) | undefined;
  readonly disabled?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    function onOutside(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [open]);

  if (locations.length === 0) return null;
  const totalOther = locations.reduce((sum, loc) => sum + loc.availableQuantity, 0);

  return (
    <div ref={ref} className="relative inline-block">
      <button
        type="button"
        disabled={disabled}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-[10px] font-medium text-foreground transition-colors hover:bg-warning/25"
      >
        <Warehouse className="size-3 text-warning" aria-hidden="true" />
        <span className="tabular-nums">
          {totalOther} at {locations.length} other warehouse{locations.length === 1 ? '' : 's'}
        </span>
      </button>

      <AnimatePresence>
        {open ? (
          <motion.div
            key="other-loc-popover"
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={ADMIN_MOTION.micro}
            className="absolute left-0 top-full z-40 mt-1.5 w-64 rounded-xl border border-border bg-popover p-2 shadow-lg"
          >
            <p className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Available elsewhere
            </p>
            <div className="space-y-1">
              {locations.map((loc) => (
                <div
                  key={loc.locationId}
                  className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-2 py-1.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{loc.locationName}</p>
                    <p className="font-mono text-[10px] text-muted-foreground tabular-nums">
                      {loc.code} · {loc.availableQuantity} avail.
                    </p>
                  </div>
                  {onSwitchLocation ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-6 gap-1 px-2 text-[10px]"
                      onClick={(event) => {
                        event.stopPropagation();
                        onSwitchLocation(loc.locationId);
                        setOpen(false);
                      }}
                    >
                      Use
                      <ArrowRight className="size-2.5" aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

interface OrderItemsEditorProps {
  readonly locationId: string;
  readonly locationName: string;
  readonly currency: string;
  readonly lines: readonly EditableOrderLine[];
  readonly onAddVariant: (variant: ManualOrderVariantOptionDto) => void;
  readonly onUpdateLine: (
    key: string,
    changes: Partial<Pick<EditableOrderLine, 'quantity' | 'unitPrice'>>,
  ) => void;
  readonly onRemoveLine: (key: string) => void;
  readonly onRefreshVariantsStock?: (updated: readonly ManualOrderVariantOptionDto[]) => void;
  readonly onSwitchLocation?: ((locationId: string) => void) | undefined;
  readonly disabled?: boolean;
}

export function OrderItemsEditor({
  locationId,
  locationName,
  currency,
  lines,
  onAddVariant,
  onUpdateLine,
  onRemoveLine,
  onRefreshVariantsStock,
  onSwitchLocation,
  disabled = false,
}: OrderItemsEditorProps) {
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [results, setResults] = React.useState<readonly ManualOrderVariantOptionDto[]>([]);
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [totalMatches, setTotalMatches] = React.useState(0);

  const containerRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listboxId = React.useId();

  const lineQtyByVariant = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const line of lines) {
      map.set(line.variant.id, (map.get(line.variant.id) ?? 0) + (Number(line.quantity) || 0));
    }
    return map;
  }, [lines]);

  // Fetch matching variants when search is open
  React.useEffect(() => {
    if (!searchOpen) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          currency,
          page: '1',
          pageSize: '20',
        });
        if (locationId) params.set('locationId', locationId);
        if (searchQuery.trim()) params.set('q', searchQuery.trim());
        const page = await fetchApiData<ManualOrderVariantPageDto>(
          `/admin/orders/manual/variants?${params.toString()}`,
          { signal: controller.signal },
        );
        setResults(page.items ?? []);
        setTotalMatches(page.pagination?.totalItems ?? 0);
        setActiveIndex(0);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Products could not be loaded.');
        setResults([]);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, searchQuery.trim() ? 160 : 0);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchOpen, searchQuery, locationId, currency]);

  // Single batch request to refresh stock for all existing line items when warehouse changes
  const lastStockLocationRef = React.useRef<string>(locationId);
  const linesRef = React.useRef(lines);
  linesRef.current = lines;
  const onRefreshRef = React.useRef(onRefreshVariantsStock);
  onRefreshRef.current = onRefreshVariantsStock;

  React.useEffect(() => {
    if (!locationId || !onRefreshRef.current) return;
    if (lastStockLocationRef.current === locationId) return;
    lastStockLocationRef.current = locationId;
    const currentLines = linesRef.current;
    if (currentLines.length === 0) return;

    const controller = new AbortController();
    async function refreshBatch() {
      try {
        const ids = currentLines.map((line) => line.variant.id).join(',');
        const params = new URLSearchParams({
          locationId,
          currency,
          variantIds: ids,
        });
        const page = await fetchApiData<ManualOrderVariantPageDto>(
          `/admin/orders/manual/variants?${params.toString()}`,
          { signal: controller.signal },
        );
        if (!controller.signal.aborted && page.items?.length) {
          onRefreshRef.current?.(page.items);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    void refreshBatch();
    return () => controller.abort();
  }, [locationId, currency]);

  React.useEffect(() => {
    if (!searchOpen) return;
    function handleOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setSearchOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [searchOpen]);

  React.useEffect(() => {
    if (!searchOpen || results.length === 0) return;
    document.getElementById(`${listboxId}-option-${activeIndex}`)?.scrollIntoView({
      block: 'nearest',
    });
  }, [activeIndex, searchOpen, listboxId, results.length]);

  function handleSelectVariant(variant: ManualOrderVariantOptionDto) {
    onAddVariant(variant);
    setSearchQuery('');
    setSearchOpen(false);
  }

  function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape' || event.key === 'Tab') {
      setSearchOpen(false);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!searchOpen) setSearchOpen(true);
      else setActiveIndex((prev) => Math.min(Math.max(results.length - 1, 0), prev + 1));
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => Math.max(0, prev - 1));
      return;
    }
    if (searchOpen && event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
      return;
    }
    if (event.key === 'Enter' && searchOpen) {
      event.preventDefault();
      const trimmed = searchQuery.trim().toLowerCase();
      const exactMatch = results.find(
        (item) =>
          item.sku.toLowerCase() === trimmed ||
          (item.barcode && item.barcode.toLowerCase() === trimmed),
      );
      const chosen = exactMatch ?? results[activeIndex];
      if (chosen) handleSelectVariant(chosen);
    }
  }

  function stepQuantity(line: EditableOrderLine, delta: number) {
    const current = Math.max(1, Number.parseInt(line.quantity, 10) || 1);
    const next = Math.max(1, current + delta);
    onUpdateLine(line.key, { quantity: String(next) });
  }

  return (
    <div className="space-y-4">
      {/* Fast Search & Barcode Scan Bar */}
      <div
        ref={containerRef}
        className="relative"
        onBlur={(event) => {
          if (!containerRef.current?.contains(event.relatedTarget as Node | null)) {
            setSearchOpen(false);
          }
        }}
      >
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            ref={inputRef}
            id="manual-order-variant-search"
            type="search"
            role="combobox"
            aria-expanded={searchOpen}
            aria-autocomplete="list"
            aria-controls={searchOpen ? listboxId : undefined}
            aria-activedescendant={
              searchOpen && results[activeIndex] ? `${listboxId}-option-${activeIndex}` : undefined
            }
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            disabled={disabled}
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              if (!searchOpen) setSearchOpen(true);
            }}
            onFocus={() => setSearchOpen(true)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search products by name, SKU, barcode, size, or color…"
            className="h-11 rounded-xl bg-card pl-10 pr-10 text-base md:text-sm"
          />
          {loading ? (
            <Loader2
              className="absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-primary"
              aria-hidden="true"
            />
          ) : searchQuery ? (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                inputRef.current?.focus();
              }}
              aria-label="Clear product search"
              className="absolute top-1/2 right-2.5 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <span className="sr-only" aria-live="polite">
          {searchOpen
            ? loading
              ? 'Searching products'
              : `${results.length} product variant${results.length === 1 ? '' : 's'} shown`
            : ''}
        </span>

        <AnimatePresence>
          {searchOpen ? (
            <motion.div
              key="variant-listbox"
              id={listboxId}
              role="listbox"
              aria-label="Product variants"
              initial={{ opacity: 0, y: -6, scale: 0.99 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.99 }}
              transition={ADMIN_MOTION.fast}
              className="absolute top-full left-0 z-50 mt-1.5 w-full overflow-hidden rounded-xl border border-border bg-popover shadow-lg origin-top"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/40 px-3 py-2 text-[11px] font-medium text-muted-foreground">
                <span>
                  {totalMatches > 0
                    ? `${totalMatches} active variant${totalMatches === 1 ? '' : 's'}${locationName ? ` · stock at ${locationName}` : ''}`
                    : locationName
                      ? `Stock shown for ${locationName}`
                      : 'Select a stock location to view branch stock'}
                </span>
                <span className="hidden sm:inline">↑↓ navigate · Enter to add</span>
              </div>

              <div className="max-h-80 overflow-y-auto overscroll-contain p-1.5">
                {error ? (
                  <div className="rounded-lg bg-destructive/10 px-3 py-4 text-center text-xs text-destructive">
                    {error}
                  </div>
                ) : loading && results.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
                    <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
                    Searching catalog…
                  </div>
                ) : results.length === 0 ? (
                  <div className="space-y-1 px-3 py-8 text-center">
                    <Box className="mx-auto size-7 text-muted-foreground/40" aria-hidden="true" />
                    <p className="text-sm font-medium text-foreground">No matching products found</p>
                    <p className="text-xs text-muted-foreground">
                      Try another product name, SKU, color, size, or barcode.
                    </p>
                  </div>
                ) : (
                  results.map((variant, index) => {
                    const isActive = index === activeIndex;
                    const existingQty = lineQtyByVariant.get(variant.id) ?? 0;
                    const locStock = variant.availableQuantity;
                    const isOutHere = locStock !== null && locStock <= 0;
                    const isLowHere = locStock !== null && locStock > 0 && locStock <= 5;
                    const otherList = variant.otherLocations ?? [];

                    return (
                      <button
                        key={variant.id}
                        id={`${listboxId}-option-${index}`}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        tabIndex={-1}
                        onMouseDown={(event) => event.preventDefault()}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={() => handleSelectVariant(variant)}
                        className={cn(
                          'flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors',
                          isActive ? 'bg-muted/80' : 'hover:bg-muted/50',
                          existingQty > 0 && 'ring-1 ring-primary/25 ring-inset',
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <ProductThumb src={variant.primaryImageUrl} sizeClass="size-11" />
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-sm font-medium text-foreground">
                                {variant.productTitle}
                              </span>
                              {existingQty > 0 ? (
                                <Badge variant="default" className="h-4 px-1.5 text-[10px] tabular-nums">
                                  In order ×{existingQty}
                                </Badge>
                              ) : null}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                              {variant.optionSummary ? (
                                <span className="font-medium text-foreground/80">
                                  {variant.optionSummary}
                                </span>
                              ) : variant.variantTitle ? (
                                <span>{variant.variantTitle}</span>
                              ) : null}
                              <span className="font-mono text-[11px]">SKU: {variant.sku}</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              {locStock !== null ? (
                                <span
                                  className={cn(
                                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums',
                                    isOutHere
                                      ? 'bg-destructive/10 text-destructive'
                                      : isLowHere
                                        ? 'bg-warning/15 text-foreground'
                                        : 'bg-success/10 text-success',
                                  )}
                                >
                                  <span
                                    className={cn(
                                      'size-1.5 rounded-full',
                                      isOutHere
                                        ? 'bg-destructive'
                                        : isLowHere
                                          ? 'bg-warning'
                                          : 'bg-success',
                                    )}
                                    aria-hidden="true"
                                  />
                                  {isOutHere ? '0 in stock here' : `${locStock} available`}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] font-medium text-muted-foreground tabular-nums">
                                  {variant.totalAvailableAllLocations} total stock
                                </span>
                              )}
                              {isOutHere && otherList.length > 0 ? (
                                <span className="text-[10px] font-medium text-warning">
                                  {otherList.reduce((s, l) => s + l.availableQuantity, 0)} elsewhere
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          {variant.unitPrice ? (
                            <div className="space-y-0.5">
                              <p className="font-mono text-sm font-semibold text-foreground tabular-nums">
                                {formatBdtAmount(variant.unitPrice, currency)}
                              </p>
                              {variant.compareAtPrice &&
                              parseDecimal4(variant.compareAtPrice) >
                                parseDecimal4(variant.unitPrice) ? (
                                <p className="font-mono text-[11px] text-muted-foreground line-through tabular-nums">
                                  {formatBdtAmount(variant.compareAtPrice, currency)}
                                </p>
                              ) : null}
                            </div>
                          ) : (
                            <span className="text-[11px] font-medium text-warning">No price</span>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      {/* Selected Line Items */}
      {lines.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/15 px-4 py-10 text-center">
          <div className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <Box className="size-5" aria-hidden="true" />
          </div>
          <div className="space-y-0.5">
            <p className="text-sm font-medium text-foreground">No items added yet</p>
            <p className="text-xs text-muted-foreground">
              Search by product name, SKU, or barcode above to add items. Available stock and price
              fill in automatically.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() => {
              setSearchOpen(true);
              inputRef.current?.focus();
            }}
            className="mt-1 gap-1.5"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            Browse products
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <AnimatePresence initial={false}>
            {lines.map((line, index) => {
              const qty = Math.max(0, Number.parseInt(line.quantity, 10) || 0);
              const locStock = line.variant.availableQuantity;
              const exceedsStock = locStock !== null && qty > locStock;
              const isOutHere = locStock !== null && locStock <= 0;
              const isPriceValid = isValidNonNegativeDecimal(line.unitPrice);
              const unitPriceMinor = isPriceValid ? parseDecimal4(line.unitPrice) : 0n;
              const catalogPriceMinor = line.catalogUnitPrice
                ? parseDecimal4(line.catalogUnitPrice)
                : null;
              const costMinor = line.variant.estimatedCostAmount
                ? parseDecimal4(line.variant.estimatedCostAmount)
                : null;
              const isBelowCost = isPriceValid && costMinor !== null && costMinor > 0n && unitPriceMinor < costMinor;
              const isFreeItem = isPriceValid && unitPriceMinor === 0n;
              const priceDiffMinor =
                isPriceValid && catalogPriceMinor !== null ? unitPriceMinor - catalogPriceMinor : 0n;
              const hasPriceChanged = isPriceValid && catalogPriceMinor !== null && priceDiffMinor !== 0n;
              const missingPrice = !line.unitPrice.trim();
              const lineTotalMinor = isPriceValid
                ? multiplyDecimal4Minor(line.quantity || '0', line.unitPrice)
                : 0n;

              return (
                <motion.div
                  key={line.key}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, height: 0, marginTop: 0, overflow: 'hidden' }}
                  transition={ADMIN_MOTION.panel}
                  className={cn(
                    'rounded-xl border bg-card p-3.5 transition-colors',
                    exceedsStock || missingPrice || !isPriceValid
                      ? 'border-destructive/40 bg-destructive/5'
                      : 'border-border',
                  )}
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    {/* Product identity & live stock */}
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <ProductThumb src={line.variant.primaryImageUrl} sizeClass="size-14" />
                      <div className="min-w-0 space-y-1">
                        <span className="block text-sm font-semibold leading-tight text-foreground">
                          {line.variant.productTitle}
                        </span>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                          {line.variant.optionSummary ? (
                            <span className="font-medium text-foreground/80">
                              {line.variant.optionSummary}
                            </span>
                          ) : line.variant.variantTitle ? (
                            <span>{line.variant.variantTitle}</span>
                          ) : null}
                          <span className="font-mono text-[11px]">SKU: {line.variant.sku}</span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {locStock !== null ? (
                            <span
                              className={cn(
                                'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums',
                                exceedsStock || isOutHere
                                  ? 'bg-destructive/15 text-destructive'
                                  : locStock <= 5
                                    ? 'bg-warning/15 text-foreground'
                                    : 'bg-success/10 text-success',
                              )}
                            >
                              <span
                                className={cn(
                                  'size-1.5 rounded-full',
                                  exceedsStock || isOutHere
                                    ? 'bg-destructive'
                                    : locStock <= 5
                                      ? 'bg-warning'
                                      : 'bg-success',
                                )}
                                aria-hidden="true"
                              />
                              {isOutHere ? 'Out of stock here' : `${locStock} available`}
                              {line.variant.reservedQuantity && line.variant.reservedQuantity > 0
                                ? ` (${line.variant.reservedQuantity} reserved)`
                                : ''}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                              {line.variant.totalAvailableAllLocations} total across warehouses
                            </span>
                          )}

                          {(exceedsStock || isOutHere) &&
                          line.variant.otherLocations &&
                          line.variant.otherLocations.length > 0 ? (
                            <OtherLocationsPopover
                              locations={line.variant.otherLocations}
                              onSwitchLocation={onSwitchLocation}
                              disabled={disabled}
                            />
                          ) : null}

                          {exceedsStock ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-destructive">
                              <AlertTriangle className="size-3" aria-hidden="true" />
                              Only {locStock} available here
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    {/* Quantity stepper, editable Unit Price (no reason required!), Line Total, Remove */}
                    <div className="flex flex-wrap items-end justify-between gap-3 border-t border-border/60 pt-3 sm:flex-nowrap lg:justify-end lg:border-t-0 lg:pt-0">
                      {/* Quantity Stepper */}
                      <div className="space-y-1">
                        <label
                          htmlFor={`qty-${line.key}`}
                          className="block text-[11px] font-medium text-muted-foreground"
                        >
                          Qty
                        </label>
                        <div className="inline-flex h-9 items-center rounded-lg border border-input bg-card">
                          <button
                            type="button"
                            disabled={disabled || qty <= 1}
                            onClick={() => stepQuantity(line, -1)}
                            aria-label={`Decrease quantity for ${line.variant.productTitle}`}
                            className="flex size-9 items-center justify-center rounded-l-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
                          >
                            <Minus className="size-3.5" aria-hidden="true" />
                          </button>
                          <input
                            id={`qty-${line.key}`}
                            type="text"
                            inputMode="numeric"
                            disabled={disabled}
                            value={line.quantity}
                            onChange={(event) => {
                              const digits = event.target.value.replace(/[^\d]/g, '');
                              onUpdateLine(line.key, { quantity: digits || '' });
                            }}
                            onBlur={() => {
                              const parsed = Number.parseInt(line.quantity, 10);
                              onUpdateLine(line.key, {
                                quantity: !Number.isFinite(parsed) || parsed < 1 ? '1' : String(parsed),
                              });
                            }}
                            className="h-full w-12 bg-transparent text-center font-mono text-sm font-medium text-foreground tabular-nums outline-none"
                          />
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => stepQuantity(line, 1)}
                            aria-label={`Increase quantity for ${line.variant.productTitle}`}
                            className="flex size-9 items-center justify-center rounded-r-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
                          >
                            <Plus className="size-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      {/* Editable Unit Price — auto-filled, freely editable, NO override reason */}
                      <div className="w-32 space-y-1 sm:w-36">
                        <div className="flex items-center justify-between gap-1">
                          <label
                            htmlFor={`price-${line.key}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Unit price ({currency})
                          </label>
                          {hasPriceChanged && line.catalogUnitPrice ? (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateLine(line.key, {
                                  unitPrice: formatDecimal4Plain(parseDecimal4(line.catalogUnitPrice)),
                                })
                              }
                              title={`Reset to catalog price (${formatBdtAmount(line.catalogUnitPrice, currency)})`}
                              className="inline-flex items-center gap-0.5 text-[10px] font-medium text-primary hover:underline"
                            >
                              <RotateCcw className="size-2.5" aria-hidden="true" />
                              Reset
                            </button>
                          ) : null}
                        </div>
                        <Input
                          id={`price-${line.key}`}
                          type="text"
                          inputMode="decimal"
                          disabled={disabled}
                          value={line.unitPrice}
                          onChange={(event) => {
                            onUpdateLine(line.key, {
                              unitPrice: sanitizeDecimalInput(event.target.value, 4),
                            });
                          }}
                          placeholder={
                            line.catalogUnitPrice
                              ? formatDecimal4Plain(parseDecimal4(line.catalogUnitPrice))
                              : 'Enter price'
                          }
                          aria-invalid={!isPriceValid || undefined}
                          className="h-9 bg-card font-mono text-sm tabular-nums"
                        />
                        {missingPrice ? (
                          <p className="text-[10px] leading-none text-destructive">Price required</p>
                        ) : !isPriceValid ? (
                          <p className="text-[10px] leading-none text-destructive">Invalid price</p>
                        ) : isFreeItem ? (
                          <p className="text-[10px] font-medium leading-none text-warning">
                            Free item (৳0)
                          </p>
                        ) : isBelowCost ? (
                          <p className="font-mono text-[10px] font-medium leading-none text-destructive tabular-nums">
                            Below cost ({formatBdtAmount(line.variant.estimatedCostAmount, currency)})
                          </p>
                        ) : hasPriceChanged ? (
                          <p
                            className={cn(
                              'font-mono text-[10px] leading-none tabular-nums',
                              priceDiffMinor > 0n ? 'text-info' : 'text-warning',
                            )}
                          >
                            {priceDiffMinor > 0n ? '+' : '−'}
                            {formatBdtFromMinor(
                              priceDiffMinor < 0n ? -priceDiffMinor : priceDiffMinor,
                              currency,
                            )}{' '}
                            vs catalog
                          </p>
                        ) : line.catalogUnitPrice ? (
                          <p className="font-mono text-[10px] leading-none text-muted-foreground tabular-nums">
                            Catalog price
                          </p>
                        ) : null}
                      </div>

                      {/* Line Total */}
                      <div className="min-w-[84px] space-y-1 text-right">
                        <span className="block text-[11px] font-medium text-muted-foreground">
                          Line total
                        </span>
                        <p className="flex h-9 items-center justify-end font-mono text-sm font-semibold text-foreground tabular-nums">
                          {formatBdtFromMinor(lineTotalMinor, currency)}
                        </p>
                      </div>

                      {/* Remove Button */}
                      <div className="flex h-9 items-center">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          disabled={disabled}
                          aria-label={`Remove ${line.variant.productTitle} item ${index + 1}`}
                          onClick={() => onRemoveLine(line.key)}
                          className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>

          <div className="flex items-center justify-between pt-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled}
              onClick={() => {
                setSearchOpen(true);
                inputRef.current?.focus();
              }}
              className="gap-1.5"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              Add another item
            </Button>
            <p className="text-xs text-muted-foreground tabular-nums">
              {lines.length} SKU{lines.length === 1 ? '' : 's'} ·{' '}
              {lines.reduce((sum, line) => sum + (Number.parseInt(line.quantity, 10) || 0), 0)}{' '}
              total units
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
