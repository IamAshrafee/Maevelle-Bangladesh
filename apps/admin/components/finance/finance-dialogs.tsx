'use client';

import { AccountPicker } from './account-picker';
import { type FormEvent, type ReactNode, useEffect, useState } from 'react';

import type {
  CapitalContributorDto,
  FinanceExpenseDto,
  FinanceReconciliationDto,
  FinancialAccountDto,
} from '@maevelle/contracts';

import { useAdminCapability } from '@/components/admin-capabilities';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';
import { fetchApiData } from '@/lib/api';
import { formatMoney, type ExpenseCategoryDto } from '@/lib/finance/types';
import {
  CreateFinancialAccountDialog,
  type CreateFinancialAccountDialogProps,
} from './create-account-dialog';
import { TransferFundsDialog, type TransferFundsDialogProps } from './transfer-dialog';
import { BalanceCheckDialog, type BalanceCheckDialogProps } from './balance-check-dialog';

export {
  CreateFinancialAccountDialog,
  type CreateFinancialAccountDialogProps,
  TransferFundsDialog,
  type TransferFundsDialogProps,
  BalanceCheckDialog,
  type BalanceCheckDialogProps,
};

export type FinanceDialogState =
  | { readonly kind: 'account' }
  | { readonly kind: 'expense' }
  | { readonly kind: 'category' }
  | { readonly kind: 'expense-payment'; readonly expense: FinanceExpenseDto }
  | { readonly kind: 'transfer'; readonly defaultSourceAccount?: FinancialAccountDto }
  | { readonly kind: 'cash-adjustment' }
  | { readonly kind: 'balance-check'; readonly defaultAccount?: FinancialAccountDto }
  | { readonly kind: 'reconciliation-resolution'; readonly check: FinanceReconciliationDto }
  | { readonly kind: 'reconciliation-reopen'; readonly check: FinanceReconciliationDto };

type Command = (path: string, body: Record<string, unknown>) => Promise<void>;

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="grid gap-1.5 text-sm font-medium">
      {label}
      {children}
      {hint ? <span className="text-xs font-normal text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

function values(form: HTMLFormElement): Record<string, FormDataEntryValue> {
  return Object.fromEntries(new FormData(form));
}

export function FinanceCommandDialog({
  state,
  accounts,
  categories,
  busy,
  onClose,
  onCommand,
}: {
  readonly state: FinanceDialogState | undefined;
  readonly accounts: readonly FinancialAccountDto[];
  readonly categories: readonly ExpenseCategoryDto[];
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onCommand: Command;
}) {
  const canViewCapital = useAdminCapability('finance.capital.view');
  const canManageCapital = useAdminCapability('finance.capital.manage');
  const [contributors, setContributors] = useState<readonly CapitalContributorDto[]>([]);
  const [expenseFundingSource, setExpenseFundingSource] = useState<
    'UNPAID' | 'ACCOUNT' | 'OWNER_CAPITAL'
  >('UNPAID');
  const [paymentMethod, setPaymentMethod] = useState<'ACCOUNT' | 'OWNER_CAPITAL'>('ACCOUNT');
  const [adjustmentAccount, setAdjustmentAccount] = useState<FinancialAccountDto | null>(null);
  useEffect(() => {
    if (state?.kind !== 'cash-adjustment') setAdjustmentAccount(null);
  }, [state?.kind]);

  useEffect(() => {
    if (!canViewCapital) return;
    void fetchApiData<readonly CapitalContributorDto[]>('/admin/finance/capital/contributors')
      .then(setContributors)
      .catch(() => {});
  }, [canViewCapital]);

  const activeAccounts = accounts.filter((account) => account.status === 'ACTIVE');
  const activeContributors = contributors.filter((contributor) => contributor.status === 'ACTIVE');
  const submit =
    (path: string, map: (data: Record<string, FormDataEntryValue>) => Record<string, unknown>) =>
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      // The workspace displays the error and keeps this form open.
      await onCommand(path, map(values(event.currentTarget))).catch(() => {});
    };

  const [isFormDirty, setIsFormDirty] = useState(false);

  useEffect(() => {
    setIsFormDirty(false);
  }, [state]);

  const {
    handleOpenChange: handleSheetOpenChange,
    discardConfirmDialog: sheetDiscardConfirmDialog,
  } = useFormDialogLifecycle({
    isDirty: isFormDirty,
    isSubmitting: busy,
    onClose: () => {
      setIsFormDirty(false);
      onClose();
    },
    confirmTitle: 'Discard financial entry?',
    confirmDescription: 'You have entered transaction details. Closing now will discard them.',
  });

  if (state?.kind === 'account') {
    return (
      <CreateFinancialAccountDialog
        open={true}
        existingAccounts={accounts}
        busy={busy}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        onCommand={onCommand}
      />
    );
  }

  if (state?.kind === 'transfer') {
    return (
      <TransferFundsDialog
        open={true}
        defaultSourceAccount={state.defaultSourceAccount}
        busy={busy}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        onCommand={onCommand}
      />
    );
  }

  if (state?.kind === 'balance-check') {
    return (
      <BalanceCheckDialog
        open={true}
        defaultAccount={state.defaultAccount}
        busy={busy}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        onCommand={onCommand}
      />
    );
  }

  const isDialogGate =
    state?.kind === 'reconciliation-resolution' || state?.kind === 'reconciliation-reopen';

  return (
    <>
      <Sheet open={Boolean(state) && !isDialogGate} onOpenChange={handleSheetOpenChange}>
        <SheetContent side="right" className="gap-0 p-0 sm:max-w-lg">
          {state?.kind === 'expense' ? (
            <form
              className="flex min-h-0 flex-1 flex-col"
              onSubmit={submit('/admin/finance/expenses', (data) => ({
                categoryId: data.categoryId,
                description: data.description,
                amount: data.amount,
                currencyCode: String(data.currencyCode).toUpperCase(),
                expenseDate: data.expenseDate,
                accountId:
                  expenseFundingSource === 'ACCOUNT'
                    ? (data.accountId as string) || undefined
                    : undefined,
                capitalContributorId:
                  expenseFundingSource === 'OWNER_CAPITAL'
                    ? (data.capitalContributorId as string) || undefined
                    : undefined,
                payeeName: data.payeeName || undefined,
                externalReference: data.externalReference || undefined,
                paymentReference: data.paymentReference || undefined,
                notes: data.notes || undefined,
              }))}
            >
              <SheetHeader className="shrink-0 border-b border-border px-5 py-4 pr-11 text-left">
                <SheetTitle>Record expense</SheetTitle>
                <SheetDescription>
                  Record the obligation first. Pay it from a business account now, mark it
                  personally funded by an owner, or leave it unpaid.
                </SheetDescription>
              </SheetHeader>
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
                <Field label="Description">
                  <Textarea
                    name="description"
                    placeholder="Facebook advertising, equipment, supplies..."
                    required
                  />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Category">
                    <NativeSelect className="w-full" name="categoryId" required defaultValue="">
                      <option value="" disabled>
                        Choose category
                      </option>
                      {categories
                        .filter((category) => category.status === 'ACTIVE')
                        .map((category) => (
                          <option key={category.id} value={category.id}>
                            {category.name}
                          </option>
                        ))}
                    </NativeSelect>
                  </Field>
                  <Field label="Expense date">
                    <Input
                      name="expenseDate"
                      type="date"
                      defaultValue={new Date().toLocaleDateString('en-CA')}
                      required
                    />
                  </Field>
                  <Field label="Amount">
                    <Input name="amount" inputMode="decimal" placeholder="0.00" required />
                  </Field>
                  <Field label="Currency">
                    <Input
                      name="currencyCode"
                      defaultValue="BDT"
                      minLength={3}
                      maxLength={3}
                      required
                    />
                  </Field>
                  <Field
                    label="Payment status"
                    hint="Choose how this expense was paid, or leave unpaid."
                  >
                    <NativeSelect
                      className="w-full"
                      value={expenseFundingSource}
                      onChange={(e) =>
                        setExpenseFundingSource(
                          e.target.value as 'UNPAID' | 'ACCOUNT' | 'OWNER_CAPITAL',
                        )
                      }
                    >
                      <option value="UNPAID">Record as unpaid</option>
                      <option value="ACCOUNT">Pay from business account</option>
                      {canManageCapital ? (
                        <option value="OWNER_CAPITAL">Paid personally (Owner / Contributor)</option>
                      ) : null}
                    </NativeSelect>
                  </Field>
                  {expenseFundingSource === 'ACCOUNT' ? (
                    <Field
                      label="Account used"
                      hint="Choose the business account that paid this expense."
                    >
                      <NativeSelect className="w-full" name="accountId" required defaultValue="">
                        <option value="" disabled>
                          Choose account
                        </option>
                        {activeAccounts.map((account) => (
                          <option key={account.id} value={account.id}>
                            {account.name} ·{' '}
                            {formatMoney(account.ledger_balance, account.currency_code)}
                          </option>
                        ))}
                      </NativeSelect>
                    </Field>
                  ) : null}
                  {expenseFundingSource === 'OWNER_CAPITAL' ? (
                    <Field
                      label="Capital contributor"
                      hint="The owner or investor who paid with personal money."
                    >
                      <NativeSelect
                        className="w-full"
                        name="capitalContributorId"
                        required
                        defaultValue=""
                      >
                        <option value="" disabled>
                          Choose contributor
                        </option>
                        {activeContributors.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.displayName}
                          </option>
                        ))}
                      </NativeSelect>
                    </Field>
                  ) : null}
                </div>
                <details className="rounded-lg border px-3 py-2">
                  <summary className="cursor-pointer text-sm font-medium">Optional details</summary>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <Field label="Payee / vendor">
                      <Input
                        name="payeeName"
                        maxLength={200}
                        placeholder="Meta, Pathao, landlord…"
                      />
                    </Field>
                    <Field label="Expense reference">
                      <Input
                        name="externalReference"
                        maxLength={200}
                        placeholder="Invoice or receipt"
                      />
                    </Field>
                    <Field
                      label="Payment reference"
                      hint="Used only when an account is selected above."
                    >
                      <Input name="paymentReference" maxLength={200} />
                    </Field>
                    <Field label="Notes">
                      <Textarea name="notes" maxLength={2000} />
                    </Field>
                  </div>
                </details>
              </div>
              <SheetFooter className="shrink-0 flex-row items-center justify-end gap-2 border-t border-border bg-card/50 px-5 py-3">
                <Button type="button" variant="outline" onClick={onClose}>
                  Cancel
                </Button>
                <Button type="submit" disabled={busy || categories.length === 0}>
                  Record expense
                </Button>
              </SheetFooter>
            </form>
          ) : null}

          {state?.kind === 'category' ? (
            <form
              className="flex min-h-0 flex-1 flex-col"
              onSubmit={submit('/admin/finance/categories', (data) => ({
                code: String(data.code).trim().toUpperCase(),
                name: data.name,
                classification: 'OPERATING',
              }))}
            >
              <SheetHeader className="shrink-0 border-b border-border px-5 py-4 pr-11 text-left">
                <SheetTitle>Add expense category</SheetTitle>
                <SheetDescription>
                  Keep categories broad enough to remain useful in reporting.
                </SheetDescription>
              </SheetHeader>
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
                <Field label="Name">
                  <Input name="name" placeholder="Advertising" required />
                </Field>
                <Field label="Code">
                  <Input name="code" placeholder="ADVERTISING" required />
                </Field>
              </div>
              <SheetFooter className="shrink-0 flex-row items-center justify-end gap-2 border-t border-border bg-card/50 px-5 py-3">
                <Button type="button" variant="outline" onClick={onClose}>
                  Cancel
                </Button>
                <Button type="submit" disabled={busy}>
                  Add category
                </Button>
              </SheetFooter>
            </form>
          ) : null}

          {state?.kind === 'expense-payment' ? (
            <form
              className="flex min-h-0 flex-1 flex-col"
              onSubmit={async (event) => {
                event.preventDefault();
                const formValues = values(event.currentTarget);
                try {
                  if (paymentMethod === 'OWNER_CAPITAL') {
                    await onCommand(
                      `/admin/finance/expenses/${state.expense.id}/owner-funded-payments`,
                      {
                        contributorId: formValues.contributorId,
                        amount: formValues.amount,
                        reference: formValues.reference || undefined,
                        occurredAt: new Date().toISOString(),
                      },
                    );
                  } else {
                    await onCommand(`/admin/finance/expenses/${state.expense.id}/pay`, {
                      accountId: formValues.accountId,
                      amount: formValues.amount,
                      reference: formValues.reference || undefined,
                    });
                  }
                } catch {
                  /* The workspace displays the rejection and keeps the form open. */
                }
              }}
            >
              <SheetHeader className="shrink-0 border-b border-border px-5 py-4 pr-11 text-left">
                <SheetTitle>Pay {state.expense.expense_number}</SheetTitle>
                <SheetDescription>
                  Outstanding {formatMoney(state.expense.outstanding, state.expense.currency_code)}.
                  Choose whether a business account or an owner personally paid this expense.
                </SheetDescription>
              </SheetHeader>
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
                <Field label="Payment method">
                  <NativeSelect
                    className="w-full"
                    value={paymentMethod}
                    onChange={(e) =>
                      setPaymentMethod(e.target.value as 'ACCOUNT' | 'OWNER_CAPITAL')
                    }
                  >
                    <option value="ACCOUNT">Pay from business account</option>
                    {canManageCapital ? (
                      <option value="OWNER_CAPITAL">Paid personally (Owner / Contributor)</option>
                    ) : null}
                  </NativeSelect>
                </Field>
                {paymentMethod === 'ACCOUNT' ? (
                  <Field label="Account used">
                    <NativeSelect className="w-full" name="accountId" required defaultValue="">
                      <option value="" disabled>
                        Choose account
                      </option>
                      {activeAccounts
                        .filter((account) => account.currency_code === state.expense.currency_code)
                        .map((account) => (
                          <option key={account.id} value={account.id}>
                            {account.name} ·{' '}
                            {formatMoney(account.ledger_balance, account.currency_code)}
                          </option>
                        ))}
                    </NativeSelect>
                  </Field>
                ) : (
                  <Field
                    label="Capital contributor"
                    hint="The owner or investor who paid with personal money."
                  >
                    <NativeSelect className="w-full" name="contributorId" required defaultValue="">
                      <option value="" disabled>
                        Choose contributor
                      </option>
                      {activeContributors.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.displayName}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                )}
                <Field label="Amount">
                  <Input
                    name="amount"
                    inputMode="decimal"
                    defaultValue={state.expense.outstanding}
                    required
                  />
                </Field>
                <Field
                  label="Payment reference"
                  hint="Optional bank, wallet, invoice, receipt, or personal voucher reference."
                >
                  <Input name="reference" maxLength={200} />
                </Field>
              </div>
              <SheetFooter className="shrink-0 flex-row items-center justify-end gap-2 border-t border-border bg-card/50 px-5 py-3">
                <Button type="button" variant="outline" onClick={onClose}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={
                    busy ||
                    (paymentMethod === 'ACCOUNT' && activeAccounts.length === 0) ||
                    (paymentMethod === 'OWNER_CAPITAL' && activeContributors.length === 0)
                  }
                >
                  Record payment
                </Button>
              </SheetFooter>
            </form>
          ) : null}

          {state?.kind === 'cash-adjustment' ? (
            <form
              className="flex min-h-0 flex-1 flex-col"
              onSubmit={submit('/admin/finance/movements', (data) => ({
                accountId: adjustmentAccount?.id,
                amount: data.amount,
                description: data.description,
              }))}
            >
              <SheetHeader className="shrink-0 border-b border-border px-5 py-4 pr-11 text-left">
                <SheetTitle>Record account adjustment</SheetTitle>
                <SheetDescription>
                  Use only for real money movements not represented by a payment, refund, expense,
                  or transfer. Enter a negative amount for money out.
                </SheetDescription>
              </SheetHeader>
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
                <div className="grid gap-1 text-sm">
                  <label htmlFor="cash-adjustment-account">Account</label>
                  <AccountPicker
                    id="cash-adjustment-account"
                    label="Account"
                    selected={adjustmentAccount}
                    onSelect={setAdjustmentAccount}
                    disabled={busy}
                  />
                </div>
                <Field label="Signed amount">
                  <Input name="amount" inputMode="decimal" placeholder="1000 or -1000" required />
                </Field>
                <Field label="Reason">
                  <Textarea name="description" required />
                </Field>
              </div>
              <SheetFooter className="shrink-0 flex-row items-center justify-end gap-2 border-t border-border bg-card/50 px-5 py-3">
                <Button type="button" variant="outline" onClick={onClose}>
                  Cancel
                </Button>
                <Button type="submit" disabled={busy || !adjustmentAccount}>
                  Record adjustment
                </Button>
              </SheetFooter>
            </form>
          ) : null}
        </SheetContent>
      </Sheet>
      {sheetDiscardConfirmDialog}

      <Dialog
        open={Boolean(state) && isDialogGate}
        onOpenChange={(open) => (open ? undefined : onClose())}
      >
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
          {state?.kind === 'reconciliation-resolution' ? (
            <form
              className="grid gap-4"
              onSubmit={submit(
                `/admin/finance/reconciliations/${state.check.id}/resolve`,
                (data) => ({
                  resolutionCode: data.resolutionCode,
                  note: data.note,
                }),
              )}
            >
              <DialogHeader>
                <DialogTitle>Resolve balance difference</DialogTitle>
                <DialogDescription>
                  Close the difference for {state.check.account_name}. This records an auditable
                  explanation and never rewrites ledger entries.
                </DialogDescription>
              </DialogHeader>
              <div className="grid grid-cols-3 gap-3 rounded-lg border bg-muted/30 p-3 text-sm">
                <span>
                  <small className="block text-muted-foreground">Ledger</small>
                  <strong>{formatMoney(state.check.ledger_balance)}</strong>
                </span>
                <span>
                  <small className="block text-muted-foreground">Observed</small>
                  <strong>{formatMoney(state.check.observed_balance)}</strong>
                </span>
                <span>
                  <small className="block text-muted-foreground">Difference</small>
                  <strong>{formatMoney(state.check.difference_amount)}</strong>
                </span>
              </div>
              <Field label="Resolution">
                <NativeSelect
                  className="w-full"
                  name="resolutionCode"
                  defaultValue="EXPLAINED_DIFFERENCE"
                >
                  <option value="EXPLAINED_DIFFERENCE">Difference explained</option>
                  <option value="EXTERNAL_BALANCE_CORRECTED">External balance corrected</option>
                </NativeSelect>
              </Field>
              <Field
                label="Resolution note"
                hint="Explain the evidence checked and why no ledger rewrite is required."
              >
                <Textarea name="note" minLength={4} maxLength={1000} required />
              </Field>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={onClose}>
                  Cancel
                </Button>
                <Button type="submit" disabled={busy}>
                  Resolve difference
                </Button>
              </DialogFooter>
            </form>
          ) : null}

          {state?.kind === 'reconciliation-reopen' ? (
            <form
              className="grid gap-4"
              onSubmit={submit(
                `/admin/finance/reconciliations/${state.check.id}/reopen`,
                (data) => ({
                  note: data.note,
                }),
              )}
            >
              <DialogHeader>
                <DialogTitle>Reopen balance difference</DialogTitle>
                <DialogDescription>
                  Reopen the discrepancy for {state.check.account_name}. The earlier resolution
                  stays in audit history and this reason is recorded as a new event.
                </DialogDescription>
              </DialogHeader>
              <Field label="Reason for reopening">
                <Textarea name="note" minLength={4} maxLength={1000} required />
              </Field>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={onClose}>
                  Cancel
                </Button>
                <Button type="submit" disabled={busy}>
                  Reopen difference
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
