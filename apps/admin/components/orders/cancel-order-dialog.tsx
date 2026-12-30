'use client';

import { useState } from 'react';
import { AlertCircle, AlertTriangle, Loader2, XCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';
import { ApiRequestError, fetchApiData } from '@/lib/api';

interface CancelOrderDialogProps {
  readonly orderId: string;
  readonly orderNumber?: string;
  readonly currentVersion: number;
  readonly onCompleted?: () => void;
  readonly onStaleConflict?: (() => void) | undefined;
  readonly trigger?: React.ComponentProps<typeof DialogTrigger>['render'];
  readonly open?: boolean | undefined;
  readonly onOpenChange?: ((open: boolean) => void) | undefined;
}

const reasonCodes = [
  { value: 'CUSTOMER_REQUEST', label: 'Customer Requested Cancellation' },
  { value: 'CUSTOMER_UNREACHABLE', label: 'Customer Unreachable' },
  { value: 'DUPLICATE_ORDER', label: 'Duplicate Order' },
  { value: 'INVENTORY_UNAVAILABLE', label: 'Inventory / SKU Unavailable' },
  { value: 'FRAUD_SUSPICION', label: 'High Risk / Suspicious Order' },
  { value: 'PRICE_DISPUTE', label: 'Pricing / Shipping Fee Disagreement' },
  { value: 'OTHER', label: 'Other Operational Reason' },
] as const;

const initiatedByOptions = [
  { value: 'MERCHANT', label: 'Merchant Decision (Admin)' },
  { value: 'CUSTOMER', label: 'Customer Requested' },
  { value: 'SYSTEM', label: 'Automated / System' },
] as const;

export function CancelOrderDialog({
  orderId,
  orderNumber,
  currentVersion,
  onCompleted,
  onStaleConflict,
  trigger,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: CancelOrderDialogProps) {
  const router = useRouter();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (isControlled) controlledOnOpenChange?.(next);
    else setUncontrolledOpen(next);
  };
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const [reasonCode, setReasonCode] = useState<string>('CUSTOMER_REQUEST');
  const [initiatedBy, setInitiatedBy] = useState<'CUSTOMER' | 'MERCHANT' | 'SYSTEM'>('CUSTOMER');
  const [reasonText, setReasonText] = useState('');

  const isDirty =
    reasonText.trim().length > 0 || reasonCode !== 'CUSTOMER_REQUEST' || initiatedBy !== 'CUSTOMER';

  const lifecycle = useFormDialogLifecycle({
    open,
    onOpenChange: setOpen,
    isDirty,
    isSubmitting: busy,
    title: 'Discard cancellation details?',
    description: 'You have entered cancellation notes. Are you sure you want to dismiss?',
  });

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage('');

    const payload = {
      version: currentVersion,
      reasonCode,
      reasonText: reasonText.trim() || undefined,
      initiatedBy,
    };

    try {
      await fetchApiData(`/admin/orders/${orderId}/cancel`, {
        method: 'POST',
        body: JSON.stringify(payload),
        headers: {
          'idempotency-key': crypto.randomUUID(),
        },
      });
      setOpen(false);
      setReasonText('');
      if (onCompleted) {
        onCompleted();
      } else {
        router.refresh();
      }
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'STALE_VERSION') {
        onStaleConflict?.();
      }
      setMessage(error instanceof Error ? error.message : 'Order could not be cancelled.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={lifecycle.handleOpenChange}>
      {!isControlled ? (
        <DialogTrigger render={trigger}>
          {!trigger && (
            <Button variant="destructive" size="sm">
              <XCircle className="mr-1.5 size-4" />
              Cancel Order
            </Button>
          )}
        </DialogTrigger>
      ) : null}
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="mx-auto mb-2 flex size-12 items-center justify-center rounded-full bg-destructive/15 text-destructive">
            <AlertTriangle className="size-6" />
          </div>
          <DialogTitle className="text-center">
            Cancel Order {orderNumber ? `(${orderNumber})` : ''}
          </DialogTitle>
          <DialogDescription className="text-center text-xs">
            Cancelling an order releases all reserved inventory items immediately and halts pending
            fulfillment.
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-lg border border-warning/35 bg-warning/10 p-3 text-xs text-foreground">
          <p className="font-medium">Operational consequences:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">
            <li>Inventory reservations are released back to available stock.</li>
            <li>
              If payments have already been collected, a linked Refund Obligation is created for
              Finance settlement.
            </li>
            <li>This action cannot be undone once confirmed.</li>
          </ul>
        </div>

        {message && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <p className="leading-tight">{message}</p>
          </div>
        )}

        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="initiatedBy">Initiated By</Label>
            <NativeSelect
              id="initiatedBy"
              value={initiatedBy}
              onChange={(e) => setInitiatedBy(e.target.value as typeof initiatedBy)}
              disabled={busy}
            >
              {initiatedByOptions.map((opt) => (
                <NativeSelectOption key={opt.value} value={opt.value}>
                  {opt.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reasonCode">Cancellation Reason</Label>
            <NativeSelect
              id="reasonCode"
              value={reasonCode}
              onChange={(e) => setReasonCode(e.target.value)}
              disabled={busy}
              required
            >
              {reasonCodes.map((rc) => (
                <NativeSelectOption key={rc.value} value={rc.value}>
                  {rc.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reasonText">Details / Notes (Optional)</Label>
            <Input
              id="reasonText"
              value={reasonText}
              onChange={(e) => setReasonText(e.target.value)}
              placeholder="e.g. Customer requested cancellation via phone call."
              disabled={busy}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => lifecycle.handleOpenChange(false)}
              disabled={busy}
            >
              Go Back
            </Button>
            <Button type="submit" variant="destructive" disabled={busy}>
              {busy ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" />
                  Cancelling…
                </>
              ) : (
                'Confirm Cancellation'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
      {lifecycle.discardConfirmDialog}
    </Dialog>
  );
}
