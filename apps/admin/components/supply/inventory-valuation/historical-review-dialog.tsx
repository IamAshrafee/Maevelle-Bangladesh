'use client';

import { useState } from 'react';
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
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { supplyRequest } from '@/lib/supply/api';

type ReviewAction =
  | { positionId: string; sourceId: string }
  | { positionId: string; valuationId: string }
  | { positionId: string; historicalPostingId: string }
  | { reviewId: string };

export function HistoricalReviewDialog({
  action,
  onSaved,
}: {
  action: ReviewAction;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [recorded, setRecorded] = useState(true);
  const [requestKey, setRequestKey] = useState('');
  const deciding = 'reviewId' in action;
  const title = deciding ? 'Record external entry or dismiss' : 'Send to Finance review';

  async function submit(form: FormData) {
    setWorking(true);
    setError('');
    try {
      if ('reviewId' in action) {
        await supplyRequest(`/admin/costing/historical-reviews/${action.reviewId}/decision`, {
          method: 'POST',
          body: JSON.stringify(Object.fromEntries(form)),
        });
      } else {
        await supplyRequest(
          `/admin/costing/valuation-queue/${action.positionId}/historical-reviews`,
          {
            method: 'POST',
            body: JSON.stringify({
              ...Object.fromEntries(form),
              ...('sourceId' in action
                ? { sourceId: action.sourceId }
                : 'valuationId' in action
                  ? { valuationId: action.valuationId }
                  : { historicalPostingId: action.historicalPostingId }),
              requestKey,
            }),
          },
        );
      }
      setOpen(false);
      onSaved();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The review could not be saved.');
    } finally {
      setWorking(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (working) return;
        if (next) {
          setRequestKey(crypto.randomUUID());
          setRecorded(true);
          setError('');
        }
        setOpen(next);
      }}
    >
      <DialogTrigger render={<Button variant="outline" size="sm" />}>{title}</DialogTrigger>
      <DialogContent showCloseButton={!working}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {deciding
              ? 'Record an entry made in another accounting system, or dismiss this review with a reason. Recording an external reference does not apply costs inside Maevelle.'
              : 'For a pending source, enter the documented total for all its unresolved units, including remaining and consumed stock. For a correction, enter the replacement total for the original valuation. Finance will preview and approve the effects.'}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit(new FormData(event.currentTarget));
          }}
        >
          {deciding ? (
            <>
              <label className="grid gap-1.5">
                Decision
                <NativeSelect
                  name="decision"
                  onChange={(event) => setRecorded(event.target.value === 'ACCOUNTING_RECORDED')}
                >
                  <NativeSelectOption value="ACCOUNTING_RECORDED">
                    Accounting entry recorded
                  </NativeSelectOption>
                  <NativeSelectOption value="DISMISSED">Dismiss review</NativeSelectOption>
                </NativeSelect>
              </label>
              {recorded && (
                <>
                  <label className="grid gap-1.5">
                    Accounting reference
                    <Input name="accountingReference" maxLength={160} required />
                  </label>
                  <label className="grid gap-1.5">
                    Reporting period
                    <Input name="accountingPeriod" maxLength={80} required />
                  </label>
                </>
              )}
              <label className="grid gap-1.5">
                Decision note
                <Textarea name="decisionNote" minLength={8} maxLength={500} required />
              </label>
            </>
          ) : (
            <>
              <label className="grid gap-1.5">
                Proposed total cost
                <Input name="proposedTotal" inputMode="decimal" maxLength={25} required />
              </label>
              <label className="grid gap-1.5">
                Evidence reference
                <Input name="evidenceReference" maxLength={160} required />
              </label>
              <label className="grid gap-1.5">
                Reason for review
                <Textarea name="reason" minLength={8} maxLength={500} required />
              </label>
            </>
          )}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="submit" disabled={working}>
              {working ? 'Saving…' : title}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
