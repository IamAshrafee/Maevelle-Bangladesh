'use client';

import React, { useState } from 'react';
import { AlertCircle, Loader2, ShieldAlert } from 'lucide-react';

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

interface OpenClaimDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly deliveryId: string;
  readonly version: number;
  readonly deliveryNumber: string;
  readonly defaultCurrency?: string;
  readonly onSuccess: () => Promise<void> | void;
}

export function OpenClaimDialog({
  open,
  onOpenChange,
  deliveryId,
  version,
  deliveryNumber,
  defaultCurrency = 'BDT',
  onSuccess,
}: OpenClaimDialogProps) {
  const [reason, setReason] = useState<
    'LOST' | 'DAMAGED' | 'COD_MISMATCH' | 'OVERCHARGE' | 'OTHER'
  >('LOST');
  const [claimedAmount, setClaimedAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const isDirty = Boolean(claimedAmount.trim()) || Boolean(notes.trim()) || reason !== 'LOST';

  const { handleOpenChange, discardConfirmDialog } = useFormDialogLifecycle({
    open,
    onOpenChange,
    isDirty,
    isSubmitting: loading,
    title: 'Discard courier claim?',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await fetchApiData(`/admin/deliveries/${deliveryId}/claims`, {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({
          version,
          reason,
          claimedAmount: claimedAmount.trim() || undefined,
          currency: defaultCurrency,
          notes: notes.trim() || undefined,
        }),
      });
      handleOpenChange(false);
      await onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open courier claim.');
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
              <ShieldAlert className="size-5 text-destructive" /> Open Courier Claim
            </SheetTitle>
            <SheetDescription>
              Open a traceable insurance or dispute claim against the carrier for{' '}
              <strong className="text-foreground">{deliveryNumber}</strong>.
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
                <Label htmlFor="claimReason" className="text-xs font-medium">
                  Claim Reason
                </Label>
                <NativeSelect
                  id="claimReason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value as typeof reason)}
                  className="h-8 text-xs"
                >
                  <NativeSelectOption value="LOST">
                    Lost in Transit (Courier confirmed parcel missing)
                  </NativeSelectOption>
                  <NativeSelectOption value="DAMAGED">
                    Damaged in Transit (Goods damaged while in courier custody)
                  </NativeSelectOption>
                  <NativeSelectOption value="COD_MISMATCH">
                    COD Amount Mismatch (Courier collected different amount)
                  </NativeSelectOption>
                  <NativeSelectOption value="OVERCHARGE">
                    Courier Overcharge (Incorrect delivery or weight fee)
                  </NativeSelectOption>
                  <NativeSelectOption value="OTHER">Other Operational Dispute</NativeSelectOption>
                </NativeSelect>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="claimedAmountInput" className="text-xs font-medium">
                  Claimed Amount ({defaultCurrency})
                </Label>
                <Input
                  id="claimedAmountInput"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="e.g. 2400.00"
                  value={claimedAmount}
                  onChange={(e) => setClaimedAmount(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="claimNotes" className="text-xs font-medium">
                  Claim Details & Provider Reference (Optional)
                </Label>
                <Textarea
                  id="claimNotes"
                  placeholder="Dispute ticket #9482 filed with Pathao partner support on 2026-09-30."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="text-xs min-h-20"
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
                    <Loader2 className="size-3.5 animate-spin mr-1.5" /> Opening…
                  </>
                ) : (
                  'Open Claim'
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
