'use client';

import * as React from 'react';
import { AlertCircle, CreditCard } from 'lucide-react';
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

export interface PayExpenseDialogProps {
  readonly open: boolean;
  readonly expense: FinanceExpenseDto | null;
  readonly accounts: readonly FinancialAccountDto[];
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onPay: (data: {
    expenseId: string;
    accountId: string;
    amount: string;
    reference?: string | undefined;
  }) => Promise<void>;
}

export function PayExpenseDialog({
  open,
  expense,
  accounts,
  busy,
  onOpenChange,
  onPay,
}: PayExpenseDialogProps) {
  const [accountId, setAccountId] = React.useState('');
  const [amount, setAmount] = React.useState('');
  const [reference, setReference] = React.useState('');

  const activeAccounts = React.useMemo(
    () => accounts.filter((a) => a.status === 'ACTIVE'),
    [accounts],
  );

  React.useEffect(() => {
    if (expense) {
      setAmount(expense.outstanding);
      setReference('');
      if (activeAccounts.length > 0 && !accountId && activeAccounts[0]) {
        setAccountId(activeAccounts[0].id);
      }
    }
  }, [expense, activeAccounts, accountId]);

  if (!expense) return null;

  const numAmount = Number(amount || 0);
  const remainingOutstanding = Number(expense.outstanding || 0);
  const selectedAccount = activeAccounts.find((a) => a.id === accountId);
  const accountBalance = selectedAccount ? Number(selectedAccount.ledger_balance) : 0;
  const hasInsufficientBalance = selectedAccount && numAmount > accountBalance;
  const exceedsOutstanding = numAmount > remainingOutstanding;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (numAmount <= 0 || hasInsufficientBalance || exceedsOutstanding || !accountId) return;

    await onPay({
      expenseId: expense.id,
      accountId,
      amount: String(numAmount),
      reference: reference.trim() || undefined,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CreditCard className="size-5 text-primary" /> Pay Business Expense
            </DialogTitle>
            <DialogDescription>
              Disburse payment from a business account to settle {expense.expense_number}.
            </DialogDescription>
          </DialogHeader>

          {/* Expense Summary Box */}
          <div className="rounded-xl border border-border/80 bg-muted/30 p-3.5 space-y-1 text-sm">
            <div className="flex items-start justify-between gap-2">
              <span className="font-semibold text-foreground line-clamp-1">
                {expense.description}
              </span>
              <span className="font-mono text-xs text-muted-foreground whitespace-nowrap">
                {expense.expense_number}
              </span>
            </div>
            {expense.payee_name ? (
              <p className="text-xs text-muted-foreground">Payee: {expense.payee_name}</p>
            ) : null}
            <div className="flex items-center justify-between text-xs pt-2 border-t border-border/60">
              <span className="text-muted-foreground">Outstanding Due:</span>
              <strong className="font-mono tabular-nums text-warning text-sm font-semibold">
                {formatMoney(expense.outstanding, expense.currency_code)}
              </strong>
            </div>
          </div>

          {/* Payment Account */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-foreground">
              Paying Account <span className="text-destructive">*</span>
            </label>
            <NativeSelect
              className="w-full bg-card"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              required
            >
              <option value="" disabled>
                Select business account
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
                Insufficient funds. Account balance is{' '}
                {formatMoney(accountBalance, expense.currency_code)}.
              </p>
            ) : null}
          </div>

          {/* Payment Amount */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium text-foreground">
                Payment Amount <span className="text-destructive">*</span>
              </label>
              <button
                type="button"
                className="text-xs text-primary hover:underline"
                onClick={() => setAmount(expense.outstanding)}
              >
                Pay Full Balance
              </button>
            </div>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-muted-foreground font-mono">
                ৳
              </span>
              <Input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                max={expense.outstanding}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="pl-8 bg-card font-mono tabular-nums text-base"
                required
              />
            </div>
            {exceedsOutstanding ? (
              <p className="text-xs text-destructive">
                Payment amount cannot exceed remaining balance of{' '}
                {formatMoney(expense.outstanding, expense.currency_code)}.
              </p>
            ) : null}
          </div>

          {/* Reference */}
          <div className="space-y-1.5">
            <label className="text-sm font-medium text-foreground">Payment Reference</label>
            <Input
              className="bg-card font-mono text-xs"
              placeholder="Bank transfer #, bKash TrxID, cheque #…"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              maxLength={200}
            />
          </div>

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                busy || !accountId || numAmount <= 0 || hasInsufficientBalance || exceedsOutstanding
              }
            >
              {busy
                ? 'Processing…'
                : `Disburse ${formatMoney(numAmount || 0, expense.currency_code)}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
