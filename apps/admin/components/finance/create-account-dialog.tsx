'use client';

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FinancialAccountDto } from '@maevelle/contracts';
import { AlertCircle, Loader2, Sparkles } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { MoneyField } from '@/components/ui/money-field';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';

export type AccountType = 'MOBILE_WALLET' | 'BANK' | 'CASH' | 'OTHER';

function getNextAvailableCode(
  prefix: string,
  existingAccounts: readonly FinancialAccountDto[],
): string {
  const normalizedPrefix = prefix.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'ACC';
  const existingNumbers = new Set(
    existingAccounts.map((a) => a.account_number.toUpperCase().trim()),
  );

  for (let i = 1; i <= 99; i++) {
    const candidate = `${normalizedPrefix}-${String(i).padStart(2, '0')}`;
    if (!existingNumbers.has(candidate)) {
      return candidate;
    }
  }
  return `${normalizedPrefix}-${Date.now().toString().slice(-4)}`;
}

function deriveCodeFromName(
  name: string,
  type: AccountType,
  existingAccounts: readonly FinancialAccountDto[],
): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  let prefix = '';
  const firstWord = words[0];
  if (words.length === 1 && firstWord) {
    prefix = firstWord.slice(0, 6).toUpperCase();
  } else if (words.length > 1) {
    prefix = words
      .map((w) => w[0] ?? '')
      .join('')
      .slice(0, 5)
      .toUpperCase();
  } else {
    prefix =
      type === 'BANK'
        ? 'BANK'
        : type === 'MOBILE_WALLET'
          ? 'BKASH'
          : type === 'CASH'
            ? 'CASH'
            : 'COURIER';
  }
  return getNextAvailableCode(prefix, existingAccounts);
}

export interface CreateFinancialAccountDialogProps {
  readonly open: boolean;
  readonly existingAccounts?: readonly FinancialAccountDto[];
  readonly busy?: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSuccess?: () => void;
  readonly onCommand: (path: string, body: Record<string, unknown>) => Promise<void>;
}

export function CreateFinancialAccountDialog({
  open,
  existingAccounts = [],
  busy = false,
  onOpenChange,
  onSuccess,
  onCommand,
}: CreateFinancialAccountDialogProps) {
  const [accountType, setAccountType] = useState<AccountType>('MOBILE_WALLET');
  const [name, setName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [currencyCode, setCurrencyCode] = useState('BDT');
  const [referenceLabel, setReferenceLabel] = useState('');
  const [openingBalance, setOpeningBalance] = useState('');
  const [userCustomizedCode, setUserCustomizedCode] = useState(false);
  const [inDialogError, setInDialogError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) {
      setInDialogError(null);
      setIsSubmitting(false);
      setAccountType('MOBILE_WALLET');
      setName('');
      setAccountNumber(getNextAvailableCode('BKASH', existingAccounts));
      setCurrencyCode('BDT');
      setReferenceLabel('');
      setOpeningBalance('');
      setUserCustomizedCode(false);
    }
    wasOpen.current = open;
  }, [open, existingAccounts]);

  const handleTypeChange = useCallback(
    (newType: AccountType) => {
      setAccountType(newType);
      if (!userCustomizedCode) {
        const prefix =
          newType === 'BANK'
            ? 'BANK'
            : newType === 'MOBILE_WALLET'
              ? 'BKASH'
              : newType === 'CASH'
                ? 'CASH'
                : 'STEADFAST';
        setAccountNumber(getNextAvailableCode(prefix, existingAccounts));
      }
    },
    [existingAccounts, userCustomizedCode],
  );

  const handleNameChange = useCallback(
    (newName: string) => {
      setName(newName);
      if (!userCustomizedCode && newName.trim().length >= 2) {
        setAccountNumber(deriveCodeFromName(newName, accountType, existingAccounts));
      }
    },
    [accountType, existingAccounts, userCustomizedCode],
  );

  const handleAutoSuggestCode = useCallback(() => {
    const code = deriveCodeFromName(name || accountType, accountType, existingAccounts);
    setAccountNumber(code);
    setUserCustomizedCode(true);
  }, [accountType, existingAccounts, name]);

  const normalizedCode = accountNumber.trim().toUpperCase();
  const conflictingAccount = useMemo(() => {
    if (!normalizedCode) return null;
    return (
      existingAccounts.find((a) => a.account_number.toUpperCase().trim() === normalizedCode) ?? null
    );
  }, [existingAccounts, normalizedCode]);

  const cleanOpeningBalance = useMemo(() => {
    return openingBalance.replace(/,/g, '').trim();
  }, [openingBalance]);

  const parsedOpeningBalance = useMemo(() => {
    if (!cleanOpeningBalance) return 0;
    const num = Number(cleanOpeningBalance);
    return Number.isFinite(num) ? num : NaN;
  }, [cleanOpeningBalance]);

  const isOpeningBalanceInvalid = useMemo(() => {
    if (!cleanOpeningBalance) return false;
    return Number.isNaN(parsedOpeningBalance) || !/^-?\d+(\.\d{1,4})?$/.test(cleanOpeningBalance);
  }, [cleanOpeningBalance, parsedOpeningBalance]);

  const currentReferencePlaceholder = useMemo(() => {
    switch (accountType) {
      case 'BANK':
        return 'e.g. A/C 150-120-xxxxxx, Gulshan Branch';
      case 'MOBILE_WALLET':
        return 'e.g. 01711-xxxxxx (Merchant Wallet)';
      case 'CASH':
        return 'e.g. Flagship Store Counter #1';
      case 'OTHER':
        return 'e.g. Steadfast Merchant CID #48920';
    }
  }, [accountType]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setInDialogError(null);

    if (!name.trim()) {
      setInDialogError('Account name is required.');
      return;
    }

    if (!normalizedCode) {
      setInDialogError('Account code is required.');
      return;
    }

    if (conflictingAccount) {
      setInDialogError(
        `Account code "${normalizedCode}" is already in use by "${conflictingAccount.name}".`,
      );
      return;
    }

    if (isOpeningBalanceInvalid) {
      setInDialogError('Opening balance must be a valid decimal amount (e.g. 15000 or 15000.50).');
      return;
    }

    setIsSubmitting(true);
    try {
      await onCommand('/admin/finance/accounts', {
        accountNumber: normalizedCode,
        name: name.trim(),
        accountType,
        currencyCode: currencyCode.trim().toUpperCase(),
        referenceLabel: referenceLabel.trim() || undefined,
        openingBalance: cleanOpeningBalance || undefined,
      });

      setName('');
      setAccountNumber('');
      setReferenceLabel('');
      setOpeningBalance('');
      setUserCustomizedCode(false);
      onOpenChange(false);
      onSuccess?.();
    } catch (error) {
      setInDialogError(
        error instanceof Error ? error.message : 'Financial account could not be created.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const isFormBusy = busy || isSubmitting;

  const isDirty = Boolean(
    name.trim() !== '' ||
    openingBalance.trim() !== '' ||
    referenceLabel.trim() !== '' ||
    userCustomizedCode,
  );

  const { handleOpenChange, discardConfirmDialog } = useFormDialogLifecycle({
    isDirty,
    isSubmitting: isFormBusy,
    onClose: () => onOpenChange(false),
    confirmTitle: 'Discard new financial account?',
    confirmDescription:
      'You have entered account details. Closing without saving will discard your changes.',
  });

  return (
    <>
      <Sheet open={open} onOpenChange={handleOpenChange}>
        <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-lg">
          <SheetHeader className="shrink-0 border-b border-border/60 px-6 py-4 text-left">
            <SheetTitle>Create financial account</SheetTitle>
            <SheetDescription>
              Add a bank account, mobile wallet, cash drawer, or courier clearing account.
            </SheetDescription>
          </SheetHeader>

          <form className="flex min-h-0 flex-1 flex-col" onSubmit={handleSubmit}>
            <SheetBody className="space-y-4 px-6 py-4">
              {inDialogError ? (
                <Alert variant="destructive">
                  <AlertCircle className="size-4" />
                  <AlertDescription>{inDialogError}</AlertDescription>
                </Alert>
              ) : null}

              <div className="grid gap-3.5 sm:grid-cols-2">
                <Field className="sm:col-span-2">
                  <FieldLabel htmlFor="create-account-name" className="text-xs font-medium">
                    Account name
                  </FieldLabel>
                  <Input
                    id="create-account-name"
                    name="name"
                    value={name}
                    onChange={(e) => handleNameChange(e.target.value)}
                    placeholder="e.g. Main bKash Wallet"
                    disabled={isFormBusy}
                    required
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor="create-account-accountType" className="text-xs font-medium">
                    Account type
                  </FieldLabel>
                  <NativeSelect
                    id="create-account-accountType"
                    name="accountType"
                    value={accountType}
                    onChange={(e) => handleTypeChange(e.target.value as AccountType)}
                    disabled={isFormBusy}
                    className="w-full"
                  >
                    <option value="MOBILE_WALLET">Mobile wallet (bKash, Nagad…)</option>
                    <option value="BANK">Bank account</option>
                    <option value="CASH">Cash drawer / register</option>
                    <option value="OTHER">Courier holding / other</option>
                  </NativeSelect>
                </Field>

                <Field>
                  <div className="flex items-center justify-between">
                    <FieldLabel
                      htmlFor="create-account-accountNumber"
                      className="text-xs font-medium"
                    >
                      Account code
                    </FieldLabel>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={handleAutoSuggestCode}
                      disabled={isFormBusy}
                      className="h-4 px-1 text-[11px] text-muted-foreground hover:text-foreground"
                    >
                      <Sparkles className="mr-1 size-3" /> Suggest
                    </Button>
                  </div>
                  <Input
                    id="create-account-accountNumber"
                    name="accountNumber"
                    value={accountNumber}
                    onChange={(e) => {
                      setAccountNumber(e.target.value.toUpperCase());
                      setUserCustomizedCode(true);
                    }}
                    placeholder="BKASH-01"
                    disabled={isFormBusy}
                    required
                  />
                  {conflictingAccount ? (
                    <FieldError className="text-[11px]">
                      Already used by &quot;{conflictingAccount.name}&quot;
                    </FieldError>
                  ) : null}
                </Field>

                <Field>
                  <FieldLabel htmlFor="create-account-currencyCode" className="text-xs font-medium">
                    Currency
                  </FieldLabel>
                  <NativeSelect
                    id="create-account-currencyCode"
                    name="currencyCode"
                    value={currencyCode}
                    onChange={(e) => setCurrencyCode(e.target.value)}
                    disabled={isFormBusy}
                    className="w-full"
                  >
                    <option value="BDT">BDT — Bangladeshi Taka (৳)</option>
                    <option value="USD">USD — US Dollar ($)</option>
                    <option value="EUR">EUR — Euro (€)</option>
                    <option value="GBP">GBP — British Pound (£)</option>
                  </NativeSelect>
                </Field>

                <Field>
                  <FieldLabel htmlFor="create-account-reference" className="text-xs font-medium">
                    Reference <span className="font-normal text-muted-foreground">(optional)</span>
                  </FieldLabel>
                  <Input
                    id="create-account-reference"
                    name="referenceLabel"
                    value={referenceLabel}
                    onChange={(e) => setReferenceLabel(e.target.value)}
                    placeholder={currentReferencePlaceholder}
                    disabled={isFormBusy}
                    maxLength={200}
                  />
                </Field>

                <MoneyField
                  label="Opening balance"
                  description="Immutable opening ledger entry. Leave empty for zero starting balance."
                  error={
                    isOpeningBalanceInvalid
                      ? 'Please enter a valid numeric amount (e.g. 15000 or 15000.50).'
                      : null
                  }
                  value={openingBalance}
                  onChange={setOpeningBalance}
                  placeholder="0.00"
                  currencySymbol={currencyCode === 'BDT' ? '৳' : currencyCode}
                  disabled={isFormBusy}
                  containerClassName="sm:col-span-2"
                />
              </div>
            </SheetBody>

            <SheetFooter className="shrink-0 flex-row items-center justify-end gap-2 border-t border-border/60 bg-card/50 px-6 py-3 pb-[max(1rem,env(safe-area-inset-bottom,0px))] sm:pb-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                disabled={isFormBusy}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isFormBusy || Boolean(conflictingAccount) || isOpeningBalanceInvalid}
              >
                {isFormBusy ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
                <span>{isFormBusy ? 'Creating…' : 'Create account'}</span>
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>
      {discardConfirmDialog}
    </>
  );
}
