'use client';

import * as React from 'react';
import { Calendar, Filter, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import type { FinancialAccountDto } from '@maevelle/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { SearchInput } from '@/components/ui/search-input';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { humanizeFinanceCode, type ExpenseCategoryDto } from '@/lib/finance/types';
import type { ExpenseFilterPaymentState, ExpenseFilterStatus } from './types';

export interface ExpensesFilterBarProps {
  readonly query: string;
  readonly status: ExpenseFilterStatus;
  readonly paymentState: ExpenseFilterPaymentState;
  readonly categoryId: string;
  readonly accountId: string;
  readonly from: string;
  readonly to: string;
  readonly sourceDomain?: string | undefined;
  readonly sourceId?: string | undefined;
  readonly categories: readonly ExpenseCategoryDto[];
  readonly accounts: readonly FinancialAccountDto[];
  readonly loading?: boolean;
  readonly onQueryChange: (query: string) => void;
  readonly onStatusChange: (status: ExpenseFilterStatus) => void;
  readonly onPaymentStateChange: (state: ExpenseFilterPaymentState) => void;
  readonly onCategoryChange: (categoryId: string) => void;
  readonly onAccountChange: (accountId: string) => void;
  readonly onDateRangeChange: (from: string, to: string) => void;
  readonly onClearSource?: () => void;
  readonly onReset: () => void;
}

export function ExpensesFilterBar({
  query,
  status,
  paymentState,
  categoryId,
  accountId,
  from,
  to,
  sourceDomain,
  sourceId,
  categories,
  accounts,
  loading = false,
  onQueryChange,
  onStatusChange,
  onPaymentStateChange,
  onCategoryChange,
  onAccountChange,
  onDateRangeChange,
  onClearSource,
  onReset,
}: ExpensesFilterBarProps) {
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [localQuery, setLocalQuery] = React.useState(query);
  const [localFrom, setLocalFrom] = React.useState(from);
  const [localTo, setLocalTo] = React.useState(to);
  const [localCategory, setLocalCategory] = React.useState(categoryId);
  const [localAccount, setLocalAccount] = React.useState(accountId);

  React.useEffect(() => {
    setLocalQuery(query);
  }, [query]);

  // Debounce query change by 300ms so typing spaces and quick queries feel completely fluid
  React.useEffect(() => {
    if (localQuery === query) return;
    const timer = setTimeout(() => {
      onQueryChange(localQuery);
    }, 300);
    return () => clearTimeout(timer);
  }, [localQuery, query, onQueryChange]);

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      onQueryChange(localQuery);
    }
  };

  React.useEffect(() => {
    setLocalFrom(from);
    setLocalTo(to);
    setLocalCategory(categoryId);
    setLocalAccount(accountId);
  }, [from, to, categoryId, accountId]);

  // Count active non-default filters
  const activeFilterCount = [
    Boolean(categoryId),
    Boolean(accountId),
    Boolean(from || to),
    Boolean(sourceDomain),
    status !== 'ALL',
    paymentState !== 'ALL',
  ].filter(Boolean).length;

  const dateValue = (date: Date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const setQuickRange = (kind: 'TODAY' | 'LAST_7_DAYS' | 'THIS_MONTH' | 'LAST_MONTH') => {
    const today = new Date();
    let start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    let end = start;
    if (kind === 'LAST_7_DAYS') {
      start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
    } else if (kind === 'THIS_MONTH') {
      start = new Date(today.getFullYear(), today.getMonth(), 1);
    } else if (kind === 'LAST_MONTH') {
      start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      end = new Date(today.getFullYear(), today.getMonth(), 0);
    }
    const f = dateValue(start);
    const t = dateValue(end);
    setLocalFrom(f);
    setLocalTo(t);
    onDateRangeChange(f, t);
  };

  const handleApplyDrawerFilters = () => {
    onCategoryChange(localCategory);
    onAccountChange(localAccount);
    onDateRangeChange(localFrom, localTo);
    setDrawerOpen(false);
  };

  const handleResetDrawerFilters = () => {
    setLocalFrom('');
    setLocalTo('');
    setLocalCategory('');
    setLocalAccount('');
    onCategoryChange('');
    onAccountChange('');
    onDateRangeChange('', '');
    setDrawerOpen(false);
  };

  const selectedCategoryName = categories.find((c) => c.id === categoryId)?.name;
  const selectedAccountName = accounts.find((a) => a.id === accountId)?.name;

  return (
    <div className="flex flex-col gap-3">
      {/* Top bar: Quick Status Pills + Search + Filter Drawer Toggle */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        {/* Quick Payment Status Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto rounded-lg border border-border bg-card p-1 overscroll-x-contain sm:w-fit">
          <Button
            type="button"
            size="sm"
            variant={paymentState === 'ALL' && status === 'ALL' ? 'default' : 'ghost'}
            className="h-8 px-3 text-xs"
            onClick={() => {
              onStatusChange('ALL');
              onPaymentStateChange('ALL');
            }}
          >
            All
          </Button>
          <Button
            type="button"
            size="sm"
            variant={paymentState === 'OUTSTANDING' ? 'default' : 'ghost'}
            className="h-8 px-3 text-xs"
            onClick={() => {
              onStatusChange('RECORDED');
              onPaymentStateChange('OUTSTANDING');
            }}
          >
            Outstanding
          </Button>
          <Button
            type="button"
            size="sm"
            variant={paymentState === 'PAID' ? 'default' : 'ghost'}
            className="h-8 px-3 text-xs"
            onClick={() => {
              onStatusChange('RECORDED');
              onPaymentStateChange('PAID');
            }}
          >
            Paid
          </Button>
          <Button
            type="button"
            size="sm"
            variant={status === 'CANCELLED' ? 'default' : 'ghost'}
            className="h-8 px-3 text-xs"
            onClick={() => {
              onPaymentStateChange('ALL');
              onStatusChange('CANCELLED');
            }}
          >
            Cancelled
          </Button>
        </div>

        {/* Right: Search Input + Advanced Filter Button */}
        <div className="flex items-center gap-2">
          <SearchInput
            className="h-9 w-full sm:w-64 lg:w-80"
            placeholder="Search expense, payee, ref…"
            value={localQuery}
            onChange={setLocalQuery}
            onKeyDown={handleSearchKeyDown}
            onClear={() => {
              setLocalQuery('');
              onQueryChange('');
            }}
            label="Search expenses"
          />

          <Button
            type="button"
            variant={activeFilterCount > 0 ? 'secondary' : 'outline'}
            className="h-9 shrink-0 gap-1.5 px-3"
            onClick={() => setDrawerOpen(true)}
            aria-label="Filter expenses"
          >
            <SlidersHorizontal className="size-4" />
            <span className="hidden sm:inline">Filters</span>
            {activeFilterCount > 0 ? (
              <Badge
                variant="default"
                className="size-5 rounded-full p-0 text-[11px] justify-center"
              >
                {activeFilterCount}
              </Badge>
            ) : null}
          </Button>

          {activeFilterCount > 0 || localQuery ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => {
                setLocalQuery('');
                onReset();
              }}
              disabled={loading}
              title="Reset all filters"
            >
              <RotateCcw className="size-3.5 sm:mr-1" />
              <span className="hidden sm:inline">Reset</span>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Active Filter Chips */}
      {selectedCategoryName || selectedAccountName || from || to || sourceDomain ? (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <span className="font-medium">Active filters:</span>
          {sourceDomain ? (
            <Badge variant="secondary" className="gap-1 px-2 py-0.5">
              <span>
                Source: {humanizeFinanceCode(sourceDomain)}
                {sourceId ? ` (${sourceId.slice(0, 8)}…)` : ''}
              </span>
              {onClearSource ? (
                <button
                  type="button"
                  className="hover:text-foreground"
                  onClick={onClearSource}
                  aria-label="Remove source filter"
                >
                  <X className="size-3" />
                </button>
              ) : null}
            </Badge>
          ) : null}

          {selectedCategoryName ? (
            <Badge variant="secondary" className="gap-1 px-2 py-0.5">
              <span>Category: {selectedCategoryName}</span>
              <button
                type="button"
                className="hover:text-foreground"
                onClick={() => onCategoryChange('')}
                aria-label="Remove category filter"
              >
                <X className="size-3" />
              </button>
            </Badge>
          ) : null}

          {selectedAccountName ? (
            <Badge variant="secondary" className="gap-1 px-2 py-0.5">
              <span>Account: {selectedAccountName}</span>
              <button
                type="button"
                className="hover:text-foreground"
                onClick={() => onAccountChange('')}
                aria-label="Remove account filter"
              >
                <X className="size-3" />
              </button>
            </Badge>
          ) : null}

          {from || to ? (
            <Badge variant="secondary" className="gap-1 px-2 py-0.5">
              <Calendar className="size-3" />
              <span>{from && to ? `${from} to ${to}` : from ? `From ${from}` : `Until ${to}`}</span>
              <button
                type="button"
                className="hover:text-foreground"
                onClick={() => onDateRangeChange('', '')}
                aria-label="Remove date range filter"
              >
                <X className="size-3" />
              </button>
            </Badge>
          ) : null}
        </div>
      ) : null}

      {/* Advanced Filter Slide-Over Sheet */}
      <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
        <SheetContent side="right" className="gap-0 p-0 sm:max-w-md">
          <div className="flex min-h-0 flex-1 flex-col">
            <SheetHeader className="shrink-0 border-b border-border px-5 py-4 pr-11 text-left">
              <SheetTitle className="flex items-center gap-2">
                <Filter className="size-4" /> Filter Expenses
              </SheetTitle>
              <SheetDescription>
                Narrow down recorded obligations by category, account, or date.
              </SheetDescription>
            </SheetHeader>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 text-sm">
              {/* Category */}
              <div className="space-y-1.5">
                <label className="font-medium text-foreground">Expense Category</label>
                <NativeSelect
                  className="w-full bg-card"
                  value={localCategory}
                  onChange={(e) => setLocalCategory(e.target.value)}
                >
                  <option value="">All Categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>

              {/* Account */}
              <div className="space-y-1.5">
                <label className="font-medium text-foreground">Payment Account</label>
                <NativeSelect
                  className="w-full bg-card"
                  value={localAccount}
                  onChange={(e) => setLocalAccount(e.target.value)}
                >
                  <option value="">All Accounts</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>

              {/* Date Presets */}
              <div className="space-y-2">
                <label className="font-medium text-foreground">Date Presets</label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="text-xs"
                    onClick={() => setQuickRange('TODAY')}
                  >
                    Today
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="text-xs"
                    onClick={() => setQuickRange('LAST_7_DAYS')}
                  >
                    7 Days
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="text-xs"
                    onClick={() => setQuickRange('THIS_MONTH')}
                  >
                    This Month
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="text-xs"
                    onClick={() => setQuickRange('LAST_MONTH')}
                  >
                    Last Month
                  </Button>
                </div>
              </div>

              {/* Custom Date Range */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="font-medium text-foreground">From Date</label>
                  <Input
                    type="date"
                    value={localFrom}
                    onChange={(e) => setLocalFrom(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="font-medium text-foreground">To Date</label>
                  <Input type="date" value={localTo} onChange={(e) => setLocalTo(e.target.value)} />
                </div>
              </div>
            </div>

            <SheetFooter className="shrink-0 flex-row items-center justify-between border-t border-border bg-card/50 px-5 py-3.5">
              <Button type="button" variant="outline" size="sm" onClick={handleResetDrawerFilters}>
                Clear
              </Button>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setDrawerOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="button" size="sm" onClick={handleApplyDrawerFilters}>
                  Apply Filters
                </Button>
              </div>
            </SheetFooter>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
