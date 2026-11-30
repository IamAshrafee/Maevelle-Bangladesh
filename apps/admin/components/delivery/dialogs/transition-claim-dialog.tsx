'use client';

import React, { useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import type { DeliveryClaimDto } from '@maevelle/contracts';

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

interface TransitionClaimDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly deliveryId: string;
  readonly claim: DeliveryClaimDto;
  readonly onSuccess: () => Promise<void> | void;
}

export function TransitionClaimDialog({
  open,
  onOpenChange,
  deliveryId,
  claim,
  onSuccess,
}: TransitionClaimDialogProps) {
  const [nextStatus, setNextStatus] = useState<
    'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'PAID' | 'CLOSED'
  >('SUBMITTED');
  const [approvedAmount, setApprovedAmount] = useState(
    claim.approvedAmount ?? claim.claimedAmount ?? '',
  );
  const [providerReference, setProviderReference] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const isDirty =
    Boolean(providerReference.trim()) ||
    Boolean(notes.trim()) ||
    nextStatus !== 'SUBMITTED' ||
    approvedAmount !== (claim.approvedAmount ?? claim.claimedAmount ?? '');

  const { handleOpenChange, discardConfirmDialog } = useFormDialogLifecycle({
    open,
    onOpenChange,
    isDirty,
    isSubmitting: loading,
    title: 'Discard claim status update?',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await fetchApiData(`/admin/deliveries/${deliveryId}/claims/${claim.id}/transition`, {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({
          version: claim.version,
          nextStatus,
          approvedAmount: approvedAmount.trim() || undefined,
          providerReference: providerReference.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });
      handleOpenChange(false);
      await onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update courier claim status.');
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
              Update Courier Claim: {claim.claimNumber}
            </SheetTitle>
            <SheetDescription>
              Current status: <strong className="text-foreground">{claim.status}</strong> · Reason:{' '}
              {claim.reason}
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
                <Label htmlFor="nextStatusSelect" className="text-xs font-medium">
                  Next Claim Status
                </Label>
                <NativeSelect
                  id="nextStatusSelect"
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as typeof nextStatus)}
                  className="h-8 text-xs"
                >
                  <NativeSelectOption value="SUBMITTED">
                    SUBMITTED (Claim sent to courier)
                  </NativeSelectOption>
                  <NativeSelectOption value="APPROVED">
                    APPROVED (Courier accepted liability)
                  </NativeSelectOption>
                  <NativeSelectOption value="REJECTED">
                    REJECTED (Courier denied compensation)
                  </NativeSelectOption>
                  <NativeSelectOption value="PAID">
                    PAID (Compensation disbursed / settled)
                  </NativeSelectOption>
                  <NativeSelectOption value="CLOSED">
                    CLOSED (Resolved and completed)
                  </NativeSelectOption>
                </NativeSelect>
              </div>

              {(nextStatus === 'APPROVED' || nextStatus === 'PAID') && (
                <div className="space-y-1.5">
                  <Label htmlFor="approvedAmtInput" className="text-xs font-medium">
                    Approved Amount ({claim.currency})
                  </Label>
                  <Input
                    id="approvedAmtInput"
                    type="number"
                    step="0.01"
                    min="0"
                    value={approvedAmount}
                    onChange={(e) => setApprovedAmount(e.target.value)}
                    className="h-8 text-xs font-mono"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="providerRefInput" className="text-xs font-medium">
                  Provider Reference / Ticket #
                </Label>
                <Input
                  id="providerRefInput"
                  placeholder="e.g. CR-908234"
                  value={providerReference}
                  onChange={(e) => setProviderReference(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="claimNotesArea" className="text-xs font-medium">
                  Update Note
                </Label>
                <Textarea
                  id="claimNotesArea"
                  placeholder="Courier credit memo issued on monthly statement."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="text-xs min-h-16"
                />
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
                    <Loader2 className="size-3.5 animate-spin mr-1.5" /> Updating…
                  </>
                ) : (
                  'Update Claim Status'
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
