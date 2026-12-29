'use client';

import * as React from 'react';
import {
  Check,
  Hash,
  Loader2,
  Phone,
  Search,
  ShieldAlert,
  ShoppingBag,
  UserRound,
  X,
} from 'lucide-react';
import type { ManualOrderCustomerCandidateDto } from '@maevelle/contracts';

import { ADMIN_MOTION, AnimatePresence, motion } from '@/components/motion/motion-primitives';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { fetchApiData } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  formatBdtAmount,
  formatRestrictionLabel,
  getInitials,
  getMatchBadgeLabel,
} from './types';

interface CustomerSearchComboboxProps {
  readonly selectedId: string;
  readonly selectedSummary: ManualOrderCustomerCandidateDto | null;
  readonly loadingInitial?: boolean;
  readonly onSelect: (customer: ManualOrderCustomerCandidateDto) => void;
  readonly onClear: () => void;
  readonly disabled?: boolean;
  readonly onSwitchToNew?: () => void;
}

export function CustomerSearchCombobox({
  selectedId,
  selectedSummary,
  loadingInitial = false,
  onSelect,
  onClear,
  disabled = false,
  onSwitchToNew,
}: CustomerSearchComboboxProps) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [results, setResults] = React.useState<readonly ManualOrderCustomerCandidateDto[]>([]);
  const [activeIndex, setActiveIndex] = React.useState(0);

  const containerRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listboxId = React.useId();

  // Fetch matching customers via debounced server-side query
  React.useEffect(() => {
    if (!open) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ mode: 'search', limit: '12' });
        if (query.trim()) params.set('q', query.trim());
        const items = await fetchApiData<readonly ManualOrderCustomerCandidateDto[]>(
          `/admin/orders/manual/customers?${params.toString()}`,
          { signal: controller.signal },
        );
        setResults(items ?? []);
        setActiveIndex(0);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Could not search customers.');
        setResults([]);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, query.trim() ? 180 : 0);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  // Outside click closes dropdown
  React.useEffect(() => {
    if (!open) return;
    function handleOutsideClick(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [open]);

  // Scroll active item into view for keyboard navigation
  React.useEffect(() => {
    if (!open || results.length === 0) return;
    document.getElementById(`${listboxId}-option-${activeIndex}`)?.scrollIntoView({
      block: 'nearest',
    });
  }, [activeIndex, open, listboxId, results.length]);

  function handleChoose(customer: ManualOrderCustomerCandidateDto) {
    onSelect(customer);
    setOpen(false);
    setQuery('');
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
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
      else setActiveIndex((prev) => Math.min(Math.max(results.length - 1, 0), prev + 1));
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => Math.max(0, prev - 1));
      return;
    }
    if (open && event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
      return;
    }
    if (open && event.key === 'End' && results.length > 0) {
      event.preventDefault();
      setActiveIndex(results.length - 1);
      return;
    }
    if (event.key === 'Enter' && open && results[activeIndex]) {
      event.preventDefault();
      handleChoose(results[activeIndex]!);
    }
  }

  // Avoid flashing an empty input while preloading `?customerId=...`
  if (selectedId && !selectedSummary && loadingInitial && !open) {
    return (
      <div className="flex h-[74px] items-center gap-3 rounded-xl border border-border bg-muted/20 px-4 text-xs text-muted-foreground">
        <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
        <span>Loading customer details…</span>
      </div>
    );
  }

  // Selected state renders a rich customer identity card with quick Change/Clear
  if (selectedId && selectedSummary && !open) {
    const hasRestrictions = selectedSummary.activeRestrictions.length > 0;
    const phoneDisplay = selectedSummary.matchedPhone || selectedSummary.primaryPhone;
    return (
      <motion.div
        key={`selected-${selectedSummary.id}`}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={ADMIN_MOTION.fast}
        className={cn(
          'rounded-xl border bg-card p-3.5 transition-colors',
          hasRestrictions
            ? 'border-destructive/40 bg-destructive/5'
            : 'border-primary/30 bg-primary-subtle/30',
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-primary">
              {getInitials(selectedSummary.displayName)}
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-foreground">{selectedSummary.displayName}</span>
                {selectedSummary.displayReference ? (
                  <Badge variant="outline" className="h-5 gap-1 font-mono text-[11px] tabular-nums">
                    <Hash className="size-3 text-muted-foreground" aria-hidden="true" />
                    {selectedSummary.displayReference}
                  </Badge>
                ) : (
                  <Badge variant="outline" className="h-5 font-mono text-[11px] tabular-nums">
                    {selectedSummary.customerNumber}
                  </Badge>
                )}
                {selectedSummary.status !== 'ACTIVE' ? (
                  <Badge variant="destructive" className="h-5 text-[10px]">
                    {selectedSummary.status}
                  </Badge>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {phoneDisplay ? (
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                    <Phone className="size-3" aria-hidden="true" />
                    {phoneDisplay}
                  </span>
                ) : null}
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <ShoppingBag className="size-3" aria-hidden="true" />
                  {selectedSummary.orderCount} order{selectedSummary.orderCount === 1 ? '' : 's'}
                </span>
                <span className="font-mono tabular-nums">
                  Spent {formatBdtAmount(selectedSummary.totalSpend)}
                </span>
              </div>

              {hasRestrictions ? (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {selectedSummary.activeRestrictions.map((restriction) => (
                    <Badge key={restriction} variant="destructive" className="gap-1 text-[11px]">
                      <ShieldAlert className="size-3" aria-hidden="true" />
                      {formatRestrictionLabel(restriction)}
                    </Badge>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled}
              onClick={() => {
                setOpen(true);
                setTimeout(() => inputRef.current?.focus(), 0);
              }}
            >
              Change
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={disabled}
              aria-label="Clear selected customer"
              onClick={onClear}
            >
              <X className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </motion.div>
    );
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
      <div className="relative">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          ref={inputRef}
          id="manual-order-customer-search"
          type="search"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={open ? listboxId : undefined}
          aria-activedescendant={
            open && results[activeIndex] ? `${listboxId}-option-${activeIndex}` : undefined
          }
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          disabled={disabled}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            if (!open) setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder="Search by name, phone (017…), or Display ID (CUS-…)…"
          className="h-11 rounded-xl bg-card pl-10 pr-10 text-base md:text-sm"
        />
        {loading ? (
          <Loader2
            className="absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-primary"
            aria-hidden="true"
          />
        ) : query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            aria-label="Clear search query"
            className="absolute top-1/2 right-2.5 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <span className="sr-only" aria-live="polite">
        {open
          ? loading
            ? 'Searching customers'
            : `${results.length} customer result${results.length === 1 ? '' : 's'} available`
          : ''}
      </span>

      <AnimatePresence>
        {open ? (
          <motion.div
            key="customer-listbox"
            id={listboxId}
            role="listbox"
            aria-label="Matching customers"
            initial={{ opacity: 0, y: -6, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.99 }}
            transition={ADMIN_MOTION.fast}
            className="absolute top-full left-0 z-50 mt-1.5 w-full overflow-hidden rounded-xl border border-border bg-popover shadow-lg origin-top"
          >
            <div className="flex items-center justify-between border-b border-border/70 bg-muted/40 px-3 py-2 text-[11px] font-medium text-muted-foreground">
              <span>
                {query.trim()
                  ? `${results.length} matching customer${results.length === 1 ? '' : 's'}`
                  : 'Recent active customers'}
              </span>
              <span className="hidden sm:inline">↑↓ navigate · Enter select · Esc close</span>
            </div>

            <div className="max-h-72 overflow-y-auto overscroll-contain p-1.5">
              {error ? (
                <div className="rounded-lg bg-destructive/10 px-3 py-4 text-center text-xs text-destructive">
                  {error}
                </div>
              ) : loading && results.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
                  <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
                  Searching customers…
                </div>
              ) : results.length === 0 ? (
                <div className="space-y-2.5 px-3 py-6 text-center">
                  <UserRound className="mx-auto size-7 text-muted-foreground/40" aria-hidden="true" />
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium text-foreground">No matching customer found</p>
                    <p className="text-xs text-muted-foreground">
                      Try a different name, phone number, or Display ID.
                    </p>
                  </div>
                  {onSwitchToNew ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setOpen(false);
                        onSwitchToNew();
                      }}
                    >
                      Create as New / Social Customer
                    </Button>
                  ) : null}
                </div>
              ) : (
                results.map((customer, index) => {
                  const isActive = index === activeIndex;
                  const isSelected = customer.id === selectedId;
                  const matchLabel = getMatchBadgeLabel(customer.matchReason);
                  const hasRestrictions = customer.activeRestrictions.length > 0;
                  const showMatchedPhone =
                    Boolean(customer.matchedPhone) &&
                    customer.matchedPhone !== customer.primaryPhone;
                  return (
                    <button
                      key={customer.id}
                      id={`${listboxId}-option-${index}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      tabIndex={-1}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => handleChoose(customer)}
                      className={cn(
                        'flex w-full items-start justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition-colors',
                        isActive ? 'bg-muted/80' : 'hover:bg-muted/50',
                        isSelected && 'bg-primary-subtle/50',
                      )}
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        <div
                          className={cn(
                            'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                            customer.matchReason === 'EXACT_PHONE'
                              ? 'bg-warning/15 text-foreground'
                              : 'bg-primary/10 text-primary',
                          )}
                        >
                          {getInitials(customer.displayName)}
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-medium text-foreground">
                              {customer.displayName}
                            </span>
                            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium text-foreground tabular-nums">
                              {customer.displayReference ?? customer.customerNumber}
                            </span>
                            {matchLabel && customer.matchReason !== 'RECENT' ? (
                              <Badge
                                variant={
                                  customer.matchReason === 'EXACT_PHONE' ? 'warning' : 'secondary'
                                }
                                className="h-4 px-1.5 text-[10px]"
                              >
                                {matchLabel}
                              </Badge>
                            ) : null}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground">
                            {customer.primaryPhone ? (
                              <span className="font-mono tabular-nums">{customer.primaryPhone}</span>
                            ) : null}
                            {showMatchedPhone ? (
                              <span className="font-mono text-primary tabular-nums">
                                (matched: {customer.matchedPhone})
                              </span>
                            ) : null}
                            <span className="tabular-nums">
                              {customer.orderCount} order{customer.orderCount === 1 ? '' : 's'}
                            </span>
                            <span className="font-mono tabular-nums">
                              {formatBdtAmount(customer.totalSpend)}
                            </span>
                          </div>

                          {hasRestrictions ? (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {customer.activeRestrictions.map((restriction) => (
                                <span
                                  key={restriction}
                                  className="inline-flex items-center gap-1 rounded bg-destructive/10 px-1.5 py-0.5 text-[10px] font-medium text-destructive"
                                >
                                  <ShieldAlert className="size-2.5" aria-hidden="true" />
                                  {formatRestrictionLabel(restriction)}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      </div>

                      {isSelected ? (
                        <Check className="mt-1 size-4 shrink-0 text-primary" aria-hidden="true" />
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
