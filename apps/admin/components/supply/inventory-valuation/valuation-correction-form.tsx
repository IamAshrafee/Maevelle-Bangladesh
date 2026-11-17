'use client';

import { useState } from 'react';
import type {
  ApiEnvelope,
  InventoryValuationCorrectionInputDto,
  InventoryValuationCorrectionPreviewDto,
  PostedInventoryValuationDto,
} from '@maevelle/contracts';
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
import { Textarea } from '@/components/ui/textarea';
import { supplyRequest } from '@/lib/supply/api';

export function ValuationCorrectionForm({
  record,
  onCorrected,
}: {
  record: PostedInventoryValuationDto;
  onCorrected: () => void;
}) {
  const [review, setReview] = useState<{
    correction: InventoryValuationCorrectionInputDto;
    preview: InventoryValuationCorrectionPreviewDto;
    key: string;
  }>();
  const [working, setWorking] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const path = `/admin/costing/existing-valuations/${encodeURIComponent(record.id)}`;

  async function submit(fields: FormData) {
    setWorking(true);
    setError('');
    try {
      if (review) {
        await supplyRequest(`${path}/corrections`, {
          method: 'POST',
          body: JSON.stringify({
            correction: review.correction,
            revision: review.preview.revision,
            idempotencyKey: review.key,
          }),
        });
        setOpen(false);
        setReview(undefined);
        onCorrected();
      } else {
        const correction = Object.fromEntries(
          fields,
        ) as unknown as InventoryValuationCorrectionInputDto;
        const { data: preview } = await supplyRequest<
          ApiEnvelope<InventoryValuationCorrectionPreviewDto>
        >(`${path}/correction-preview`, { method: 'POST', body: JSON.stringify(correction) });
        setReview({ correction, preview, key: crypto.randomUUID() });
      }
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : 'The correction could not be confirmed.',
      );
    } finally {
      setWorking(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!working) {
          setOpen(next);
          if (!next) {
            setReview(undefined);
            setError('');
          }
        }
      }}
    >
      <DialogTrigger render={<Button variant="outline" size="sm" />}>
        Correct valuation
      </DialogTrigger>
      <DialogContent showCloseButton={!working}>
        <DialogHeader>
          <DialogTitle>{review ? 'Review correction' : 'Correct valuation'}</DialogTitle>
          <DialogDescription>
            Record the corrected total cost for this posted quantity and retain the original
            valuation in history.
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit(new FormData(event.currentTarget));
          }}
        >
          <div className={review ? 'hidden' : 'grid gap-3'}>
            <label className="grid gap-1.5">
              Corrected total in {record.currency}
              <Input
                name="correctedTotal"
                inputMode="decimal"
                maxLength={25}
                required
                defaultValue={review?.correction.correctedTotal}
              />
            </label>
            <label className="grid gap-1.5">
              Evidence reference
              <Input
                name="evidenceReference"
                maxLength={160}
                required
                defaultValue={review?.correction.evidenceReference}
              />
            </label>
            <label className="grid gap-1.5">
              Reason for correction
              <Textarea
                name="reason"
                minLength={8}
                maxLength={500}
                required
                defaultValue={review?.correction.reason}
              />
            </label>
          </div>
          {review && (
            <dl className="grid grid-cols-2 gap-2">
              <dt>Previous total</dt>
              <dd className="font-mono tabular-nums">
                {review.preview.previousTotal} {review.preview.currency}
              </dd>
              <dt>Corrected total</dt>
              <dd className="font-mono tabular-nums">
                {review.preview.correctedTotal} {review.preview.currency}
              </dd>
            </dl>
          )}
          {error && (
            <p className="text-destructive" role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            {review && (
              <Button
                variant="outline"
                type="button"
                disabled={working}
                onClick={() => {
                  setReview(undefined);
                  setError('');
                }}
              >
                Back to details
              </Button>
            )}
            <Button type="submit" disabled={working}>
              {working ? 'Working…' : review ? 'Post correction' : 'Review correction'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
