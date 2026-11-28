'use client';

import { useState } from 'react';
import type {
  HistoricalCostPostingDto,
  HistoricalCostPostingInputDto,
  HistoricalCostPostingPreviewDto,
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
import { Checkbox } from '@/components/ui/checkbox';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { formatSupplyMoney, formatSupplyNumber, supplyRequest } from '@/lib/supply/api';

const labels = {
  ON_HAND: 'Inventory on hand',
  IN_TRANSIT: 'Stock in transit',
  DISPATCHED: 'Dispatched, awaiting sale outcome',
  DELIVERED: 'Delivered cost of sales',
  WRITTEN_OFF: 'Inventory losses',
};

export function HistoricalPostDialog({
  reviewId,
  zeroValue,
  onSaved,
}: {
  reviewId: string;
  zeroValue: boolean;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [posting, setPosting] = useState<HistoricalCostPostingInputDto>({
    reportingPeriod: '',
    treatment: 'CURRENT_PERIOD_EVIDENCE',
    decisionNote: '',
  });
  const [preview, setPreview] = useState<HistoricalCostPostingPreviewDto>();
  const [result, setResult] = useState<HistoricalCostPostingDto>();

  function update(next: Partial<HistoricalCostPostingInputDto>) {
    setPosting((current) => ({ ...current, ...next }));
    setPreview(undefined);
    setError('');
  }
  async function submit() {
    setWorking(true);
    setError('');
    try {
      const base = `/admin/costing/historical-reviews/${reviewId}`;
      if (!preview) {
        const response = await supplyRequest<{ data: HistoricalCostPostingPreviewDto }>(
          `${base}/posting-preview`,
          { method: 'POST', body: JSON.stringify(posting) },
        );
        setPreview(response.data);
      } else {
        const response = await supplyRequest<{ data: HistoricalCostPostingDto }>(`${base}/post`, {
          method: 'POST',
          body: JSON.stringify({ posting, revision: preview.revision }),
        });
        setResult(response.data);
      }
    } catch (failure) {
      // Keep the reviewed command intact: repeating it recovers a committed result.
      setError(
        (failure instanceof Error ? failure.message : 'The posting could not be confirmed.') +
          ' If you submitted a posting, retry the same review to recover its result, or close and reload this position to check its history.',
      );
    } finally {
      setWorking(false);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (working) return;
        setOpen(next);
        if (!next) onSaved();
      }}
    >
      <DialogTrigger render={<Button size="sm" />}>Review and post costs</DialogTrigger>
      <DialogContent className="sm:max-w-xl" showCloseButton={!working}>
        <DialogHeader className="pr-7">
          <DialogTitle>
            {result ? 'Historical cost posted' : 'Review historical cost posting'}
          </DialogTitle>
          <DialogDescription>
            {result
              ? 'The linked cost entries were saved. Physical quantities and original transactions remain in history.'
              : 'Choose the reporting month and treatment, then review the exact inventory, sales, and loss effects before posting.'}
          </DialogDescription>
        </DialogHeader>
        {result ? (
          <div className="grid gap-3" role="status">
            <p>
              Posted for <span className="font-mono tabular-nums">{result.reportingPeriod}</span>.
              Costing verification is queued.
            </p>
            <p className="break-all font-mono text-xs tabular-nums">{result.id}</p>
            <DialogFooter>
              <Button
                onClick={() => {
                  setOpen(false);
                  onSaved();
                }}
              >
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <fieldset disabled={working} className="grid gap-3">
              <label className="grid gap-1.5">
                Reporting month
                <Input
                  type="month"
                  required
                  value={posting.reportingPeriod}
                  onChange={(event) => update({ reportingPeriod: event.target.value })}
                />
              </label>
              <label className="grid gap-1.5">
                Accounting treatment
                <NativeSelect
                  value={posting.treatment}
                  onChange={(event) =>
                    update({
                      treatment: event.target.value as HistoricalCostPostingInputDto['treatment'],
                    })
                  }
                >
                  <NativeSelectOption value="CURRENT_PERIOD_EVIDENCE">
                    New evidence in the selected period
                  </NativeSelectOption>
                  <NativeSelectOption value="PRIOR_PERIOD_CORRECTION">
                    Correction relating to an earlier period
                  </NativeSelectOption>
                </NativeSelect>
              </label>
              <p className="text-xs text-muted-foreground">
                Use the month approved by Finance. Maevelle records that choice and the actual
                posting time; it does not reopen or close accounting periods.
              </p>
              <label className="grid gap-1.5">
                Finance review note
                <Textarea
                  required
                  minLength={8}
                  maxLength={500}
                  value={posting.decisionNote}
                  onChange={(event) => update({ decisionNote: event.target.value })}
                />
              </label>
              {zeroValue && (
                <label className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm">
                  <Checkbox
                    required
                    checked={posting.confirmZeroValue === true}
                    onCheckedChange={(checked) => update({ confirmZeroValue: checked })}
                  />
                  <span>
                    I verified that this stock has a documented zero acquisition value. Its cost is
                    known, rather than missing.
                  </span>
                </label>
              )}
            </fieldset>
            {preview && (
              <section
                className="grid gap-3 rounded-lg border border-border p-3"
                aria-label="Posting impact"
              >
                <p className="font-medium">
                  {preview.kind === 'VALUE_SOURCE'
                    ? 'Value the entire unresolved source'
                    : 'Correct the original valuation and its descendants'}
                </p>
                <p>
                  <span className="font-mono tabular-nums">
                    {formatSupplyNumber(preview.quantity)}
                  </span>{' '}
                  units · New total{' '}
                  <span className="font-mono tabular-nums">
                    {formatSupplyMoney(preview.proposedTotal, preview.currency)}
                  </span>
                </p>
                <dl className="grid gap-2">
                  {preview.effects.map((effect) => (
                    <div
                      key={effect.category}
                      className="flex flex-wrap justify-between gap-2 text-sm"
                    >
                      <dt>
                        {labels[effect.category]}{' '}
                        <span className="font-mono tabular-nums">
                          ({formatSupplyNumber(effect.quantity)})
                        </span>
                      </dt>
                      <dd className="font-mono tabular-nums">
                        {formatSupplyMoney(effect.amount, preview.currency)}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="border-t border-border pt-2 text-sm">
                  Total change:{' '}
                  <strong className="font-mono tabular-nums">
                    {formatSupplyMoney(preview.change, preview.currency)}
                  </strong>
                </p>
                <p className="text-xs text-muted-foreground">
                  This posts cost evidence. Supplier debt, payments, and physical stock movements
                  require their own operations.
                </p>
              </section>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <DialogFooter>
              {preview && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={working}
                  onClick={() => {
                    setPreview(undefined);
                    setError('');
                  }}
                >
                  Review again
                </Button>
              )}
              <Button type="submit" disabled={working}>
                {working ? 'Working…' : preview ? 'Post reviewed costs' : 'Preview cost effects'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
