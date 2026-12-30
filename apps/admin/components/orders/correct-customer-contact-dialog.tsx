'use client';

import { CircleAlert, Edit3, Loader2 } from 'lucide-react';
import { useState } from 'react';

import type { OrderDetailDto } from '@maevelle/contracts';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
import { fetchApiData } from '@/lib/api';

export function CorrectCustomerContactDialog({
  order,
  onCompleted,
}: {
  readonly order: OrderDetailDto;
  readonly onCompleted: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const [customerName, setCustomerName] = useState(order.customerName ?? '');
  const [customerPhone, setCustomerPhone] = useState(order.customerPhone ?? '');
  const [customerEmail, setCustomerEmail] = useState(order.customerEmail ?? '');
  const [reason, setReason] = useState('');

  function handleOpenChange(nextOpen: boolean) {
    if (nextOpen) {
      setCustomerName(order.customerName ?? '');
      setCustomerPhone(order.customerPhone ?? '');
      setCustomerEmail(order.customerEmail ?? '');
      setReason('');
      setMessage('');
    }
    setOpen(nextOpen);
  }

  const isDirty =
    customerName !== (order.customerName ?? '') ||
    customerPhone !== (order.customerPhone ?? '') ||
    customerEmail !== (order.customerEmail ?? '') ||
    reason.trim().length > 0;

  const lifecycle = useFormDialogLifecycle({
    open,
    onOpenChange: handleOpenChange,
    isDirty,
    isSubmitting: busy,
    title: 'Discard contact correction?',
    description: 'You have unsaved contact edits. Close anyway?',
  });

  const displayRef = order.displayReference ?? order.orderNumber;
  const formId = `correct-contact-form-${order.id}`;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !reason.trim()) return;
    setBusy(true);
    setMessage('');

    try {
      await fetchApiData(`/admin/orders/${encodeURIComponent(order.id)}/customer-contact`, {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({
          displayName: customerName.trim(),
          phone: customerPhone.trim(),
          email: customerEmail.trim() || undefined,
          reason: reason.trim(),
        }),
      });
      toast.add({ title: 'Contact snapshot updated', type: 'success' });
      setOpen(false);
      onCompleted();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Customer contact could not be updated.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={lifecycle.handleOpenChange}>
      <SheetTrigger render={<Button size="sm" variant="ghost" className="h-7 px-2 text-xs" />}>
        <Edit3 className="mr-1 size-3.5" aria-hidden="true" /> Edit
      </SheetTrigger>
      <SheetContent side="right" className="sm:max-w-md">
        <SheetHeader className="border-b border-border">
          <SheetTitle>Correct Order Contact</SheetTitle>
          <SheetDescription>
            Update name, phone, or email snapshot for order{' '}
            <span className="font-mono">{displayRef}</span>. Logged to the audit trail without
            overwriting the master customer profile.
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

            <div className="space-y-1.5">
              <Label htmlFor="contact-name">Customer Name *</Label>
              <Input
                id="contact-name"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                required
                placeholder="e.g. Ashrafee Ahmed"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="contact-phone">Phone Number *</Label>
              <Input
                id="contact-phone"
                type="tel"
                inputMode="tel"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                required
                className="font-mono"
                placeholder="+8801712345678"
              />
              <p className="text-xs text-muted-foreground">
                Used for courier assignment and SMS dispatch.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="contact-email">Email Address (Optional)</Label>
              <Input
                id="contact-email"
                type="email"
                inputMode="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="customer@example.com"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="contact-reason">Correction Reason *</Label>
              <Textarea
                id="contact-reason"
                required
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Customer called to fix phone digit typo."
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
          <Button type="submit" form={formId} disabled={busy || !reason.trim()}>
            {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" /> : null}
            Save Correction
          </Button>
        </SheetFooter>
      </SheetContent>
      {lifecycle.discardConfirmDialog}
    </Sheet>
  );
}
