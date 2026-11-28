'use client';

import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import type { FinancialAccountDto } from '@maevelle/contracts';
import { ArrowLeftRight } from 'lucide-react';

import { ActionDialog } from '@/components/ui/action-dialog';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group';
import { AccountPicker } from './account-picker';
import { formatMoney } from '@/lib/finance/types';
import { financeAmount, financeUnits } from '@/lib/finance/money';

export interface TransferFundsDialogProps {
  readonly open: boolean;
  readonly defaultSourceAccount?: FinancialAccountDto | undefined;
  readonly busy?: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSuccess?: () => void;
  readonly onCommand: (path: string, body: Record<string, unknown>) => Promise<void>;
}

export function TransferFundsDialog({
  open,
  defaultSourceAccount,
  busy = false,
  onOpenChange,
  onSuccess,
  onCommand,
}: TransferFundsDialogProps) {
  const [sourceAccount, setSourceAccount] = useState<FinancialAccountDto | null>(null);
  const [destinationAccount, setDestinationAccount] = useState<FinancialAccountDto | null>(null);
  const sourceAccountId = sourceAccount?.id;
  const destinationAccountId = destinationAccount?.id;
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [inDialogError, setInDialogError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Initialize or reset source/destination when opened
  useEffect(() => {
    if (open) {
      setInDialogError(null);
      setIsSubmitting(false);
      setAmount('');
      setReference('');

      setSourceAccount(defaultSourceAccount?.status === 'ACTIVE' ? defaultSourceAccount : null);
      setDestinationAccount(null);
    }
  }, [open, defaultSourceAccount]);

  const currencyCode = sourceAccount?.currency_code ?? 'BDT';
  const sourceBalanceUnits = useMemo(
    () => (sourceAccount ? financeUnits(sourceAccount.ledger_balance) : 0n),
    [sourceAccount],
  );

  function handleSourceChange(account: FinancialAccountDto | null) {
    setSourceAccount(account);
    if (
      !account ||
      destinationAccount?.id === account.id ||
      destinationAccount?.currency_code !== account.currency_code
    ) {
      setDestinationAccount(null);
    }
  }

  function handleSwapAccounts() {
    if (!sourceAccount || !destinationAccount) return;
    setSourceAccount(destinationAccount);
    setDestinationAccount(sourceAccount);
  }

  const cleanAmount = useMemo(() => amount.replace(/,/g, '').trim(), [amount]);
  const parsedAmount = useMemo(() => {
    try {
      return cleanAmount ? financeUnits(cleanAmount) : 0n;
    } catch {
      return null;
    }
  }, [cleanAmount]);

  const isAmountInvalid = useMemo(() => {
    if (!cleanAmount) return false;
    return (
      parsedAmount === null ||
      parsedAmount <= 0n ||
      !/^(?:0|[1-9]\d{0,15})(\.\d{1,4})?$/.test(cleanAmount)
    );
  }, [cleanAmount, parsedAmount]);

  const isInsufficientBalance = useMemo(() => {
    if (!sourceAccount || parsedAmount === null || parsedAmount <= 0n) return false;
    return parsedAmount > sourceBalanceUnits;
  }, [parsedAmount, sourceAccount, sourceBalanceUnits]);

  const fillMaxAmount = useCallback(() => {
    if (sourceBalanceUnits > 0n) {
      setAmount(financeAmount(sourceBalanceUnits));
    }
  }, [sourceBalanceUnits]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setInDialogError(null);

    if (!sourceAccountId || !destinationAccountId) {
      setInDialogError('Both source and destination accounts are required.');
      return;
    }

    if (sourceAccountId === destinationAccountId) {
      setInDialogError('Source and destination accounts must differ.');
      return;
    }

    if (isAmountInvalid || parsedAmount === null || parsedAmount <= 0n) {
      setInDialogError('Please enter a valid transfer amount greater than zero.');
      return;
    }

    if (isInsufficientBalance) {
      setInDialogError(
        `Insufficient balance. Source account only has ${currencyCode} ${formatMoney(sourceAccount?.ledger_balance ?? 0, currencyCode)} available.`,
      );
      return;
    }

    setIsSubmitting(true);
    try {
      await onCommand('/admin/finance/transfers', {
        sourceAccountId,
        destinationAccountId,
        amount: cleanAmount,
        reference: reference.trim() || undefined,
      });

      onOpenChange(false);
      onSuccess?.();
    } catch (error) {
      setInDialogError(
        error instanceof Error ? error.message : 'Internal transfer could not be processed.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const isFormBusy = busy || isSubmitting;
  const canSubmit =
    !isFormBusy &&
    Boolean(sourceAccountId) &&
    Boolean(destinationAccountId) &&
    Boolean(cleanAmount) &&
    !isAmountInvalid &&
    !isInsufficientBalance;

  const isDirty = Boolean(amount.trim() || reference.trim());

  return (
    <ActionDialog
      open={open}
      onOpenChange={onOpenChange}
      presentation="sheet"
      size="lg"
      title="Transfer between accounts"
      description="Internal transfers move money without recording revenue or expenses."
      onSubmit={handleSubmit}
      error={inDialogError}
      busy={isFormBusy}
      isDirty={isDirty}
      confirmDiscardTitle="Discard transfer?"
      confirmDiscardDescription="You have entered transfer details. Closing now will discard them."
      submitLabel="Transfer funds"
      busyLabel="Transferring…"
      submitDisabled={!canSubmit}
    >
      <div className="grid gap-3.5">
        {/* From Account */}
        <Field>
          <div className="flex items-center justify-between">
            <FieldLabel htmlFor="transfer-source" className="text-xs font-medium">
              From account
            </FieldLabel>
            {sourceAccount ? (
              <span className="text-[11px] text-muted-foreground">
                Available:{' '}
                <strong className="text-foreground">
                  {formatMoney(sourceAccount.ledger_balance, currencyCode)}
                </strong>
              </span>
            ) : null}
          </div>
          {open && (
            <AccountPicker
              id="transfer-source"
              label="Source account"
              selected={sourceAccount}
              onSelect={handleSourceChange}
              disabled={isFormBusy}
            />
          )}
        </Field>

        {/* Swap button divider */}
        <div className="relative -my-1 flex items-center justify-center">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-border/60" />
          </div>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={handleSwapAccounts}
            disabled={isFormBusy || !destinationAccountId}
            className="relative z-10 h-6 gap-1 rounded-full bg-background px-2.5 text-[11px] text-muted-foreground hover:text-foreground"
            title="Swap source and destination"
          >
            <ArrowLeftRight className="size-3" /> Swap
          </Button>
        </div>

        {/* To Account */}
        <Field>
          <div className="flex items-center justify-between">
            <FieldLabel htmlFor="transfer-destination" className="text-xs font-medium">
              To account
            </FieldLabel>
            {destinationAccount ? (
              <span className="text-[11px] text-muted-foreground">
                Current:{' '}
                <strong className="text-foreground">
                  {formatMoney(destinationAccount.ledger_balance, destinationAccount.currency_code)}
                </strong>
              </span>
            ) : null}
          </div>
          {open && sourceAccount && (
            <AccountPicker
              id="transfer-destination"
              label="Destination account"
              key={sourceAccount.id}
              selected={destinationAccount}
              onSelect={setDestinationAccount}
              currency={sourceAccount.currency_code}
              excludeId={sourceAccount.id}
              disabled={isFormBusy}
            />
          )}
        </Field>

        {/* Transfer Amount */}
        <Field>
          <FieldLabel htmlFor="transfer-amount" className="text-xs font-medium">
            Amount
          </FieldLabel>
          <InputGroup>
            <InputGroupAddon align="inline-start">
              <span className="text-xs font-medium text-muted-foreground">{currencyCode}</span>
            </InputGroupAddon>
            <InputGroupInput
              id="transfer-amount"
              name="amount"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              inputMode="decimal"
              disabled={isFormBusy}
              required
            />
            {sourceBalanceUnits > 0n ? (
              <InputGroupButton
                size="xs"
                onClick={fillMaxAmount}
                disabled={isFormBusy}
                title={`Fill max available (${formatMoney(financeAmount(sourceBalanceUnits), currencyCode)})`}
              >
                Max
              </InputGroupButton>
            ) : null}
          </InputGroup>

          {isInsufficientBalance ? (
            <FieldError className="text-[11px]">
              Amount exceeds available balance ({currencyCode}{' '}
              {formatMoney(financeAmount(sourceBalanceUnits), currencyCode)}).
            </FieldError>
          ) : isAmountInvalid ? (
            <FieldError className="text-[11px]">
              Please enter a valid amount greater than zero.
            </FieldError>
          ) : parsedAmount !== null && parsedAmount > 0n && destinationAccount && sourceAccount ? (
            <FieldDescription className="text-[11px] text-muted-foreground">
              New balances: {sourceAccount.name} (
              {formatMoney(financeAmount(sourceBalanceUnits - parsedAmount), currencyCode)}) →{' '}
              {destinationAccount.name} (
              {formatMoney(
                financeAmount(financeUnits(destinationAccount.ledger_balance) + parsedAmount),
                currencyCode,
              )}
              )
            </FieldDescription>
          ) : null}
        </Field>

        {/* Reference */}
        <Field>
          <FieldLabel htmlFor="transfer-reference" className="text-xs font-medium">
            Reference <span className="font-normal text-muted-foreground">(optional)</span>
          </FieldLabel>
          <Input
            id="transfer-reference"
            name="reference"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="e.g. Cash deposit to bank, wallet refill"
            disabled={isFormBusy}
            maxLength={200}
          />
        </Field>
      </div>
    </ActionDialog>
  );
}
