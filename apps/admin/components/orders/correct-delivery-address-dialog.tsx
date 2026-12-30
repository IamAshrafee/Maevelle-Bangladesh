'use client';

import { useEffect, useState } from 'react';
import { CircleAlert, Loader2, MapPin } from 'lucide-react';

import { checkoutDeliveryAreas, type OrderDetailDto } from '@maevelle/contracts';

import {
  BangladeshAddressFields,
  type BangladeshAddressValue,
} from '@/components/geography/bangladesh-address-fields';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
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
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';
import { ApiRequestError, fetchApiData } from '@/lib/api';

function buildInitialAddress(order: OrderDetailDto): BangladeshAddressValue {
  const addr = order.address!;
  return {
    recipientName: addr.recipientName,
    phone: addr.phone,
    geographyNodeId: addr.geographyNodeId ?? '',
    geographyNodeLabel:
      addr.geographyNodeId === checkoutDeliveryAreas.dhaka.id
        ? 'Inside Dhaka City'
        : addr.geographyNodeId === checkoutDeliveryAreas.nationwide.id
          ? 'Outside Dhaka'
          : (addr.area ?? ''),
    addressLine1: addr.addressLine1,
    addressLine2: addr.addressLine2 ?? '',
    area: addr.area ?? '',
    city: addr.city ?? '',
    district: addr.district ?? '',
    postalCode: addr.postalCode ?? '',
    countryCode: addr.countryCode || 'BD',
  };
}

export function CorrectDeliveryAddressDialog({
  order,
  onCompleted,
  onStaleConflict,
}: {
  readonly order: OrderDetailDto;
  readonly onCompleted: () => void;
  readonly onStaleConflict?: (() => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [reason, setReason] = useState('');
  const [value, setValue] = useState<BangladeshAddressValue | null>(() =>
    order.address ? buildInitialAddress(order) : null,
  );

  useEffect(() => {
    if (open && order.address) {
      setMessage('');
      setReason('');
      setValue(buildInitialAddress(order));
    }
  }, [open, order.id]);

  const initial = order.address ? buildInitialAddress(order) : null;
  const isDirty = Boolean(
    reason.trim() ||
      (value &&
        initial &&
        (value.recipientName !== initial.recipientName ||
          value.phone !== initial.phone ||
          value.addressLine1 !== initial.addressLine1 ||
          value.addressLine2 !== initial.addressLine2 ||
          value.geographyNodeId !== initial.geographyNodeId ||
          value.district !== initial.district ||
          value.postalCode !== initial.postalCode)),
  );

  const lifecycle = useFormDialogLifecycle({
    open,
    onOpenChange: setOpen,
    isDirty,
    isSubmitting: busy,
    title: 'Discard address changes?',
    description: 'You have unsaved delivery address edits. Close anyway?',
  });

  if (!order.address || !value) return null;
  const displayRef = order.displayReference ?? order.orderNumber;
  const formId = `correct-address-form-${order.id}`;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !value || !reason.trim()) return;
    setBusy(true);
    setMessage('');
    try {
      await fetchApiData(`/admin/orders/${encodeURIComponent(order.id)}/delivery-address`, {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({
          version: order.version,
          reason: reason.trim(),
          address: {
            recipientName: value.recipientName.trim(),
            phone: value.phone.trim(),
            addressLine1: value.addressLine1.trim(),
            ...(value.addressLine2.trim() ? { addressLine2: value.addressLine2.trim() } : {}),
            ...(value.geographyNodeId ? { geographyNodeId: value.geographyNodeId } : {}),
            ...(value.area.trim() ? { area: value.area.trim() } : {}),
            ...(value.city.trim() ? { city: value.city.trim() } : {}),
            ...(value.district.trim() ? { district: value.district.trim() } : {}),
            ...(value.postalCode.trim() ? { postalCode: value.postalCode.trim() } : {}),
            countryCode: value.countryCode || 'BD',
          },
        }),
      });
      toast.add({ title: 'Delivery address updated', type: 'success' });
      setOpen(false);
      onCompleted();
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'STALE_VERSION') {
        onStaleConflict?.();
      }
      setMessage(
        error instanceof Error ? error.message : 'Delivery address could not be corrected.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={lifecycle.handleOpenChange}>
      <SheetTrigger render={<Button size="sm" variant="ghost" className="h-7 px-2 text-xs" />}>
        <MapPin className="mr-1 size-3.5" aria-hidden="true" /> Edit
      </SheetTrigger>
      <SheetContent side="right" className="sm:max-w-lg">
        <SheetHeader className="border-b border-border">
          <SheetTitle className="flex items-center gap-2">
            <MapPin className="size-4 text-primary" aria-hidden="true" />
            Correct Delivery Address
          </SheetTitle>
          <SheetDescription>
            Order <span className="font-mono">{displayRef}</span> — updates the operational address
            snapshot before dispatch and preserves before/after audit history.
          </SheetDescription>
        </SheetHeader>

        <SheetBody className="px-5 py-4">
          <form id={formId} className="space-y-4" onSubmit={submit}>
            {message ? (
              <div
                className="flex gap-2 rounded-xl border border-destructive/35 bg-destructive/10 px-3 py-2.5 text-xs text-destructive"
                role="alert"
              >
                <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <p>{message}</p>
              </div>
            ) : null}

            <BangladeshAddressFields
              idPrefix="correction-addr"
              value={value}
              onChange={(changes) => setValue((prev) => (prev ? { ...prev, ...changes } : prev))}
              disabled={busy}
            />

            <div className="space-y-1.5 border-t border-border pt-3">
              <Label htmlFor="correction-reason">Correction reason *</Label>
              <Textarea
                id="correction-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value.slice(0, 1000))}
                rows={2}
                required
                placeholder="e.g. Customer confirmed corrected house number by phone"
              />
            </div>
          </form>
        </SheetBody>

        <SheetFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => lifecycle.handleOpenChange(false)}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            disabled={busy || !reason.trim() || !value.addressLine1.trim()}
          >
            {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" /> : null}
            Save correction
          </Button>
        </SheetFooter>
      </SheetContent>
      {lifecycle.discardConfirmDialog}
    </Sheet>
  );
}
