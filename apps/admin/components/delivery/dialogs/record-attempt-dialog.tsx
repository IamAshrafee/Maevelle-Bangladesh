'use client';

import React, { useState } from 'react';
import { AlertCircle, Clock, Loader2 } from 'lucide-react';
import type { DeliveryAttemptOutcomeDto } from '@maevelle/contracts';

import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { fetchApiData } from '@/lib/api';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';

interface RecordDeliveryAttemptDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly deliveryId: string;
  readonly version: number;
  readonly deliveryNumber: string;
  readonly onSuccess: () => Promise<void> | void;
}

export function RecordDeliveryAttemptDialog({
  open,
  onOpenChange,
  deliveryId,
  version,
  deliveryNumber,
  onSuccess,
}: RecordDeliveryAttemptDialogProps) {
  const [outcome, setOutcome] = useState<DeliveryAttemptOutcomeDto>('CUSTOMER_UNAVAILABLE');
  const [reasonCode, setReasonCode] = useState('CUSTOMER_NOT_HOME');
  const [note, setNote] = useState('');
  const [nextAttemptAt, setNextAttemptAt] = useState('');
  const [isFinal, setIsFinal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const isDirty =
    outcome !== 'CUSTOMER_UNAVAILABLE' ||
    reasonCode !== 'CUSTOMER_NOT_HOME' ||
    Boolean(note) ||
    Boolean(nextAttemptAt) ||
    isFinal;

  const { handleOpenChange, discardConfirmDialog } = useFormDialogLifecycle({
    open,
    onOpenChange,
    isDirty,
    isSubmitting: loading,
    title: 'Discard attempt record?',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await fetchApiData(`/admin/deliveries/${deliveryId}/attempts`, {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({
          version,
          outcome,
          reasonCode: reasonCode.trim() || undefined,
          note: note.trim() || undefined,
          nextAttemptAt: nextAttemptAt ? new Date(nextAttemptAt).toISOString() : undefined,
          isFinal,
        }),
      });
      handleOpenChange(false);
      await onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record delivery attempt.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Sheet open={open} onOpenChange={handleOpenChange}>
        <SheetContent side="right" className="gap-0 p-0 sm:max-w-md">
          <SheetHeader className="shrink-0 border-b border-border px-5 py-4 pr-11 text-left">
            <SheetTitle className="flex items-center gap-2">
              <Clock className="size-5 text-warning" /> Record Delivery Attempt
            </SheetTitle>
            <SheetDescription>
              {'Log an attempt outcome for '}
              <strong className="text-foreground">{deliveryNumber}</strong> without immediately
              failing the order if a retry is planned.
            </SheetDescription>
          </SheetHeader>

          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col text-xs">
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {error ? (
                <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive flex items-start gap-2">
                  <AlertCircle className="size-4 shrink-0 mt-0.5" />
                  <p>{error}</p>
                </div>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor="outcomeSelect" className="text-xs font-medium">
                  Attempt Result
                </Label>
                <NativeSelect
                  id="outcomeSelect"
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value as DeliveryAttemptOutcomeDto)}
                  className="h-8 text-xs"
                >
                  <NativeSelectOption value="CUSTOMER_UNAVAILABLE">
                    Customer Unavailable (Not home / unanswered)
                  </NativeSelectOption>
                  <NativeSelectOption value="CUSTOMER_REFUSED">
                    Customer Refused (Buyer refused delivery)
                  </NativeSelectOption>
                  <NativeSelectOption value="ADDRESS_NOT_FOUND">
                    Address Not Found (Incorrect or unlocatable address)
                  </NativeSelectOption>
                  <NativeSelectOption value="RESCHEDULE_REQUESTED">
                    Reschedule Requested (Customer requested later time)
                  </NativeSelectOption>
                  <NativeSelectOption value="PHONE_UNREACHABLE">
                    Phone Unreachable (Switched off / out of network)
                  </NativeSelectOption>
                  <NativeSelectOption value="PROVIDER_FAILURE">
                    Provider Failure (Rider accident, delay, vehicle issue)
                  </NativeSelectOption>
                  <NativeSelectOption value="OTHER_FAILED">Other Delivery Issue</NativeSelectOption>
                </NativeSelect>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="reasonInput" className="text-xs font-medium">
                  Operational Reason Code
                </Label>
                <Input
                  id="reasonInput"
                  value={reasonCode}
                  onChange={(e) => setReasonCode(e.target.value)}
                  placeholder="e.g. DOOR_LOCKED, PHONE_SWITCHED_OFF"
                  className="h-8 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="nextAttemptInput"
                  className="text-xs font-medium flex items-center justify-between"
                >
                  <span>Next Scheduled Attempt (Optional)</span>
                  <span className="text-[10px] text-muted-foreground">Sets buyer expectations</span>
                </Label>
                <Input
                  id="nextAttemptInput"
                  type="datetime-local"
                  value={nextAttemptAt}
                  onChange={(e) => setNextAttemptAt(e.target.value)}
                  className="text-xs h-8"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="noteInput" className="text-xs font-medium">
                  Attempt Note (Optional)
                </Label>
                <Textarea
                  id="noteInput"
                  placeholder="Rider contacted customer at 3:15 PM, customer requested retry tomorrow morning."
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="text-xs min-h-16"
                  maxLength={500}
                />
              </div>

              <div className="flex items-center gap-2 pt-1 border-t">
                <input
                  id="isFinalCheckbox"
                  type="checkbox"
                  checked={isFinal}
                  onChange={(e) => setIsFinal(e.target.checked)}
                  className="rounded border text-primary size-4"
                />
                <Label
                  htmlFor="isFinalCheckbox"
                  className="text-xs font-normal text-muted-foreground cursor-pointer"
                >
                  This is the final attempt. Mark delivery ready for failure / RTO if this fails.
                </Label>
              </div>
            </div>

            <SheetFooter className="shrink-0 flex-row items-center justify-end gap-2 border-t border-border bg-card/50 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                disabled={loading}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={loading}>
                {loading ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin mr-1.5" /> Saving…
                  </>
                ) : (
                  'Save Attempt'
                )}
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>
      {discardConfirmDialog}
    </>
  );
}
