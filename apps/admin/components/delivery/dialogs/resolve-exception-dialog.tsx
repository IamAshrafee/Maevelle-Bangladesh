'use client';

import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { fetchApiData } from '@/lib/api';
import { useFormDialogLifecycle } from '@/hooks/use-form-dialog-lifecycle';

interface ResolveExceptionDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly deliveryId: string;
  readonly version: number;
  readonly exceptionId: string;
  readonly exceptionSummary: string;
  readonly onSuccess: () => Promise<void> | void;
}

export function ResolveExceptionDialog({
  open,
  onOpenChange,
  deliveryId,
  version,
  exceptionId,
  exceptionSummary,
  onSuccess,
}: ResolveExceptionDialogProps) {
  const [resolution, setResolution] = useState<'RESOLVED' | 'IGNORED_WITH_REASON'>('RESOLVED');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const isDirty = Boolean(note.trim()) || resolution !== 'RESOLVED';

  const { handleOpenChange, discardConfirmDialog } = useFormDialogLifecycle({
    open,
    onOpenChange,
    isDirty,
    isSubmitting: loading,
    title: 'Discard exception resolution?',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim()) return;
    setLoading(true);
    setError('');
    try {
      await fetchApiData(`/admin/deliveries/${deliveryId}/exceptions/${exceptionId}/resolve`, {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({
          version,
          resolution,
          note: note.trim(),
        }),
      });
      handleOpenChange(false);
      await onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resolve delivery exception.');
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
              <CheckCircle2 className="size-5 text-success" /> Resolve Exception
            </SheetTitle>
            <SheetDescription>{exceptionSummary}</SheetDescription>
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
                <Label htmlFor="resolutionSelect" className="text-xs font-medium">
                  Resolution Outcome
                </Label>
                <NativeSelect
                  id="resolutionSelect"
                  value={resolution}
                  onChange={(e) =>
                    setResolution(e.target.value as 'RESOLVED' | 'IGNORED_WITH_REASON')
                  }
                  className="h-8 text-xs"
                >
                  <NativeSelectOption value="RESOLVED">
                    Resolved (Issue investigated and cleared)
                  </NativeSelectOption>
                  <NativeSelectOption value="IGNORED_WITH_REASON">
                    Ignored with Reason (Stale or non-critical exception)
                  </NativeSelectOption>
                </NativeSelect>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="noteArea" className="text-xs font-medium">
                  Resolution Notes (Required)
                </Label>
                <Textarea
                  id="noteArea"
                  placeholder="e.g. Contacted Pathao hub; parcel was verified intact and back on vehicle for re-attempt."
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  required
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
              <Button type="submit" disabled={loading || !note.trim()}>
                {loading ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin mr-1.5" /> Resolving…
                  </>
                ) : (
                  'Resolve Exception'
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
