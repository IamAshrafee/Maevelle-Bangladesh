'use client';

import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, HelpCircle, Loader2, XCircle } from 'lucide-react';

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
import { fetchApiData } from '@/lib/api';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';

interface ReconcileUnknownBookingDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly deliveryId: string;
  readonly version: number;
  readonly deliveryNumber: string;
  readonly activeBookingId: string;
  readonly onSuccess: () => Promise<void> | void;
}

export function ReconcileUnknownBookingDialog({
  open,
  onOpenChange,
  deliveryId,
  version,
  deliveryNumber,
  activeBookingId,
  onSuccess,
}: ReconcileUnknownBookingDialogProps) {
  const [outcome, setOutcome] = useState<'BOOKED' | 'NOT_CREATED'>('BOOKED');
  const [providerBookingId, setProviderBookingId] = useState('');
  const [trackingReference, setTrackingReference] = useState('');
  const [reasonCode, setReasonCode] = useState('PROVIDER_CONFIRMED_NOT_CREATED');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const isDirty = Boolean(providerBookingId) || Boolean(trackingReference) || outcome !== 'BOOKED';

  const { handleOpenChange, discardConfirmDialog } = useFormDialogLifecycle({
    open,
    onOpenChange,
    isDirty,
    isSubmitting: loading,
    title: 'Discard booking reconciliation?',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const payload =
        outcome === 'BOOKED'
          ? {
              version,
              outcome: 'BOOKED' as const,
              providerBookingId: providerBookingId.trim(),
              trackingReference: trackingReference.trim() || undefined,
            }
          : {
              version,
              outcome: 'NOT_CREATED' as const,
              reasonCode: reasonCode.trim(),
            };

      await fetchApiData(
        `/admin/deliveries/${deliveryId}/courier-bookings/${activeBookingId}/reconcile`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
      handleOpenChange(false);
      await onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reconcile unknown booking.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Sheet open={open} onOpenChange={handleOpenChange}>
        <SheetContent side="right" className="gap-0 p-0 sm:max-w-md">
          <SheetHeader className="shrink-0 border-b border-border px-5 py-4 pr-11 text-left">
            <SheetTitle className="flex items-center gap-2 text-warning">
              <HelpCircle className="size-5" /> Reconcile Unknown Courier Outcome
            </SheetTitle>
            <SheetDescription>
              The booking request for <strong className="text-foreground">{deliveryNumber}</strong>{' '}
              had an ambiguous outcome (network timeout or provider uncertainty). Check the courier
              dashboard before confirming to prevent duplicate consignments.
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
                <Label className="text-xs font-medium">Reconciled Verification Result</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setOutcome('BOOKED')}
                    className={`p-2.5 rounded-lg border text-left flex flex-col gap-1 transition-colors duration-150 ${
                      outcome === 'BOOKED'
                        ? 'border-primary bg-primary/10 text-primary font-semibold'
                        : 'hover:bg-muted text-muted-foreground'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 text-xs">
                      <CheckCircle2 className="size-3.5" /> Consignment Exists
                    </span>
                    <span className="text-[10px] font-normal opacity-80">
                      Parcel was created on the provider side.
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOutcome('NOT_CREATED')}
                    className={`p-2.5 rounded-lg border text-left flex flex-col gap-1 transition-colors duration-150 ${
                      outcome === 'NOT_CREATED'
                        ? 'border-destructive bg-destructive/10 text-destructive font-semibold'
                        : 'hover:bg-muted text-muted-foreground'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 text-xs">
                      <XCircle className="size-3.5" /> Not Created
                    </span>
                    <span className="text-[10px] font-normal opacity-80">
                      No parcel created; safe to rebook.
                    </span>
                  </button>
                </div>
              </div>

              {outcome === 'BOOKED' ? (
                <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
                  <div className="space-y-1">
                    <Label htmlFor="consignmentInput" className="text-xs font-medium">
                      Provider Consignment ID (Required)
                    </Label>
                    <Input
                      id="consignmentInput"
                      placeholder="e.g. 2603248384"
                      value={providerBookingId}
                      onChange={(e) => setProviderBookingId(e.target.value)}
                      required
                      className="text-xs h-8 font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="trackingInput" className="text-xs font-medium">
                      Tracking Reference / Number (Optional)
                    </Label>
                    <Input
                      id="trackingInput"
                      placeholder="e.g. PTH-982348"
                      value={trackingReference}
                      onChange={(e) => setTrackingReference(e.target.value)}
                      className="text-xs h-8 font-mono"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5 rounded-lg border bg-muted/20 p-3">
                  <Label htmlFor="reasonCodeInput" className="text-xs font-medium">
                    Reason Code / Evidence
                  </Label>
                  <Input
                    id="reasonCodeInput"
                    value={reasonCode}
                    onChange={(e) => setReasonCode(e.target.value)}
                    placeholder="PROVIDER_CONFIRMED_NOT_CREATED"
                    required
                    className="text-xs h-8"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Confirming as Not Created resets this Delivery so another courier booking can be
                    attempted safely.
                  </p>
                </div>
              )}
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
              <Button
                type="submit"
                disabled={loading || (outcome === 'BOOKED' && !providerBookingId.trim())}
              >
                {loading ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin mr-1.5" /> Reconciling…
                  </>
                ) : (
                  'Save Reconciliation'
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
