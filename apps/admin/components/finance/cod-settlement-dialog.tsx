'use client';

import { type FormEvent, useMemo, useState } from 'react';

import type { FinancialAccountDto, OutstandingCodSettlementPaymentDto } from '@maevelle/contracts';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { AccountPicker } from './account-picker';
import { Textarea } from '@/components/ui/textarea';
import { formatFinanceDate, formatMoney } from '@/lib/finance/types';
import { financeAmount, financeUnits } from '@/lib/finance/money';

type Command = (path: string, body: Record<string, unknown>) => Promise<void>;

export function CodSettlementDialog({
  open,
  page,
  totalPages,
  onPageChange,
  payments,
  busy,
  onOpenChange,
  onCommand,
}: {
  readonly open: boolean;
  readonly page: number;
  readonly totalPages: number;
  readonly onPageChange: (page: number) => void;
  readonly payments: readonly OutstandingCodSettlementPaymentDto[];
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onCommand: Command;
}) {
  const eligible = useMemo(() => payments.filter((payment) => payment.canSettle), [payments]);
  const [selected, setSelected] = useState<ReadonlyMap<string, OutstandingCodSettlementPaymentDto>>(
    new Map(),
  );
  const [amounts, setAmounts] = useState<Readonly<Record<string, string>>>({});
  const selectedPayments = Array.from(selected.values());
  const anchor = selectedPayments[0];
  const [error, setError] = useState('');
  const [destination, setDestination] = useState<FinancialAccountDto | null>(null);
  const destinationId =
    destination?.currency_code === anchor?.currency && destination?.id !== anchor?.sourceAccountId
      ? destination?.id
      : undefined;
  const gross = (() => {
    try {
      return selectedPayments.reduce((total, payment) => {
        const amount = financeUnits(amounts[payment.paymentId] ?? payment.outstandingAmount);
        if (amount <= 0n || amount > financeUnits(payment.outstandingAmount))
          throw new Error('Invalid allocation');
        return total + amount;
      }, 0n);
    } catch {
      return null;
    }
  })();

  function selectPayments(rows: readonly OutstandingCodSettlementPaymentDto[]) {
    if (selected.size + rows.length > 5000) {
      setError(
        'A remittance supports up to 5,000 allocations. Reduce the selection before submitting.',
      );
      return;
    }
    setError('');
    setSelected(
      (current) => new Map([...current, ...rows.map((row) => [row.paymentId, row] as const)]),
    );
  }

  function toggle(payment: OutstandingCodSettlementPaymentDto, checked: boolean) {
    if (checked) {
      selectPayments([payment]);
      return;
    }
    if (selected.size === 1) setDestination(null);
    setSelected((current) => {
      const next = new Map(current);
      next.delete(payment.paymentId);
      return next;
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!destinationId || !selected.size) {
      setError('Select the remittance payments and receiving account.');
      return;
    }
    const data = new FormData(event.currentTarget);
    const localDate = String(data.get('settledAt') ?? '').trim();
    setError('');
    try {
      await onCommand('/admin/finance/cod-settlements', {
        destinationAccountId: destinationId,
        remittanceReference: data.get('remittanceReference'),
        deductionAmount: data.get('deductionAmount') || '0',
        deductionNote: data.get('deductionNote') || undefined,
        settledAt: localDate ? new Date(localDate).toISOString() : undefined,
        allocations: selectedPayments.map((payment) => ({
          paymentId: payment.paymentId,
          amount: amounts[payment.paymentId] ?? payment.outstandingAmount,
        })),
      });
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Settlement could not be recorded.');
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-5 overflow-y-auto p-6 sm:max-w-2xl"
      >
        <form className="grid gap-5" onSubmit={submit}>
          <SheetHeader className="border-b border-border/60 p-0 pb-4">
            <SheetTitle>Record courier COD settlement</SheetTitle>
            <SheetDescription>
              Match a courier remittance to collected COD Payments. The holding-account reduction,
              bank receipt, deduction, allocations, audit event, and remittance reference are saved
              together.
            </SheetDescription>
          </SheetHeader>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy || page <= 1}
              onClick={() => onPageChange(page - 1)}
            >
              Previous page
            </Button>
            <span className="font-mono text-sm tabular-nums">
              Page {page} of {Math.max(1, totalPages)}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy || page >= totalPages}
              onClick={() => onPageChange(page + 1)}
            >
              Next page
            </Button>
          </div>
          <fieldset className="grid gap-2" disabled={busy}>
            <legend className="mb-2 text-sm font-medium">
              Choose payments for this remittance
            </legend>
            {eligible.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const group = anchor ?? eligible[0]!;
                  selectPayments(
                    eligible.filter(
                      (p) =>
                        p.currency === group.currency &&
                        p.sourceAccountId === group.sourceAccountId &&
                        p.carrierName.toLowerCase() === group.carrierName.toLowerCase() &&
                        !selected.has(p.paymentId),
                    ),
                  );
                }}
              >
                Select compatible payments on this page
              </Button>
            )}
            {eligible.length ? (
              eligible.map((payment) => {
                const compatible =
                  !anchor ||
                  selected.has(payment.paymentId) ||
                  (payment.sourceAccountId === anchor.sourceAccountId &&
                    payment.currency === anchor.currency &&
                    payment.carrierName.toLocaleLowerCase() ===
                      anchor.carrierName.toLocaleLowerCase());
                const checked = selected.has(payment.paymentId);
                return (
                  <div
                    key={payment.paymentId}
                    className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[auto_1fr_9rem] sm:items-center"
                  >
                    <Checkbox
                      aria-label={`Include ${payment.paymentNumber}`}
                      checked={checked}
                      disabled={!compatible}
                      onCheckedChange={(value) => toggle(payment, value === true)}
                    />
                    <span className="min-w-0">
                      <strong className="block truncate">
                        {payment.paymentNumber} · {payment.orderNumber}
                      </strong>
                      <span className="block text-xs text-muted-foreground">
                        {payment.carrierName} · {payment.sourceAccountName} · collected{' '}
                        {formatFinanceDate(payment.collectedAt)}
                      </span>
                    </span>
                    <Input
                      aria-label={`Allocation for ${payment.paymentNumber}`}
                      inputMode="decimal"
                      disabled={!checked}
                      required={checked}
                      value={amounts[payment.paymentId] ?? payment.outstandingAmount}
                      onChange={(event) =>
                        setAmounts((current) => ({
                          ...current,
                          [payment.paymentId]: event.target.value,
                        }))
                      }
                    />
                  </div>
                );
              })
            ) : (
              <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                No posted COD Payments are ready for settlement. Post a collected COD Payment to a
                courier holding account first.
              </p>
            )}
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5 text-sm font-medium">
              <label htmlFor="cod-receiving-account">Receiving account</label>
              {anchor ? (
                <AccountPicker
                  key={`${anchor.currency}-${anchor.sourceAccountId}`}
                  id="cod-receiving-account"
                  label="Receiving account"
                  currency={anchor.currency}
                  excludeId={anchor.sourceAccountId ?? undefined}
                  selected={destinationId ? destination : null}
                  onSelect={setDestination}
                  disabled={busy}
                />
              ) : (
                <p className="text-muted-foreground">Choose a payment to see eligible accounts.</p>
              )}
            </div>
            <label className="grid gap-1.5 text-sm font-medium">
              Remittance reference
              <Input name="remittanceReference" maxLength={200} required />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              Settlement time
              <Input name="settledAt" type="datetime-local" />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              Courier deduction
              <Input name="deductionAmount" inputMode="decimal" defaultValue="0" required />
            </label>
          </div>
          <label className="grid gap-1.5 text-sm font-medium">
            Deduction explanation
            <Textarea
              name="deductionNote"
              maxLength={1000}
              placeholder="Required when a courier charge or other amount was withheld."
            />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 px-4 py-3 text-sm">
            <span>{selected.size} Payments selected</span>
            <strong>
              Gross allocation{' '}
              {gross === null
                ? 'Check allocation amounts'
                : formatMoney(financeAmount(gross), anchor?.currency ?? 'BDT')}
            </strong>
          </div>
          {selected.size > 0 && (
            <details>
              <summary className="cursor-pointer text-sm">
                Review selected payments across all pages
              </summary>
              <ul className="max-h-64 overflow-auto divide-y">
                {selectedPayments.map((p) => (
                  <li
                    key={p.paymentId}
                    className="flex items-center justify-between gap-2 py-1 text-sm"
                  >
                    <span>
                      {p.paymentNumber} |{' '}
                      {formatMoney(amounts[p.paymentId] ?? p.outstandingAmount, p.currency)}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => toggle(p, false)}
                    >
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <SheetFooter className="border-t border-border/60 p-0 pt-4 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                busy || selected.size === 0 || !destinationId || gross === null || gross <= 0n
              }
            >
              Record settlement
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
