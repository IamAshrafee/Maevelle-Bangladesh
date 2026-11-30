'use client';

import * as React from 'react';
import { AlertCircle, Layers } from 'lucide-react';
import type { FinanceExpenseDto, FinancialAccountDto } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { formatMoney } from '@/lib/finance/types';

export interface BatchSettlementDialogProps {
  readonly open: boolean;
  readonly expenses: readonly FinanceExpenseDto[];
  readonly accounts: readonly FinancialAccountDto[];
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSettle: (data: {
    accountId: string;
    allocations: readonly { expenseId: string; amount: string }[];
    reference?: string | undefined;
  }) => Promise<void>;
}

export function BatchSettlementDialog({
  open,
  expenses,
  accounts,
  busy,
  onOpenChange,
  onSettle,
}: BatchSettlementDialogProps) {
  const [accountId, setAccountId] = React.useState('');
  const [reference, setReference] = React.useState('');
  // Map of expenseId -> amount
  const [allocations, setAllocations] = React.useState<Record<string, string>>({});

  const activeAccounts = React.useMemo(
    () => accounts.filter((a) => a.status === 'ACTIVE'),
    [accounts],
  );

  React.useEffect(() => {
    if (expenses.length > 0) {
      const initial: Record<string, string> = {};
      for (const e of expenses) {
        initial[e.id] = e.outstanding;
      }
      setAllocations(initial);
      setReference('');
      if (activeAccounts.length > 0 && !accountId && activeAccounts[0]) {
        setAccountId(activeAccounts[0].id);
      }
    }
  }, [expenses, activeAccounts, accountId]);

  const totalAmount = React.useMemo(() => {
    return Object.values(allocations).reduce((sum, val) => sum + Number(val || 0), 0);
  }, [allocations]);

  const selectedAccount = activeAccounts.find((a) => a.id === accountId);
  const accountBalance = selectedAccount ? Number(selectedAccount.ledger_balance) : 0;
  const hasInsufficientBalance = selectedAccount && totalAmount > accountBalance;

  const handleAllocationChange = (expenseId: string, val: string) => {
    setAllocations((prev) => ({
      ...prev,
      [expenseId]: val,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accountId || totalAmount <= 0 || hasInsufficientBalance) return;

    const payloadAllocations = expenses.map((exp) => ({
      expenseId: exp.id,
      amount: String(Number(allocations[exp.id] || exp.outstanding)),
    }));

    await onSettle({
      accountId,
      allocations: payloadAllocations,
      reference: reference.trim() || undefined,
    });
  };

  if (!expenses.length) return null;

  const currency = expenses[0]?.currency_code || 'BDT';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] flex flex-col p-0 gap-0">
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader className="shrink-0 border-b border-border px-5 py-4 text-left">
            <DialogTitle className="flex items-center gap-2">
              <Layers className="size-5 text-primary" /> Grouped Batch Settlement
            </DialogTitle>
            <DialogDescription>
              Disburse a single combined payment to settle {expenses.length} selected expenses
              together.
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm">
            {/* Account Selector */}
            <div className="space-y-1.5">
              <label className="font-medium text-foreground">
                Paying Account <span className="text-destructive">*</span>
              </label>
              <NativeSelect
                className="w-full bg-card"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                required
              >
                <option value="" disabled>
                  Select paying account
                </option>
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} · Available: {formatMoney(a.ledger_balance, a.currency_code)}
                  </option>
                ))}
              </NativeSelect>
              {hasInsufficientBalance ? (
                <p className="flex items-center gap-1.5 text-xs text-destructive">
                  <AlertCircle className="size-3.5 shrink-0" />
                  Account balance ({formatMoney(accountBalance, currency)}) is less than total
                  settlement amount.
                </p>
              ) : null}
            </div>

            {/* Reference */}
            <div className="space-y-1.5">
              <label className="font-medium text-foreground">Settlement Reference</label>
              <Input
                className="bg-card font-mono text-xs"
                placeholder="Bulk transfer ref, bank cheque #, batch payment ID…"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                maxLength={200}
              />
            </div>

            {/* Selected Expenses List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Selected Expenses ({expenses.length})</span>
                <span>Allocation Amount</span>
              </div>

              <div className="divide-y divide-border/60 rounded-xl border border-border bg-card">
                {expenses.map((expense) => {
                  const currentAlloc = allocations[expense.id] ?? expense.outstanding;
                  return (
                    <div
                      key={expense.id}
                      className="flex items-center justify-between gap-3 p-3 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <strong className="block font-medium text-foreground line-clamp-1">
                          {expense.description}
                        </strong>
                        <div className="flex items-center gap-1.5 text-muted-foreground mt-0.5">
                          <span className="font-mono tabular-nums">{expense.expense_number}</span>
                          {expense.payee_name ? <span>· {expense.payee_name}</span> : null}
                          <span>· Due: {formatMoney(expense.outstanding, currency)}</span>
                        </div>
                      </div>

                      <div className="w-28 shrink-0">
                        <Input
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0.01"
                          max={expense.outstanding}
                          value={currentAlloc}
                          onChange={(e) => handleAllocationChange(expense.id, e.target.value)}
                          className="h-8 text-right font-mono tabular-nums text-xs bg-muted/30"
                          required
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Total Summary */}
            <div className="flex items-center justify-between rounded-xl border border-primary/30 bg-primary/5 p-3.5">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-primary">
                  Total Settlement
                </span>
                <p className="text-xs text-muted-foreground mt-0.5">
                  1 atomic transaction recorded in account ledger
                </p>
              </div>
              <strong className="text-xl font-bold font-mono tabular-nums text-primary">
                {formatMoney(totalAmount, currency)}
              </strong>
            </div>
          </div>

          <DialogFooter className="shrink-0 flex-row items-center justify-end gap-2 border-t border-border bg-card/50 px-5 py-3">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={busy || !accountId || totalAmount <= 0 || hasInsufficientBalance}
            >
              {busy ? 'Settling…' : `Settle ${formatMoney(totalAmount, currency)}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
