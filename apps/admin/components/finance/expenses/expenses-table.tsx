'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Ban,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  ExternalLink,
  Link2,
  MoreHorizontal,
  Pencil,
  PencilLine,
} from 'lucide-react';
import type { FinanceExpenseDto, PaginationDto } from '@maevelle/contracts';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { TooltipProvider } from '@/components/ui/tooltip';
import { OperationalEmptyState } from '@/components/operational-worklist';
import { formatFinanceDate, formatMoney, humanizeFinanceCode } from '@/lib/finance/types';
import { cn } from '@/lib/utils';

export interface ExpensesTableProps {
  readonly expenses: readonly FinanceExpenseDto[];
  readonly pagination: PaginationDto;
  readonly selectedIds: readonly string[];
  readonly canPay: boolean;
  readonly canCreate: boolean;
  readonly loading?: boolean;
  readonly onToggleSelectOne: (id: string) => void;
  readonly onToggleSelectAll: () => void;
  readonly onPayOne: (expense: FinanceExpenseDto) => void;
  readonly onBatchSettle: () => void;
  readonly onAdjust: (expense: FinanceExpenseDto) => void;
  readonly onCancel: (expense: FinanceExpenseDto) => void;
  readonly onEdit: (expense: FinanceExpenseDto) => void;
  readonly onPageChange: (page: number) => void;
}

export function ExpensesTable({
  expenses,
  pagination,
  selectedIds,
  canPay,
  canCreate,
  loading = false,
  onToggleSelectOne,
  onToggleSelectAll,
  onPayOne,
  onBatchSettle,
  onAdjust,
  onCancel,
  onEdit,
  onPageChange,
}: ExpensesTableProps) {
  // Outstanding expenses eligible for batch payment
  const payableExpenses = React.useMemo(
    () => expenses.filter((e) => e.status === 'RECORDED' && Number(e.outstanding) > 0),
    [expenses],
  );

  const allPayableSelected =
    payableExpenses.length > 0 &&
    payableExpenses.every((e) => selectedIds.includes(e.id));

  const somePayableSelected =
    payableExpenses.some((e) => selectedIds.includes(e.id)) && !allPayableSelected;

  // Selected totals for batch bar
  const selectedExpenses = React.useMemo(
    () => expenses.filter((e) => selectedIds.includes(e.id)),
    [expenses, selectedIds],
  );

  const selectedTotalOutstanding = React.useMemo(
    () => selectedExpenses.reduce((acc, e) => acc + Number(e.outstanding || 0), 0),
    [selectedExpenses],
  );

  if (!expenses.length && !loading) {
    return (
      <OperationalEmptyState
        title="No expenses match current filters"
        description="Try adjusting your search query, status pills, or date range to view recorded obligations."
      />
    );
  }

  const getEffectiveStatus = (e: FinanceExpenseDto): string => {
    if (e.status === 'CANCELLED') return 'CANCELLED';
    const outstanding = Number(e.outstanding);
    const paid = Number(e.paid);
    if (outstanding === 0) return 'PAID';
    if (paid > 0 && outstanding > 0) return 'PARTIALLY_PAID';
    return 'OUTSTANDING';
  };

  return (
    <TooltipProvider delay={200}>
      <div className="flex flex-col gap-3">
        {/* Floating / Sticky Batch Action Bar when rows are selected */}
        {selectedIds.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/10 p-3 shadow-xs">
            <div className="flex items-center gap-2">
              <span className="flex size-6 items-center justify-center rounded-full bg-primary text-xs font-bold font-mono text-primary-foreground">
                {selectedIds.length}
              </span>
              <span className="text-sm font-medium text-foreground">
                {selectedIds.length} expense{selectedIds.length > 1 ? 's' : ''} selected
              </span>
              <span className="text-xs text-muted-foreground">·</span>
              <span className="text-sm font-semibold font-mono tabular-nums text-primary">
                Total:{' '}
                {formatMoney(
                  selectedTotalOutstanding,
                  selectedExpenses[0]?.currency_code || 'BDT',
                )}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {canPay && selectedIds.length >= 2 ? (
                <Button size="sm" onClick={onBatchSettle} className="gap-1.5 h-8">
                  <CreditCard className="size-3.5" />
                  <span>Settle Selected ({selectedIds.length})</span>
                </Button>
              ) : selectedIds.length === 1 && canPay ? (
                <Button
                  size="sm"
                  onClick={() => {
                    const single = selectedExpenses[0];
                    if (single) onPayOne(single);
                  }}
                  className="gap-1.5 h-8"
                >
                  <CreditCard className="size-3.5" />
                  <span>Pay Expense</span>
                </Button>
              ) : null}

              <Button
                size="sm"
                variant="ghost"
                className="h-8 text-xs text-muted-foreground hover:text-foreground"
                onClick={onToggleSelectAll}
              >
                Clear
              </Button>
            </div>
          </div>
        ) : null}

        {/* Desktop & Tablet Table View */}
        <Card className="hidden md:block overflow-hidden border-border bg-card shadow-2xs">
          <Table stickyHeader density="compact">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {canPay ? (
                  <TableHead className="w-10">
                    <Checkbox
                      checked={allPayableSelected}
                      indeterminate={somePayableSelected}
                      onCheckedChange={onToggleSelectAll}
                      disabled={payableExpenses.length === 0}
                      aria-label="Select all payable expenses"
                    />
                  </TableHead>
                ) : null}
                <TableHead className="min-w-[180px]">Expense & Payee</TableHead>
                <TableHead className="min-w-[140px]">Category & Source</TableHead>
                <TableHead className="min-w-[100px]">Date</TableHead>
                <TableHead className="text-right min-w-[90px]">Amount</TableHead>
                <TableHead className="text-right min-w-[90px]">Paid</TableHead>
                <TableHead className="text-right min-w-[100px]">Outstanding</TableHead>
                <TableHead className="min-w-[110px]">Status</TableHead>
                <TableHead className="text-right w-24">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {expenses.map((expense) => {
                const effectiveStatus = getEffectiveStatus(expense);
                const isSelected = selectedIds.includes(expense.id);
                const hasOutstanding =
                  expense.status === 'RECORDED' && Number(expense.outstanding) > 0;

                return (
                  <TableRow
                    key={expense.id}
                    data-state={isSelected ? 'selected' : undefined}
                    className={cn(
                      'transition-colors',
                      isSelected && 'bg-primary/5',
                    )}
                  >
                    {/* Checkbox column */}
                    {canPay ? (
                      <TableCell className="w-10">
                        {hasOutstanding ? (
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => onToggleSelectOne(expense.id)}
                            aria-label={`Select expense ${expense.expense_number}`}
                          />
                        ) : null}
                      </TableCell>
                    ) : null}

                    {/* Expense & Payee */}
                    <TableCell>
                      <div className="flex flex-col gap-0.5">
                        <Link
                          href={`/finance/expenses/${expense.id}`}
                          className="font-semibold text-primary hover:underline line-clamp-1 text-sm"
                          title={expense.description}
                        >
                          {expense.description}
                        </Link>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                          <span className="font-mono tabular-nums">{expense.expense_number}</span>
                          {expense.payee_name ? (
                            <>
                              <span>·</span>
                              <span className="text-foreground/80 font-medium truncate max-w-[140px]">
                                {expense.payee_name}
                              </span>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </TableCell>

                    {/* Category & Source */}
                    <TableCell>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-xs font-medium text-foreground">
                          {expense.category_name}
                        </span>
                        {expense.source_domain ? (
                          expense.source_domain === 'procurement.purchase' && expense.source_id ? (
                            <Link
                              className="flex items-center gap-1 text-[11px] text-primary hover:underline"
                              href={`/purchases/${expense.source_id}`}
                            >
                              <Link2 className="size-3 shrink-0" />
                              <span className="font-mono tabular-nums">
                                {expense.source_reference ?? 'Purchase'}
                              </span>
                            </Link>
                          ) : expense.source_domain === 'inbound_shipment.shipment' &&
                            expense.source_id ? (
                            <Link
                              className="flex items-center gap-1 text-[11px] text-primary hover:underline"
                              href={`/inbound-shipments/${expense.source_id}`}
                            >
                              <Link2 className="size-3 shrink-0" />
                              <span className="font-mono tabular-nums">
                                {expense.source_reference ?? 'Shipment'}
                              </span>
                            </Link>
                          ) : (
                            <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                              <Link2 className="size-3 shrink-0" />{' '}
                              {humanizeFinanceCode(expense.source_domain)}
                            </span>
                          )
                        ) : null}
                      </div>
                    </TableCell>

                    {/* Date */}
                    <TableCell className="font-mono tabular-nums text-xs whitespace-nowrap">
                      {formatFinanceDate(expense.expense_date)}
                    </TableCell>

                    {/* Amount */}
                    <TableCell className="text-right font-mono tabular-nums text-xs font-medium">
                      {formatMoney(expense.amount, expense.currency_code)}
                    </TableCell>

                    {/* Paid */}
                    <TableCell className="text-right font-mono tabular-nums text-xs text-muted-foreground">
                      {formatMoney(expense.paid, expense.currency_code)}
                    </TableCell>

                    {/* Outstanding */}
                    <TableCell
                      className={cn(
                        'text-right font-mono tabular-nums text-xs font-semibold',
                        Number(expense.outstanding) > 0 ? 'text-warning' : 'text-muted-foreground',
                      )}
                    >
                      {formatMoney(expense.outstanding, expense.currency_code)}
                    </TableCell>

                    {/* Status Badge */}
                    <TableCell>
                      <StatusBadge status={effectiveStatus} />
                    </TableCell>

                    {/* Actions dropdown / Quick pay */}
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        {canPay && hasOutstanding ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs font-medium"
                            onClick={() => onPayOne(expense)}
                          >
                            Pay
                          </Button>
                        ) : null}

                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button
                                variant="ghost"
                                size="sm"
                                className="size-7 p-0"
                                aria-label={`Actions for ${expense.expense_number}`}
                              >
                                <MoreHorizontal className="size-4" />
                              </Button>
                            }
                          />
                          <DropdownMenuContent align="end" className="w-44">
                            <DropdownMenuItem render={<Link href={`/finance/expenses/${expense.id}`} />}>
                              <ExternalLink className="size-3.5 mr-2" />
                              <span>View Details</span>
                            </DropdownMenuItem>

                            {canCreate && expense.status === 'RECORDED' ? (
                              <DropdownMenuItem onClick={() => onEdit(expense)}>
                                <Pencil className="size-3.5 mr-2" />
                                <span>Edit Payee / Notes</span>
                              </DropdownMenuItem>
                            ) : null}

                            {canCreate && expense.status === 'RECORDED' ? (
                              <DropdownMenuItem onClick={() => onAdjust(expense)}>
                                <PencilLine className="size-3.5 mr-2" />
                                <span>Adjust Amount</span>
                              </DropdownMenuItem>
                            ) : null}

                            {canCreate &&
                            expense.status === 'RECORDED' &&
                            Number(expense.paid) === 0 ? (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  className="text-destructive focus:text-destructive"
                                  onClick={() => onCancel(expense)}
                                >
                                  <Ban className="size-3.5 mr-2" />
                                  <span>Cancel Expense</span>
                                </DropdownMenuItem>
                              </>
                            ) : null}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>

        {/* Mobile Touch-Optimized Card-Table Hybrid (< 768px) */}
        <div className="grid gap-2.5 md:hidden">
          {expenses.map((expense) => {
            const effectiveStatus = getEffectiveStatus(expense);
            const isSelected = selectedIds.includes(expense.id);
            const hasOutstanding =
              expense.status === 'RECORDED' && Number(expense.outstanding) > 0;

            return (
              <div
                key={expense.id}
                className={cn(
                  'rounded-xl border border-border bg-card p-3.5 transition-colors shadow-2xs space-y-2.5',
                  isSelected && 'border-primary/50 bg-primary/5',
                )}
              >
                {/* Header: Checkbox + Description + Status */}
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {canPay && hasOutstanding ? (
                      <div className="pt-0.5">
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={() => onToggleSelectOne(expense.id)}
                          aria-label={`Select ${expense.expense_number}`}
                          className="size-5"
                        />
                      </div>
                    ) : null}
                    <div className="min-w-0">
                      <Link
                        href={`/finance/expenses/${expense.id}`}
                        className="font-semibold text-primary text-sm hover:underline line-clamp-1"
                      >
                        {expense.description}
                      </Link>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground mt-0.5">
                        <span className="font-mono tabular-nums">{expense.expense_number}</span>
                        <span>·</span>
                        <span>{expense.category_name}</span>
                      </div>
                    </div>
                  </div>
                  <StatusBadge status={effectiveStatus} />
                </div>

                {/* Payee & Date */}
                <div className="flex items-center justify-between text-xs text-muted-foreground pt-1 border-t border-border/50">
                  <span>{expense.payee_name || 'No payee recorded'}</span>
                  <span className="font-mono tabular-nums">
                    {formatFinanceDate(expense.expense_date)}
                  </span>
                </div>

                {/* Financial Figures: 3 columns */}
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted/40 p-2 text-center">
                  <div>
                    <span className="block text-[10px] uppercase font-semibold text-muted-foreground">
                      Total
                    </span>
                    <strong className="block text-xs font-mono tabular-nums text-foreground mt-0.5">
                      {formatMoney(expense.amount, expense.currency_code)}
                    </strong>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase font-semibold text-muted-foreground">
                      Paid
                    </span>
                    <span className="block text-xs font-mono tabular-nums text-muted-foreground mt-0.5">
                      {formatMoney(expense.paid, expense.currency_code)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase font-semibold text-muted-foreground">
                      Due
                    </span>
                    <strong
                      className={cn(
                        'block text-xs font-mono tabular-nums mt-0.5',
                        Number(expense.outstanding) > 0 ? 'text-warning' : 'text-muted-foreground',
                      )}
                    >
                      {formatMoney(expense.outstanding, expense.currency_code)}
                    </strong>
                  </div>
                </div>

                {/* Mobile Action Buttons */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <Link
                    href={`/finance/expenses/${expense.id}`}
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    View details →
                  </Link>
                  <div className="flex items-center gap-1.5">
                    {canPay && hasOutstanding ? (
                      <Button
                        size="sm"
                        className="h-8 px-3 text-xs"
                        onClick={() => onPayOne(expense)}
                      >
                        <CreditCard className="size-3 mr-1" /> Pay Now
                      </Button>
                    ) : null}

                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            variant="outline"
                            size="sm"
                            className="size-8 p-0"
                            aria-label={`Actions for ${expense.expense_number}`}
                          >
                            <MoreHorizontal className="size-4" />
                          </Button>
                        }
                      />
                      <DropdownMenuContent align="end" className="w-48">
                        <DropdownMenuItem render={<Link href={`/finance/expenses/${expense.id}`} />}>
                          <ExternalLink className="size-3.5 mr-2" />
                          <span>View Details</span>
                        </DropdownMenuItem>

                        {canCreate && expense.status === 'RECORDED' ? (
                          <DropdownMenuItem onClick={() => onEdit(expense)}>
                            <Pencil className="size-3.5 mr-2" />
                            <span>Edit Payee / Notes</span>
                          </DropdownMenuItem>
                        ) : null}

                        {canCreate && expense.status === 'RECORDED' ? (
                          <DropdownMenuItem onClick={() => onAdjust(expense)}>
                            <PencilLine className="size-3.5 mr-2" />
                            <span>Adjust Amount</span>
                          </DropdownMenuItem>
                        ) : null}

                        {canCreate &&
                        expense.status === 'RECORDED' &&
                        Number(expense.paid) === 0 ? (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              className="text-destructive focus:text-destructive"
                              onClick={() => onCancel(expense)}
                            >
                              <Ban className="size-3.5 mr-2" />
                              <span>Cancel Expense</span>
                            </DropdownMenuItem>
                          </>
                        ) : null}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Pagination Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-border pt-3 text-xs text-muted-foreground">
          <span className="font-mono tabular-nums">
            Showing {expenses.length} of {pagination.totalItems} expenses · Page {pagination.page} of{' '}
            {Math.max(1, pagination.totalPages)}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1 px-2.5 text-xs"
              disabled={loading || pagination.page <= 1}
              onClick={() => onPageChange(pagination.page - 1)}
            >
              <ChevronLeft className="size-3.5" /> Previous
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1 px-2.5 text-xs"
              disabled={loading || pagination.page >= pagination.totalPages}
              onClick={() => onPageChange(pagination.page + 1)}
            >
              Next <ChevronRight className="size-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
}
