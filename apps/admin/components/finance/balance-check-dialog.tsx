'use client';

import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import type { FinancialAccountDto } from '@maevelle/contracts';
import { CheckCircle2 } from 'lucide-react';

import { ActionDialog } from '@/components/ui/action-dialog';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group';
import { Input } from '@/components/ui/input';
import { AccountPicker } from './account-picker';
import { formatMoney } from '@/lib/finance/types';
import { financeAmount, financeUnits } from '@/lib/finance/money';

export interface BalanceCheckDialogProps {
  readonly open: boolean;
  readonly defaultAccount?: FinancialAccountDto | undefined;
  readonly busy?: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSuccess?: () => void;
  readonly onCommand: (path: string, body: Record<string, unknown>) => Promise<void>;
}

export function BalanceCheckDialog({
  open,
  defaultAccount,
  busy = false,
  onOpenChange,
  onSuccess,
  onCommand,
}: BalanceCheckDialogProps) {
  const [selectedAccount, setSelectedAccount] = useState<FinancialAccountDto | null>(null);
  const accountId = selectedAccount?.id;
  const [statementDate, setStatementDate] = useState('');
  const [observedBalance, setObservedBalance] = useState('');
  const [inDialogError, setInDialogError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Initialize or reset when dialog opens
  useEffect(() => {
    if (open) {
      setInDialogError(null);
      setIsSubmitting(false);
      setObservedBalance('');
      setStatementDate('');

      setSelectedAccount(defaultAccount?.status === 'ACTIVE' ? defaultAccount : null);
    }
  }, [open, defaultAccount]);

  const currencyCode = selectedAccount?.currency_code ?? 'BDT';
  const ledgerBalanceNum = useMemo(
    () => (selectedAccount ? financeUnits(selectedAccount.ledger_balance) : 0n),
    [selectedAccount],
  );

  const cleanObserved = useMemo(() => observedBalance.replace(/,/g, '').trim(), [observedBalance]);
  const parsedObserved = useMemo(() => {
    try {
      return cleanObserved ? financeUnits(cleanObserved) : null;
    } catch {
      return null;
    }
  }, [cleanObserved]);

  const isObservedInvalid = useMemo(() => {
    if (!cleanObserved) return false;
    return parsedObserved === null || !/^-?(?:0|[1-9]\d{0,15})(\.\d{1,4})?$/.test(cleanObserved);
  }, [cleanObserved, parsedObserved]);

  const variance = useMemo(() => {
    if (parsedObserved === null) return null;
    return parsedObserved - ledgerBalanceNum;
  }, [parsedObserved, ledgerBalanceNum]);

  const handleMatchLedger = useCallback(() => {
    if (selectedAccount) {
      setObservedBalance(selectedAccount.ledger_balance);
    }
  }, [selectedAccount]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setInDialogError(null);

    if (!accountId) {
      setInDialogError('Please choose an account to compare.');
      return;
    }

    if (!cleanObserved) {
      setInDialogError('Observed balance is required.');
      return;
    }

    if (isObservedInvalid || parsedObserved === null) {
      setInDialogError('Observed balance must be a valid number (e.g. 15000 or 15000.50).');
      return;
    }

    setIsSubmitting(true);
    try {
      await onCommand('/admin/finance/reconciliations', {
        accountId,
        ...(statementDate ? { statementDate } : {}),
        observedBalance: cleanObserved,
      });

      onOpenChange(false);
      onSuccess?.();
    } catch (error) {
      setInDialogError(
        error instanceof Error ? error.message : 'Balance check could not be submitted.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const isFormBusy = busy || isSubmitting;
  const canSubmit =
    !isFormBusy &&
    Boolean(accountId) &&
    Boolean(cleanObserved) &&
    !isObservedInvalid &&
    parsedObserved !== null;

  return (
    <ActionDialog
      open={open}
      onOpenChange={onOpenChange}
      presentation="sheet"
      size="lg"
      title="Compare account balance"
      description="Compare actual statement balance against Maevelle's ledger. Does not alter ledger entries."
      onSubmit={handleSubmit}
      error={inDialogError}
      busy={isFormBusy}
      submitLabel="Compare balance"
      busyLabel="Comparing…"
      submitDisabled={!canSubmit}
      footerNote="Reconciliations create comparison records and never alter the immutable ledger."
    >
      <div className="grid gap-3.5">
        {/* Account Selector */}
        <Field>
          <div className="flex items-center justify-between">
            <FieldLabel htmlFor="balance-check-account" className="text-xs font-medium">
              Account
            </FieldLabel>
            {selectedAccount ? (
              <span className="text-[11px] text-muted-foreground">
                Current ledger:{' '}
                <strong className="text-foreground">
                  {formatMoney(selectedAccount.ledger_balance, currencyCode)}
                </strong>
              </span>
            ) : null}
          </div>
          {open && (
            <AccountPicker
              id="balance-check-account"
              label="Account"
              selected={selectedAccount}
              onSelect={setSelectedAccount}
              disabled={isFormBusy}
            />
          )}
        </Field>

        <Field>
          <FieldLabel htmlFor="statement-date">Statement closing date (optional)</FieldLabel>
          <Input
            id="statement-date"
            type="date"
            value={statementDate}
            disabled={isFormBusy}
            onChange={(event) => setStatementDate(event.target.value)}
          />
          <FieldDescription>
            Choose a completed business day for a closing balance, or leave blank for the current
            ledger.
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="balance-check-observed" className="text-xs font-medium">
            Statement / counted balance
          </FieldLabel>
          <InputGroup>
            <InputGroupAddon align="inline-start">
              <span className="text-xs font-medium text-muted-foreground">{currencyCode}</span>
            </InputGroupAddon>
            <InputGroupInput
              id="balance-check-observed"
              name="observedBalance"
              value={observedBalance}
              onChange={(e) => setObservedBalance(e.target.value)}
              placeholder="0.00"
              inputMode="decimal"
              disabled={isFormBusy}
              required
            />
            {selectedAccount && !statementDate ? (
              <InputGroupButton
                size="xs"
                onClick={handleMatchLedger}
                disabled={isFormBusy}
                title="Fill exact ledger balance"
              >
                Match ledger
              </InputGroupButton>
            ) : null}
          </InputGroup>

          {isObservedInvalid ? (
            <FieldError className="text-[11px]">
              Please enter a valid numeric amount (e.g. 50000 or 50000.50).
            </FieldError>
          ) : statementDate ? (
            <FieldDescription>
              The saved comparison uses the ledger at the close of the selected day.
            </FieldDescription>
          ) : variance !== null && selectedAccount ? (
            variance === 0n ? (
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-success">
                <CheckCircle2 className="size-3.5" />
                <span>Exactly matches ledger balance (Difference: 0.00)</span>
              </div>
            ) : (
              <FieldDescription className="text-[11px] text-muted-foreground">
                Variance:{' '}
                <strong className={variance < 0n ? 'text-warning' : 'text-info'}>
                  {variance > 0n ? '+' : ''}
                  {formatMoney(financeAmount(variance), currencyCode)}
                </strong>{' '}
                ({variance < 0n ? 'shortage' : 'surplus'}). An open reconciliation will be recorded.
              </FieldDescription>
            )
          ) : (
            <FieldDescription className="text-[11px] text-muted-foreground">
              Enter the balance from your bank statement, mobile wallet, or physical cash count.
            </FieldDescription>
          )}
        </Field>
      </div>
    </ActionDialog>
  );
}
