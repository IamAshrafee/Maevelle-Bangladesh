'use client';

import { useState } from 'react';

import type {
  ApiEnvelope,
  InventoryValuationInputDto,
  InventoryValuationPreviewDto,
  InventoryValuationSourceDto,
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
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { PagePanel, PageSection } from '@/components/ui/page-shell';
import { formatSupplyDate, formatSupplyNumber, supplyRequest } from '@/lib/supply/api';

type Review = {
  valuation: InventoryValuationInputDto;
  preview: InventoryValuationPreviewDto;
  idempotencyKey: string;
};
const displayCost = (amount: string, currency: string) =>
  `${amount.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')} ${currency}`;

export function ValuationPostForm({
  positionId,
  sources,
  onPosted,
  onPosting,
  unconfirmed,
}: {
  positionId: string;
  sources: readonly InventoryValuationSourceDto[];
  onPosted: (record: PostedInventoryValuationDto) => void;
  onPosting: (key: string) => void;
  unconfirmed: boolean;
}) {
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? '');
  const source = sources.find((item) => item.id === sourceId);
  const [review, setReview] = useState<Review>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const path = `/admin/costing/valuation-queue/${encodeURIComponent(positionId)}`;

  async function preview(fields: FormData) {
    if (unconfirmed) return;
    const valuation = Object.fromEntries(fields) as unknown as InventoryValuationInputDto;
    setWorking(true);
    setError('');
    try {
      const response = await supplyRequest<ApiEnvelope<InventoryValuationPreviewDto>>(
        `${path}/preview`,
        {
          method: 'POST',
          body: JSON.stringify(valuation),
        },
      );
      setReview({ valuation, preview: response.data, idempotencyKey: crypto.randomUUID() });
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : 'The valuation preview could not be loaded.',
      );
    } finally {
      setWorking(false);
    }
  }

  async function post() {
    if (!review) return;
    setWorking(true);
    setError('');
    onPosting(review.idempotencyKey);
    try {
      const response = await supplyRequest<ApiEnvelope<PostedInventoryValuationDto>>(
        `${path}/post`,
        {
          method: 'POST',
          body: JSON.stringify({
            valuation: review.valuation,
            revision: review.preview.revision,
            idempotencyKey: review.idempotencyKey,
          }),
        },
      );
      setReview(undefined);
      onPosted(response.data);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'Posting could not be confirmed. Retry this review to recover the result.',
      );
    } finally {
      setWorking(false);
    }
  }

  return (
    <PageSection
      title="Value existing stock"
      description="Enter the documented cost for units traced to an original stock addition."
    >
      <PagePanel className="p-4 sm:p-5">
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            void preview(new FormData(event.currentTarget));
          }}
        >
          <label className="grid min-w-0 gap-1.5 text-sm sm:col-span-2">
            Stock source
            <NativeSelect
              name="sourceId"
              value={sourceId}
              onChange={(event) => setSourceId(event.target.value)}
              required
            >
              {sources.map((item) => (
                <NativeSelectOption value={item.id} key={item.id}>
                  {formatSupplyDate(item.occurredAt)} · {item.originalLocationName} ·{' '}
                  {formatSupplyNumber(item.tracedOnHandQuantity ?? '0')} traced{' '}
                  {item.transactionNumber ? `· ${item.transactionNumber}` : ''}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label className="grid gap-1.5 text-sm">
            Quantity to value
            <Input
              className="font-mono tabular-nums"
              key={sourceId}
              name="quantity"
              inputMode="decimal"
              defaultValue={source?.tracedOnHandQuantity
                ?.replace(/(\.\d*?)0+$/, '$1')
                .replace(/\.$/, '')}
              required
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            Cost entry
            <NativeSelect name="amountKind" defaultValue="UNIT">
              <NativeSelectOption value="UNIT">Cost per unit</NativeSelectOption>
              <NativeSelectOption value="TOTAL">Total for selected units</NativeSelectOption>
            </NativeSelect>
          </label>
          <label className="grid gap-1.5 text-sm">
            Amount in organization currency
            <Input
              className="font-mono tabular-nums"
              name="amount"
              inputMode="decimal"
              required
              maxLength={20}
            />
            <span className="text-xs text-muted-foreground">
              Documented zero value needs Finance review. Keep unknown costs pending.
            </span>
          </label>
          <label className="grid gap-1.5 text-sm">
            Evidence type
            <NativeSelect name="evidenceType" defaultValue="OPENING_STOCK_SCHEDULE">
              <NativeSelectOption value="OPENING_STOCK_SCHEDULE">
                Opening stock schedule
              </NativeSelectOption>
              <NativeSelectOption value="SUPPLIER_INVOICE">Supplier invoice</NativeSelectOption>
              <NativeSelectOption value="DOCUMENTED_ACQUISITION_COST">
                Other acquisition-cost record
              </NativeSelectOption>
            </NativeSelect>
          </label>
          <label className="grid gap-1.5 text-sm">
            Evidence reference
            <Input
              name="evidenceReference"
              required
              maxLength={160}
              placeholder="Invoice or schedule number"
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            Evidence date
            <Input className="font-mono tabular-nums" name="evidenceDate" type="date" required />
          </label>
          {error && !review && (
            <p role="alert" className="text-sm text-destructive sm:col-span-2">
              {error}
            </p>
          )}
          <div className="sm:col-span-2">
            <Button type="submit" disabled={working || unconfirmed}>
              {working ? 'Preparing review…' : 'Review valuation'}
            </Button>
          </div>
        </form>
      </PagePanel>
      <Dialog
        open={!!review}
        onOpenChange={(open) => {
          if (!open && !working) {
            setReview(undefined);
            setError('');
          }
        }}
      >
        <DialogContent showCloseButton={!working}>
          <DialogHeader>
            <DialogTitle>Review valuation</DialogTitle>
            <DialogDescription>
              Posting adds cost to the selected units and preserves the physical count.
            </DialogDescription>
          </DialogHeader>
          {review && (
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2">
              <dt>Units to value</dt>
              <dd className="font-mono tabular-nums">
                {formatSupplyNumber(review.preview.quantity)}
              </dd>
              <dt>Value added</dt>
              <dd className="font-mono tabular-nums">
                {displayCost(review.preview.totalCost, review.preview.currency)}
              </dd>
              <dt>Units on hand</dt>
              <dd className="font-mono tabular-nums">
                {formatSupplyNumber(review.preview.onHandQuantity)}
              </dd>
              <dt>Unvalued after posting</dt>
              <dd className="font-mono tabular-nums">
                {formatSupplyNumber(review.preview.remainingUnvaluedQuantity)}
              </dd>
            </dl>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={working}
              onClick={() => {
                setReview(undefined);
                setError('');
              }}
            >
              Back to details
            </Button>
            <Button type="button" disabled={working} onClick={() => void post()}>
              {working ? 'Posting…' : 'Post valuation'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageSection>
  );
}
