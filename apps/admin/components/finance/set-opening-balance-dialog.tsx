'use client';

import { type FormEvent, useState } from 'react';
import type { FinanceAccountDetailDto } from '@maevelle/contracts';
import { AlertTriangle, DollarSign } from 'lucide-react';

import { ActionDialog } from '@/components/ui/action-dialog';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { MoneyField } from '@/components/ui/money-field';
import { Textarea } from '@/components/ui/textarea';
import { useAdminContext } from '@/components/admin-capabilities';
import { createFinanceCommand } from '@/lib/finance/command';
import { formatMoney } from '@/lib/finance/types';

export interface SetOpeningBalanceDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly account: FinanceAccountDetailDto;
  readonly onSuccess: () => Promise<void> | void;
}

export function SetOpeningBalanceDialog({
  open,
  onOpenChange,
  account,
  onSuccess,
}: SetOpeningBalanceDialogProps) {
  const [amount, setAmount] = useState('');
  const owner = useAdminContext();
  const [sendCommand] = useState(createFinanceCommand);
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const resetForm = () => {
    setAmount('');
    setDescription('');
    setError(null);
    setValidationError(null);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetForm();
    }
    onOpenChange(nextOpen);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setValidationError(null);

    const cleanAmount = amount.replace(/,/g, '').trim();
    const num = Number(cleanAmount);
    if (!cleanAmount || isNaN(num) || num <= 0) {
      setValidationError('Please enter a valid amount greater than zero.');
      return;
    }

    setBusy(true);
    try {
      await sendCommand(
        `/admin/finance/accounts/${encodeURIComponent(account.id)}/opening-balance`,
        {
          amount: cleanAmount,
          description: description.trim() || undefined,
        },
        owner,
      );
      handleOpenChange(false);
      await onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record opening balance.');
    } finally {
      setBusy(false);
    }
  };

  const isDirty = Boolean(amount.trim() || description.trim());

  return (
    <ActionDialog
      open={open}
      onOpenChange={handleOpenChange}
      title="Set Initial Opening Balance"
      description={`Record the one-time starting float or initial balance for ${account.name}.`}
      icon={DollarSign}
      presentation="sheet"
      size="md"
      busy={busy}
      isDirty={isDirty}
      confirmDiscardTitle="Discard opening balance entry?"
      confirmDiscardDescription="You have entered an opening balance. Closing now will discard your entry."
      submitLabel="Record Opening Balance"
      busyLabel="Recording..."
      submitDisabled={busy || !amount.trim()}
      error={error}
      onSubmit={handleSubmit}
    >
      <div className="space-y-4">
        <div className="rounded-lg border bg-muted/40 p-3 text-sm">
          <div className="flex items-center justify-between">
            <span className="font-medium text-foreground">{account.name}</span>
            <Badge variant="outline">{account.currency_code}</Badge>
          </div>
          <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
            <span>Account code: {account.account_number}</span>
            <span>
              Current balance: {formatMoney(account.ledger_balance, account.currency_code)}
            </span>
          </div>
        </div>

        <Alert className="border-warning/30 bg-warning/10 text-warning">
          <AlertTriangle className="size-4 text-warning" />
          <AlertTitle className="text-xs font-semibold">One-time action</AlertTitle>
          <AlertDescription className="text-xs">
            This opening balance can only be set once, before any account movements. After posting,
            it cannot be changed or resubmitted.
          </AlertDescription>
        </Alert>

        <MoneyField
          id="opening-balance-amount"
          label={`Opening balance amount (${account.currency_code})`}
          currencySymbol={account.currency_code === 'BDT' ? '৳' : account.currency_code}
          placeholder="15,000.00"
          value={amount}
          onChange={(val) => {
            setAmount(val);
            setValidationError(null);
          }}
          error={validationError}
          description="Enter the starting funds or cash float deposited into this account."
          required
        />

        <Field>
          <FieldLabel htmlFor="opening-balance-description">
            Description or notes (optional)
          </FieldLabel>
          <Textarea
            id="opening-balance-description"
            rows={2}
            maxLength={500}
            disabled={busy}
            placeholder="e.g. Initial float, Owner capital, or Cash drawer opening"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <FieldDescription>
            Optional reference recorded with this ledger transaction and in the audit log.
          </FieldDescription>
        </Field>
      </div>
    </ActionDialog>
  );
}
