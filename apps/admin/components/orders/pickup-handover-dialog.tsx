'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, CircleAlert, Handshake, Loader2 } from 'lucide-react';

import { presentMoney, type OrderDetailDto } from '@maevelle/contracts';
import { useAdminCapability } from '@/components/admin-capabilities';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { fetchApiData } from '@/lib/api';

interface FinanceAccountOption {
  readonly id: string;
  readonly name: string;
  readonly account_type: string;
  readonly status: string;
  readonly currency_code: string;
}

interface PickupHandoverDialogProps {
  readonly order: OrderDetailDto;
  readonly onCompleted: () => void;
  readonly trigger?: React.ReactElement;
}

export function PickupHandoverDialog({
  order,
  onCompleted,
  trigger,
}: PickupHandoverDialogProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [readyBusy, setReadyBusy] = useState(false);
  const [error, setError] = useState('');
  const [collectedByName, setCollectedByName] = useState(
    order.pickup?.recipientName ?? order.customer.displayName ?? '',
  );
  const [collectedByPhone, setCollectedByPhone] = useState(
    order.pickup?.recipientPhone ?? order.customer.phone ?? '',
  );
  const [note, setNote] = useState('');
  const canVerifyPayment = useAdminCapability('payments.verify');
  const canPostCash = useAdminCapability('finance.cash.record_manual');
  const canViewFinance = useAdminCapability('finance.view');
  const isPayAtPickup = order.paymentMethod === 'COD' && Number(order.payment.outstanding) > 0;
  const isPrepaidUnpaid = order.paymentMethod !== 'COD' && order.payment.status !== 'PAID';
  const [collectNow, setCollectNow] = useState(isPayAtPickup && canVerifyPayment);
  const [collectedAmount, setCollectedAmount] = useState(order.payment.outstanding);
  const [paymentReference, setPaymentReference] = useState('');
  const [financialAccountId, setFinancialAccountId] = useState('');
  const [accounts, setAccounts] = useState<readonly FinanceAccountOption[]>([]);

  useEffect(() => {
    if (!open || !isPayAtPickup || !canPostCash || !canViewFinance) return;
    let active = true;
    void fetchApiData<readonly FinanceAccountOption[]>('/admin/finance/accounts')
      .then((rows) => {
        if (!active) return;
        const cashAccounts = (rows ?? []).filter(
          (row) => row.status === 'ACTIVE' && row.currency_code === order.currency,
        );
        setAccounts(cashAccounts);
      })
      .catch(() => {
        if (active) setAccounts([]);
      });
    return () => {
      active = false;
    };
  }, [open, isPayAtPickup, canPostCash, canViewFinance, order.currency]);

  async function markReady() {
    if (readyBusy || busy) return;
    setReadyBusy(true);
    setError('');
    try {
      await fetchApiData(`/admin/orders/${order.id}/pickup-ready`, {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
      });
      setOpen(false);
      onCompleted();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not mark parcel ready for pickup.');
    } finally {
      setReadyBusy(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || readyBusy) return;
    setBusy(true);
    setError('');
    try {
      await fetchApiData(`/admin/orders/${order.id}/pickup-handover`, {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({
          expectedOrderVersion: order.version,
          ...(collectedByName.trim() ? { collectedByName: collectedByName.trim() } : {}),
          ...(collectedByPhone.trim() ? { collectedByPhone: collectedByPhone.trim() } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
          ...(isPayAtPickup && collectNow
            ? {
                collectPaymentNow: true,
                collectedAmount: collectedAmount.trim() || order.payment.outstanding,
                ...(paymentReference.trim() ? { paymentReference: paymentReference.trim() } : {}),
                ...(financialAccountId ? { financialAccountId } : {}),
              }
            : {}),
        }),
      });
      setOpen(false);
      onCompleted();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Pickup handover could not be completed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={
          trigger ?? (
            <Button size="sm">
              <Handshake className="mr-1.5 size-4" aria-hidden="true" />
              Hand Over Pickup
            </Button>
          )
        }
      />
      <SheetContent className="w-full sm:max-w-lg overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Customer Pickup Handover</SheetTitle>
          <SheetDescription>
            Order {order.displayReference ?? order.orderNumber} ·{' '}
            {order.pickup?.locationName ?? 'Pickup Location'}
          </SheetDescription>
        </SheetHeader>

        <form onSubmit={handleSubmit} className="space-y-4 px-4 py-4">
          {order.pickup?.effectiveAddress && (
            <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs">
              <p className="font-semibold text-foreground">Pickup Location</p>
              <p className="mt-0.5 text-muted-foreground">{order.pickup.effectiveAddress}</p>
              {order.pickup.instructions && (
                <p className="mt-1 text-foreground">Note: {order.pickup.instructions}</p>
              )}
            </div>
          )}

          {isPrepaidUnpaid && (
            <div className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-foreground">
              <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
              <span>
                This prepaid order ({order.paymentMethod.replaceAll('_', ' ')}) is not fully paid
                yet. Verify payment before physical handover.
              </span>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pickup-collected-by-name">Collected By (Name)</Label>
              <Input
                id="pickup-collected-by-name"
                value={collectedByName}
                onChange={(e) => setCollectedByName(e.target.value)}
                placeholder="Customer or representative"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pickup-collected-by-phone">Collected By (Phone)</Label>
              <Input
                id="pickup-collected-by-phone"
                value={collectedByPhone}
                onChange={(e) => setCollectedByPhone(e.target.value)}
                inputMode="tel"
                placeholder="01XXXXXXXXX"
              />
            </div>
          </div>

          {isPayAtPickup && (
            <div className="space-y-3 rounded-lg border border-border bg-card p-3.5">
              <div className="flex items-center justify-between gap-2">
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-foreground">
                  <input
                    type="checkbox"
                    checked={collectNow}
                    disabled={!canVerifyPayment}
                    onChange={(e) => setCollectNow(e.target.checked)}
                    className="size-4 accent-primary"
                  />
                  Collect Pay at Pickup now
                </label>
                <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                  {presentMoney(order.payment.outstanding, { currency: order.currency }).text}
                </span>
              </div>

              {collectNow && (
                <div className="grid gap-3 pt-1 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="pickup-cash-amount">Collected Amount</Label>
                    <Input
                      id="pickup-cash-amount"
                      value={collectedAmount}
                      onChange={(e) => setCollectedAmount(e.target.value)}
                      inputMode="decimal"
                      className="font-mono tabular-nums"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="pickup-cash-ref">Receipt Reference (Optional)</Label>
                    <Input
                      id="pickup-cash-ref"
                      value={paymentReference}
                      onChange={(e) => setPaymentReference(e.target.value)}
                      placeholder="Auto-generated if blank"
                    />
                  </div>
                  {canPostCash && accounts.length > 0 && (
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="pickup-finance-account">
                        Deposit To Account (Optional)
                      </Label>
                      <NativeSelect
                        id="pickup-finance-account"
                        value={financialAccountId}
                        onChange={(e) => setFinancialAccountId(e.target.value)}
                      >
                        <option value="">Post to Finance later</option>
                        {accounts.map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.name} ({acc.account_type.replaceAll('_', ' ')})
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="pickup-handover-note">Handover Note (Optional)</Label>
            <Textarea
              id="pickup-handover-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="e.g. Checked item at counter and received cash."
            />
          </div>

          <p className="text-xs text-muted-foreground">
            Handing over works immediately even if the parcel wasn&apos;t pre-packed: stock will be
            prepared, deducted, COGS recorded, and the order queued for completion in one step.
          </p>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <SheetFooter className="flex flex-col gap-2 pt-2 sm:flex-row sm:justify-between">
            {order.deliveryStatus !== 'READY_FOR_PICKUP' && (
              <Button
                type="button"
                variant="outline"
                onClick={markReady}
                disabled={readyBusy || busy}
              >
                {readyBusy && <Loader2 className="mr-1.5 size-4 animate-spin" />}
                Mark Ready Only
              </Button>
            )}
            <Button
              type="submit"
              disabled={busy || readyBusy || isPrepaidUnpaid}
              className="sm:ml-auto"
            >
              {busy ? (
                <Loader2 className="mr-1.5 size-4 animate-spin" />
              ) : (
                <CheckCircle2 className="mr-1.5 size-4" />
              )}
              Complete Handover
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
