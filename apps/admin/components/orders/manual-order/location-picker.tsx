'use client';

import * as React from 'react';
import { Check, ChevronsUpDown, Warehouse } from 'lucide-react';
import type { ManualOrderLocationOptionDto } from '@maevelle/contracts';

import { ADMIN_MOTION, AnimatePresence, motion } from '@/components/motion/motion-primitives';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface LocationPickerProps {
  readonly id?: string;
  readonly locations: readonly ManualOrderLocationOptionDto[];
  readonly value: string;
  readonly onChange: (locationId: string) => void;
  readonly disabled?: boolean;
  readonly loading?: boolean;
}

function stockDotClass(availableUnits: number): string {
  if (availableUnits <= 0) return 'bg-destructive';
  if (availableUnits <= 10) return 'bg-warning';
  return 'bg-success';
}

export function LocationPicker({
  id,
  locations,
  value,
  onChange,
  disabled = false,
  loading = false,
}: LocationPickerProps) {
  const [open, setOpen] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(0);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const listboxId = React.useId();

  const selected = React.useMemo(
    () => locations.find((location) => location.id === value) ?? null,
    [locations, value],
  );

  React.useEffect(() => {
    if (!open) return;
    const currentIdx = locations.findIndex((location) => location.id === value);
    setActiveIndex(currentIdx >= 0 ? currentIdx : 0);
  }, [open, locations, value]);

  React.useEffect(() => {
    if (!open) return;
    function handleOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  React.useEffect(() => {
    if (!open || locations.length === 0) return;
    document.getElementById(`${listboxId}-option-${activeIndex}`)?.scrollIntoView({
      block: 'nearest',
    });
  }, [activeIndex, open, listboxId, locations.length]);

  function handleSelect(locationId: string) {
    onChange(locationId);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (event.key === 'Tab') {
      setOpen(false);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) setOpen(true);
      else setActiveIndex((prev) => Math.min(Math.max(locations.length - 1, 0), prev + 1));
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) setOpen(true);
      else setActiveIndex((prev) => Math.max(0, prev - 1));
      return;
    }
    if (open && event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
      return;
    }
    if (open && event.key === 'End' && locations.length > 0) {
      event.preventDefault();
      setActiveIndex(locations.length - 1);
      return;
    }
    if (open && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      const chosen = locations[activeIndex];
      if (chosen) handleSelect(chosen.id);
    }
  }

  return (
    <div
      ref={containerRef}
      className="relative w-full"
      onBlur={(event) => {
        if (!containerRef.current?.contains(event.relatedTarget as Node | null)) {
          setOpen(false);
        }
      }}
    >
      <Button
        ref={triggerRef}
        id={id}
        type="button"
        variant="outline"
        disabled={disabled || loading}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={
          open && locations[activeIndex] ? `${listboxId}-option-${activeIndex}` : undefined
        }
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        className="h-10 w-full justify-between rounded-lg bg-card px-3 font-normal"
      >
        {selected ? (
          <span className="flex min-w-0 items-center gap-2">
            <span
              className={cn('size-2 shrink-0 rounded-full', stockDotClass(selected.availableUnits))}
              aria-hidden="true"
            />
            <span className="truncate font-medium text-foreground">{selected.name}</span>
            <span className="hidden shrink-0 font-mono text-xs text-muted-foreground sm:inline">
              {selected.code}
            </span>
          </span>
        ) : (
          <span className="flex items-center gap-2 text-muted-foreground">
            <Warehouse className="size-4 shrink-0" aria-hidden="true" />
            {loading ? 'Loading stock locations…' : 'Select stock location'}
          </span>
        )}

        <span className="flex shrink-0 items-center gap-2">
          {selected ? (
            <span
              className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] font-medium text-foreground tabular-nums"
              title={`${selected.availableUnits} sellable units available across ${selected.inStockSkuCount} SKUs`}
            >
              <span
                className={cn('size-1.5 rounded-full', stockDotClass(selected.availableUnits))}
                aria-hidden="true"
              />
              {selected.availableUnits} units
            </span>
          ) : null}
          <ChevronsUpDown className="size-4 text-muted-foreground" aria-hidden="true" />
        </span>
      </Button>

      <AnimatePresence>
        {open ? (
          <motion.div
            key="location-listbox"
            id={listboxId}
            role="listbox"
            aria-label="Stock locations"
            initial={{ opacity: 0, y: -6, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.99 }}
            transition={ADMIN_MOTION.fast}
            className="absolute top-full left-0 z-50 mt-1.5 w-full overflow-hidden rounded-xl border border-border bg-popover p-1.5 shadow-lg origin-top"
          >
            {locations.length === 0 ? (
              <div className="px-3 py-5 text-center text-xs text-muted-foreground">
                No active stock-holding warehouse locations found.
              </div>
            ) : (
              <div className="max-h-64 space-y-1 overflow-y-auto overscroll-contain">
                {locations.map((location, index) => {
                  const isSelected = location.id === value;
                  const isActive = index === activeIndex;
                  return (
                    <button
                      key={location.id}
                      id={`${listboxId}-option-${index}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      tabIndex={-1}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => handleSelect(location.id)}
                      className={cn(
                        'flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition-colors',
                        isSelected
                          ? 'bg-primary-subtle/60 text-foreground'
                          : isActive
                            ? 'bg-muted/80'
                            : 'hover:bg-muted/50',
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={cn(
                            'size-2.5 shrink-0 rounded-full ring-2 ring-background',
                            stockDotClass(location.availableUnits),
                          )}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-medium text-foreground">
                              {location.name}
                            </span>
                            <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                              {location.code}
                            </span>
                            {location.supportsPickup ? (
                              <span className="shrink-0 rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                                Pickup
                              </span>
                            ) : null}
                          </div>
                          <p className="text-[11px] text-muted-foreground tabular-nums">
                            {location.inStockSkuCount} in-stock SKU
                            {location.inStockSkuCount === 1 ? '' : 's'}
                            {location.reservedUnits > 0
                              ? ` · ${location.reservedUnits} reserved`
                              : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2 py-0.5 font-mono text-xs font-medium text-foreground tabular-nums">
                          <span
                            className={cn(
                              'size-1.5 rounded-full',
                              stockDotClass(location.availableUnits),
                            )}
                            aria-hidden="true"
                          />
                          {location.availableUnits}
                        </span>
                        {isSelected ? (
                          <Check className="size-4 text-primary" aria-hidden="true" />
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
