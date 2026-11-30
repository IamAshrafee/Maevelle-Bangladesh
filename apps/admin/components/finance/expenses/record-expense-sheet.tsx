'use client';

import * as React from 'react';
import { AlertCircle, Plus, Receipt } from 'lucide-react';
import type { CapitalContributorDto, FinancialAccountDto } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';
import { formatMoney, type ExpenseCategoryDto } from '@/lib/finance/types';

export interface RecordExpenseSheetProps {
  readonly open: boolean;
  readonly categories: readonly ExpenseCategoryDto[];
  readonly accounts: readonly FinancialAccountDto[];
  readonly contributors: readonly CapitalContributorDto[];
  readonly canManageCapital: boolean;
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onOpenCategoryDialog?: (() => void) | undefined;
  readonly onSubmit: (data: {
    categoryId: string;
    amount: string;
    currencyCode: string;
    description: string;
    expenseDate: string;
    payeeName?: string | undefined;
    externalReference?: string | undefined;
    notes?: string | undefined;
    accountId?: string | undefined;
    capitalContributorId?: string | undefined;
    paymentReference?: string | undefined;
  }) => Promise<void>;
}

export function RecordExpenseSheet({
  open,
  categories,
  accounts,
  contributors,
  canManageCapital,
  busy,
  onOpenChange,
  onOpenCategoryDialog,
  onSubmit,
}: RecordExpenseSheetProps) {
  const [description, setDescription] = React.useState('');
  const [payeeName, setPayeeName] = React.useState('');
  const [categoryId, setCategoryId] = React.useState('');
  const [expenseDate, setExpenseDate] = React.useState(new Date().toLocaleDateString('en-CA'));
  const [amount, setAmount] = React.useState('');
  const [fundingSource, setFundingSource] = React.useState<'UNPAID' | 'ACCOUNT' | 'OWNER_CAPITAL'>(
    'UNPAID',
  );
  const [accountId, setAccountId] = React.useState('');
  const [contributorId, setContributorId] = React.useState('');
  const [externalReference, setExternalReference] = React.useState('');
  const [paymentReference, setPaymentReference] = React.useState('');
  const [notes, setNotes] = React.useState('');

  const activeAccounts = React.useMemo(
    () => accounts.filter((a) => a.status === 'ACTIVE'),
    [accounts],
  );
  const activeCategories = React.useMemo(
    () => categories.filter((c) => c.status === 'ACTIVE'),
    [categories],
  );
  const activeContributors = React.useMemo(
    () => contributors.filter((c) => c.status === 'ACTIVE'),
    [contributors],
  );

  // Set default category if available
  React.useEffect(() => {
    if (!categoryId && activeCategories.length > 0 && activeCategories[0]) {
      setCategoryId(activeCategories[0].id);
    }
  }, [categoryId, activeCategories]);

  // Selected account balance check
  const selectedAccount = activeAccounts.find((a) => a.id === accountId);
  const accountBalance = selectedAccount ? Number(selectedAccount.ledger_balance) : 0;
  const numAmount = Number(amount || 0);
  const hasInsufficientBalance =
    fundingSource === 'ACCOUNT' && selectedAccount && numAmount > accountBalance;

  const isDirty = Boolean(description || payeeName || amount || externalReference || notes);

  const resetForm = () => {
    setDescription('');
    setPayeeName('');
    setExpenseDate(new Date().toLocaleDateString('en-CA'));
    setAmount('');
    setFundingSource('UNPAID');
    setAccountId('');
    setContributorId('');
    setExternalReference('');
    setPaymentReference('');
    setNotes('');
  };

  const { handleOpenChange, discardConfirmDialog } = useFormDialogLifecycle({
    isDirty,
    isSubmitting: busy,
    onClose: () => {
      resetForm();
      onOpenChange(false);
    },
    confirmTitle: 'Discard expense draft?',
    confirmDescription: 'You have entered details for this expense. Closing now will discard them.',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (numAmount <= 0) return;
    if (fundingSource === 'ACCOUNT' && (!accountId || hasInsufficientBalance)) return;
    if (fundingSource === 'OWNER_CAPITAL' && !contributorId) return;

    await onSubmit({
      categoryId,
      amount: String(numAmount),
      currencyCode: 'BDT',
      description: description.trim(),
      expenseDate,
      payeeName: payeeName.trim() || undefined,
      externalReference: externalReference.trim() || undefined,
      notes: notes.trim() || undefined,
      accountId: fundingSource === 'ACCOUNT' ? accountId : undefined,
      capitalContributorId: fundingSource === 'OWNER_CAPITAL' ? contributorId : undefined,
      paymentReference: paymentReference.trim() || undefined,
    });
    resetForm();
  };

  return (
    <>
      <Sheet open={open} onOpenChange={handleOpenChange}>
        <SheetContent side="right" className="gap-0 p-0 sm:max-w-lg">
          <form className="flex min-h-0 flex-1 flex-col" onSubmit={handleSubmit}>
            <SheetHeader className="shrink-0 border-b border-border px-5 py-4 pr-11 text-left">
              <SheetTitle className="flex items-center gap-2">
                <Receipt className="size-4 text-primary" /> Record Business Expense
              </SheetTitle>
              <SheetDescription>
                Record operational obligations, supply fees, or utility costs. You can pay now or
                leave unpaid.
              </SheetDescription>
            </SheetHeader>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 text-sm">
              {/* Description */}
              <div className="space-y-1.5">
                <label className="font-medium text-foreground">
                  Description <span className="text-destructive">*</span>
                </label>
                <Input
                  className="bg-card"
                  placeholder="Office internet bill, courier shipment fee, packaging…"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  required
                />
              </div>

              {/* Payee / Vendor */}
              <div className="space-y-1.5">
                <label className="font-medium text-foreground">Payee / Vendor</label>
                <Input
                  className="bg-card"
                  placeholder="Pathao, Daraz Hub, Electric Supply, Meta…"
                  value={payeeName}
                  onChange={(e) => setPayeeName(e.target.value)}
                  maxLength={200}
                />
              </div>

              {/* Category & Date Grid */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="font-medium text-foreground">
                      Category <span className="text-destructive">*</span>
                    </label>
                    {onOpenCategoryDialog ? (
                      <button
                        type="button"
                        onClick={onOpenCategoryDialog}
                        className="text-xs text-primary hover:underline flex items-center gap-0.5"
                      >
                        <Plus className="size-3" /> Add new
                      </button>
                    ) : null}
                  </div>
                  <NativeSelect
                    className="w-full bg-card"
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    required
                  >
                    {activeCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>

                <div className="space-y-1.5">
                  <label className="font-medium text-foreground">
                    Expense Date <span className="text-destructive">*</span>
                  </label>
                  <Input
                    className="bg-card"
                    type="date"
                    value={expenseDate}
                    onChange={(e) => setExpenseDate(e.target.value)}
                    required
                  />
                </div>
              </div>

              {/* Amount */}
              <div className="space-y-1.5">
                <label className="font-medium text-foreground">
                  Amount (BDT ৳) <span className="text-destructive">*</span>
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-muted-foreground font-mono">
                    ৳
                  </span>
                  <Input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0.01"
                    placeholder="0.00"
                    className="pl-8 bg-card font-mono tabular-nums text-base"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    required
                  />
                </div>
              </div>

              {/* Funding & Payment Method */}
              <div className="space-y-3 rounded-xl border border-border/70 bg-muted/20 p-4">
                <div className="space-y-1.5">
                  <label className="font-medium text-foreground">Payment Status</label>
                  <NativeSelect
                    className="w-full bg-card"
                    value={fundingSource}
                    onChange={(e) =>
                      setFundingSource(e.target.value as 'UNPAID' | 'ACCOUNT' | 'OWNER_CAPITAL')
                    }
                  >
                    <option value="UNPAID">Leave Unpaid (Pay Later)</option>
                    <option value="ACCOUNT">Pay from Business Account</option>
                    {canManageCapital ? (
                      <option value="OWNER_CAPITAL">Paid Personally (Owner Capital)</option>
                    ) : null}
                  </NativeSelect>
                </div>

                {fundingSource === 'ACCOUNT' ? (
                  <div className="space-y-2 pt-1 border-t border-border/50">
                    <label className="font-medium text-foreground">
                      Business Account <span className="text-destructive">*</span>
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
                        Selected account balance ({formatMoney(accountBalance, 'BDT')}) is less than
                        expense amount.
                      </p>
                    ) : null}

                    <div className="space-y-1 pt-1">
                      <label className="text-xs text-muted-foreground">
                        Payment Reference / TrxID
                      </label>
                      <Input
                        className="bg-card h-8 text-xs font-mono"
                        placeholder="Cheque #, bKash TrxID, transfer ref…"
                        value={paymentReference}
                        onChange={(e) => setPaymentReference(e.target.value)}
                        maxLength={200}
                      />
                    </div>
                  </div>
                ) : null}

                {fundingSource === 'OWNER_CAPITAL' ? (
                  <div className="space-y-2 pt-1 border-t border-border/50">
                    <label className="font-medium text-foreground">
                      Capital Contributor <span className="text-destructive">*</span>
                    </label>
                    <NativeSelect
                      className="w-full bg-card"
                      value={contributorId}
                      onChange={(e) => setContributorId(e.target.value)}
                      required
                    >
                      <option value="" disabled>
                        Select owner / investor
                      </option>
                      {activeContributors.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.displayName}
                        </option>
                      ))}
                    </NativeSelect>
                    <p className="text-xs text-muted-foreground">
                      This will automatically credit the owner&apos;s capital account.
                    </p>
                  </div>
                ) : null}
              </div>

              {/* Optional Reference & Notes */}
              <div className="space-y-3 pt-1">
                <div className="space-y-1.5">
                  <label className="font-medium text-foreground">Invoice / Bill Reference</label>
                  <Input
                    className="bg-card font-mono text-xs"
                    placeholder="INV-2026-081, Receipt #…"
                    value={externalReference}
                    onChange={(e) => setExternalReference(e.target.value)}
                    maxLength={200}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="font-medium text-foreground">Internal Notes</label>
                  <Textarea
                    className="bg-card min-h-[60px] text-xs"
                    placeholder="Memo, breakdown of items, approvals…"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    maxLength={2000}
                  />
                </div>
              </div>
            </div>

            <SheetFooter className="shrink-0 flex-row items-center justify-end gap-2 border-t border-border bg-card/50 px-5 py-3.5">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={busy || !description.trim() || numAmount <= 0 || hasInsufficientBalance}
              >
                {busy ? 'Recording…' : 'Record Expense'}
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>
      {discardConfirmDialog}
    </>
  );
}
