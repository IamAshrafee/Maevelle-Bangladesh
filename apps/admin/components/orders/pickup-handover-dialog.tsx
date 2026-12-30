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
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';
import { ApiRequestError, fetchApiData } from '@/lib/api';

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
  readonly onStaleConflict?: (() => void) | undefined;
  readonly trigger?: React.ReactElement;
  readonly open?: boolean | undefined;
  readonly onOpenChange?: ((open: boolean) => void) | undefined;
}

export function PickupHandoverDialog({
  order,
  onCompleted,
  onStaleConflict,
  trigger,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: PickupHandoverDialogProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (isControlled) controlledOnOpenChange?.(next);
    else setUncontrolledOpen(next);
  };

  const canVerifyPayment = useAdminCapability('payments.verify');
  const canPostCash = useAdminCapability('finance.cash.record_manual');
  const canViewFinance = useAdminCapability('finance.view');
  const isPayAtPickup = order.paymentMethod === 'COD' && Number(order.payment.outstanding) > 0;
  const isPrepaidUnpaid = order.paymentMethod !== 'COD' && order.payment.status !== 'PAID';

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
  const [collectNow, setCollectNow] = useState(isPayAtPickup && canVerifyPayment);
  const [collectedAmount, setCollectedAmount] = useState(order.payment.outstanding);
  const [paymentReference, setPaymentReference] = useState('');
  const [financialAccountId, setFinancialAccountId] = useState('');
  const [accounts, setAccounts] = useState<readonly FinanceAccountOption[]>([]);

  useEffect(() => {
    if (!open) return;
    setError('');
    setNote('');
    setPaymentReference('');
    setFinancialAccountId('');
    setCollectedByName(order.pickup?.recipientName ?? order.customer.displayName ?? '');
    setCollectedByPhone(order.pickup?.recipientPhone ?? order.customer.phone ?? '');
    setCollectNow(isPayAtPickup && canVerifyPayment);
    setCollectedAmount(order.payment.outstanding);
  }, [
    open,
    order.id,
    order.pickup?.recipientName,
    order.pickup?.recipientPhone,
    order.customer.displayName,
    order.customer.phone,
    order.payment.outstanding,
    isPayAtPickup,
    canVerifyPayment,
  ]);

  useEffect(() => {
    if (!open || !canPostCash || !canViewFinance || !isPayAtPickup) return;
    let active = true;
    fetchApiData<readonly FinanceAccountOption[]>('/admin/finance/accounts')
      .then((rows) => {
        if (!active) return;
        setAccounts(
          rows.filter(
            (acc) => acc.status === 'ACTIVE' && acc.currency_code === order.currency,
          ),
        );
      })
      .catch(() => {
        if (active) setAccounts([]);
      });
    return () => {
      active = false;
    };
  }, [open, canPostCash, canViewFinance, isPayAtPickup, order.currency]);

  const defaultCollectNow = isPayAtPickup && canVerifyPayment;
  const isDirty = Boolean(
    note.trim() ||
      paymentReference.trim() ||
      financialAccountId ||
      collectNow !== defaultCollectNow ||
      (isPayAtPickup && collectedAmount.trim() !== order.payment.outstanding) ||
      collectedByName !== (order.pickup?.recipientName ?? order.customer.displayName ?? '') ||
      collectedByPhone !== (order.pickup?.recipientPhone ?? order.customer.phone ?? ''),
  );

  const lifecycle = useFormDialogLifecycle({
    open,
    onOpenChange: setOpen,
    isDirty,
    isSubmitting: busy || readyBusy,
    title: 'Discard handover details?',
    description: 'You have entered handover notes or receipt details. Close anyway?',
  });

  const displayRef = order.displayReference ?? order.orderNumber;
  const formId = `pickup-handover-form-${order.id}`;

  async function markReady() {
    if (readyBusy || busy) return;
    setReadyBusy(true);
    setError('');
    try {
      await fetchApiData(`/admin/orders/${encodeURIComponent(order.id)}/pickup-ready`, {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
      });
      toast.add({ title: `Order ${displayRef} marked ready for pickup`, type: 'success' });
      setOpen(false);
      onCompleted();
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.code === 'STALE_VERSION') {
        onStaleConflict?.();
      }
      setError(caught instanceof Error ? caught.message : 'Could not mark order ready for pickup.');
    } finally {
      setReadyBusy(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || readyBusy) return;
    if (isPayAtPickup && collectNow) {
      const amt = collectedAmount.trim() || order.payment.outstanding;
      if (!/^(?:0|[1-9]\d*)(?:\.\d{1,4})?$/.test(amt) || Number(amt) <= 0) {
        setError('Enter a valid collected amount greater than 0.');
        return;
      }
    }
    setBusy(true);
    setError('');
    try {
      await fetchApiData(`/admin/orders/${encodeURIComponent(order.id)}/pickup-handover`, {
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
      toast.add({ title: `Pickup handover completed for ${displayRef}`, type: 'success' });
      setOpen(false);
      onCompleted();
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.code === 'STALE_VERSION') {
        onStaleConflict?.();
      }
      setError(caught instanceof Error ? caught.message : 'Pickup handover could not be completed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={lifecycle.handleOpenChange}>
      {!isControlled ? (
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
      ) : null}

      <SheetContent className="sm:max-w-lg">
        <SheetHeader className="border-b border-border">
          <SheetTitle className="flex items-center gap-2">
            <Handshake className="size-4 text-primary" aria-hidden="true" />
            Customer Pickup Handover
          </SheetTitle>
          <SheetDescription>
            Order <span className="font-mono">{displayRef}</span> ·{' '}
            {order.pickup?.locationName ?? 'Pickup Location'}
          </SheetDescription>
        </SheetHeader>

        <SheetBody className="px-5 py-4">
          <form id={formId} onSubmit={handleSubmit} className="space-y-4">
            {order.pickup?.effectiveAddress ? (
              <div className="rounded-xl border border-border bg-muted/35 p-3.5 text-xs">
                <p className="font-semibold text-foreground">Pickup Location</p>
                <p className="mt-0.5 text-muted-foreground">{order.pickup.effectiveAddress}</p>
                {order.pickup.instructions ? (
                  <p className="mt-1 text-foreground">Note: {order.pickup.instructions}</p>
                ) : null}
              </div>
            ) : null}

            {isPrepaidUnpaid ? (
              <div className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-foreground">
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                <span>
                  This prepaid order ({order.paymentMethod.replaceAll('_', ' ')}) is not fully paid
                  yet. Verify payment before physical handover.
                </span>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pickup-collected-by-name">Collected By (Name)</Label>
                <Input
                  id="pickup-collected-by-name"
                  value={collectedByName}
                  onChange={(e) => setCollectedByName(e.target.value.slice(0, 160))}
                  placeholder="Customer or representative"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pickup-collected-by-phone">Collected By (Phone)</Label>
                <Input
                  id="pickup-collected-by-phone"
                  value={collectedByPhone}
                  onChange={(e) => setCollectedByPhone(e.target.value.slice(0, 40))}
                  inputMode="tel"
                  className="font-mono"
                  placeholder="01XXXXXXXXX"
                />
              </div>
            </div>

            {isPayAtPickup ? (
              <div className="space-y-3 rounded-xl border border-border bg-card p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <Label htmlFor="pickup-collect-now" className="text-sm font-medium">
                      Collect Pay at Pickup now
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Due:{' '}
                      <span className="font-mono font-semibold tabular-nums text-foreground">
                        {presentMoney(order.payment.outstanding, { currency: order.currency }).text}
                      </span>
                    </p>
                  </div>
                  <Switch
                    id="pickup-collect-now"
                    checked={collectNow}
                    disabled={!canVerifyPayment}
                    onCheckedChange={setCollectNow}
                  />
                </div>

                {collectNow ? (
                  <div className="grid grid-cols-1 gap-3 border-t border-border/60 pt-3 sm:grid-cols-2">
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
                        onChange={(e) => setPaymentReference(e.target.value.slice(0, 120))}
                        placeholder="Auto-generated if blank"
                      />
                    </div>
                    {canPostCash && accounts.length > 0 ? (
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
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="pickup-handover-note">Handover Note (Optional)</Label>
              <Textarea
                id="pickup-handover-note"
                value={note}
                onChange={(e) => setNote(e.target.value.slice(0, 500))}
                rows={2}
                placeholder="e.g. Checked item at counter and received cash."
              />
            </div>

            <p className="text-xs leading-relaxed text-muted-foreground">
              Handing over works immediately even if the parcel wasn&apos;t pre-packed: stock is
              prepared, deducted, COGS recorded, and the order queued for completion in one step.
            </p>

            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-destructive/35 bg-destructive/10 p-3 text-xs text-destructive"
              >
                <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            ) : null}
          </form>
        </SheetBody>

        <SheetFooter className="sm:justify-between">
          {order.deliveryStatus !== 'READY_FOR_PICKUP' ? (
            <Button
              type="button"
              variant="outline"
              onClick={markReady}
              disabled={readyBusy || busy}
            >
              {readyBusy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
              Mark Ready Only
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              onClick={() => lifecycle.handleOpenChange(false)}
              disabled={busy}
            >
              Cancel
            </Button>
          )}
          <Button
            type="submit"
            form={formId}
            disabled={busy || readyBusy || isPrepaidUnpaid}
          >
            {busy ? (
              <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="mr-1.5 size-4" aria-hidden="true" />
            )}
            Complete Handover
          </Button>
        </SheetFooter>
      </SheetContent>
      {lifecycle.discardConfirmDialog}
    </Sheet>
  );
}
