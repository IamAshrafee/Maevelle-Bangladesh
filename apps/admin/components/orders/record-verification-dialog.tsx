'use client';

import { useState } from 'react';
import { CheckCircle2, CircleAlert, Loader2, PhoneCall } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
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

interface RecordVerificationDialogProps {
  readonly orderId: string;
  readonly orderNumber: string;
  readonly customerPhone?: string | null | undefined;
  readonly onCompleted?: (() => void) | undefined;
  readonly trigger?: React.ComponentProps<typeof SheetTrigger>['render'];
  readonly open?: boolean | undefined;
  readonly onOpenChange?: ((open: boolean) => void) | undefined;
}

const verificationTypes = [
  { value: 'PHONE_CALL', label: 'Phone Call' },
  { value: 'WHATSAPP_MESSAGE', label: 'WhatsApp Message' },
  { value: 'SMS_CONFIRMATION', label: 'SMS Confirmation' },
  { value: 'FRAUD_RISK_REVIEW', label: 'Fraud Risk Review' },
  { value: 'MANUAL_APPROVAL', label: 'Manual Approval' },
] as const;

const outcomes = [
  { value: 'CONFIRMED', label: 'Confirmed by Customer' },
  { value: 'UNREACHABLE', label: 'Customer Unreachable' },
  { value: 'WRONG_NUMBER', label: 'Wrong Number' },
  { value: 'CANCEL_REQUESTED', label: 'Customer Requested Cancellation' },
  { value: 'ADDRESS_CORRECTION_REQUESTED', label: 'Address Correction Requested' },
  { value: 'FLAGGED_SUSPICIOUS', label: 'Flagged as Suspicious' },
  { value: 'APPROVED_OVERRIDE', label: 'Approved via Risk Override' },
] as const;

const QUICK_PRESETS = [
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'UNREACHABLE', label: 'Unreachable' },
  { value: 'WRONG_NUMBER', label: 'Wrong #' },
  { value: 'FLAGGED_SUSPICIOUS', label: 'Suspicious' },
] as const;

export function RecordVerificationDialog({
  orderId,
  orderNumber,
  customerPhone,
  onCompleted,
  trigger,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: RecordVerificationDialogProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (isControlled) controlledOnOpenChange?.(next);
    else setUncontrolledOpen(next);
  };

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [verificationType, setVerificationType] = useState<string>('PHONE_CALL');
  const [outcome, setOutcome] = useState<string>('CONFIRMED');
  const [notes, setNotes] = useState<string>('');

  const isDirty =
    notes.trim().length > 0 || outcome !== 'CONFIRMED' || verificationType !== 'PHONE_CALL';

  const lifecycle = useFormDialogLifecycle({
    open,
    onOpenChange: setOpen,
    isDirty,
    isSubmitting: busy,
    title: 'Discard verification record?',
    description: 'You have entered verification details. Are you sure you want to dismiss?',
  });

  const formId = `record-verification-form-${orderId}`;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');

    try {
      await fetchApiData(`/admin/orders/${encodeURIComponent(orderId)}/verifications`, {
        method: 'POST',
        body: JSON.stringify({
          verificationType,
          outcome,
          notes: notes.trim() || undefined,
        }),
      });
      toast.add({ title: 'Verification logged', type: 'success' });
      setNotes('');
      setVerificationType('PHONE_CALL');
      setOutcome('CONFIRMED');
      setOpen(false);
      onCompleted?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record verification.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={lifecycle.handleOpenChange}>
      {!isControlled ? (
        <SheetTrigger render={trigger}>
          {!trigger && (
            <Button variant="outline" size="sm">
              <PhoneCall className="mr-1.5 size-3.5" aria-hidden="true" />
              Verify Customer
            </Button>
          )}
        </SheetTrigger>
      ) : null}

      <SheetContent side="right" className="sm:max-w-md">
        <SheetHeader className="border-b border-border">
          <SheetTitle className="flex items-center gap-2">
            <PhoneCall className="size-4 text-primary" aria-hidden="true" />
            Record Verification
          </SheetTitle>
          <SheetDescription>
            Log phone, WhatsApp, or review outcome for order{' '}
            <strong className="font-mono text-foreground">{orderNumber}</strong>
            {customerPhone ? (
              <>
                {' '}
                · <span className="font-mono tabular-nums">{customerPhone}</span>
              </>
            ) : null}
            .
          </SheetDescription>
        </SheetHeader>

        <SheetBody className="px-5 py-4">
          <form id={formId} onSubmit={handleSubmit} className="space-y-4">
            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-destructive/35 bg-destructive/10 p-3 text-xs text-destructive"
              >
                <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            ) : null}

            {/* Fast 1-tap outcome presets for mobile phone operators */}
            <div className="space-y-1.5">
              <Label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Quick Outcome
              </Label>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PRESETS.map((preset) => {
                  const selected = outcome === preset.value;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      disabled={busy}
                      onClick={() => setOutcome(preset.value)}
                      className={`min-h-9 rounded-full border px-3 text-xs font-medium transition-colors cursor-pointer ${
                        selected
                          ? 'border-primary/40 bg-primary-subtle text-primary'
                          : 'border-border bg-card text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="verificationType">Channel / Method</Label>
              <NativeSelect
                id="verificationType"
                value={verificationType}
                onChange={(e) => setVerificationType(e.target.value)}
                disabled={busy}
              >
                {verificationTypes.map((t) => (
                  <NativeSelectOption key={t.value} value={t.value}>
                    {t.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="outcome">Contact Outcome</Label>
              <NativeSelect
                id="outcome"
                value={outcome}
                onChange={(e) => setOutcome(e.target.value)}
                disabled={busy}
              >
                {outcomes.map((o) => (
                  <NativeSelectOption key={o.value} value={o.value}>
                    {o.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="verificationNotes">Staff Notes / Details (Optional)</Label>
              <Textarea
                id="verificationNotes"
                placeholder="e.g. Spoke with customer; confirmed address and size."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                disabled={busy}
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
          <Button type="submit" form={formId} disabled={busy}>
            {busy ? (
              <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="mr-1.5 size-4" aria-hidden="true" />
            )}
            Save Verification
          </Button>
        </SheetFooter>
      </SheetContent>
      {lifecycle.discardConfirmDialog}
    </Sheet>
  );
}
