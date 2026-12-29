'use client';

import { CheckCircle2, Eye, Loader2, Pencil, Ruler, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import type {
  ProductFitFeedback,
  ProductSizeGuideMode,
  ProductSizeGuideSummaryDto,
  SizeGuideDetailV2Dto,
  SizeGuideSummaryV2Dto,
} from '@maevelle/contracts/sizing';

import { useAdminCapability } from '@/components/admin-capabilities';
import { GuideCustomerPreviewV2 } from '@/components/sizing/v2/guide-customer-preview';
import { SizingHelpTooltip } from '@/components/sizing/v2/sizing-help';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  fetchGuideDetailV2,
  fetchGuidesV2,
  fetchProductSizeGuideV2,
  updateProductSizeGuideV2,
} from '@/lib/sizing/v2-api';

const FIT_BADGE_LABEL: Record<ProductFitFeedback, string> = {
  RUNS_SMALL: 'Runs small',
  TRUE_TO_SIZE: 'True to size',
  RUNS_LARGE: 'Runs large',
};

export function ProductSizeGuideCard({
  productId,
}: {
  readonly productId: string;
}) {
  const canManage =
    useAdminCapability('sizing.assignments.manage') || useAdminCapability('sizing.manage');

  const [summary, setSummary] = useState<ProductSizeGuideSummaryDto | null>(null);
  const [guides, setGuides] = useState<readonly SizeGuideSummaryV2Dto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Edit sheet
  const [sheetOpen, setSheetOpen] = useState(false);
  const [mode, setMode] = useState<ProductSizeGuideMode>('INHERIT');
  const [guideId, setGuideId] = useState('');
  const [sizeOptionAxisId, setSizeOptionAxisId] = useState('');
  const [fitFeedback, setFitFeedback] = useState<ProductFitFeedback | ''>('');
  const [modelNote, setModelNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  // Preview dialog
  const [previewDetail, setPreviewDetail] = useState<SizeGuideDetailV2Dto | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  async function refresh() {
    setLoading(true);
    setError('');
    try {
      const data = await fetchProductSizeGuideV2(productId);
      setSummary(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load sizing status.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, [productId]);

  async function openSheet() {
    if (!summary) return;
    setMode(summary.sizeGuideMode);
    setGuideId(summary.sizeGuideId ?? '');
    setSizeOptionAxisId(summary.sizeOptionAxisId ?? '');
    setFitFeedback(summary.fitFeedback ?? '');
    setModelNote(summary.modelNote ?? '');
    setSaveError('');
    setSheetOpen(true);
    try {
      const list = await fetchGuidesV2({ status: 'ACTIVE', pageSize: 100 });
      setGuides(list.items);
    } catch {
      // Keep sheet usable even if guide list fetch fails temporarily
    }
  }

  async function save() {
    setSaving(true);
    setSaveError('');
    try {
      const updated = await updateProductSizeGuideV2(productId, {
        sizeGuideMode: mode,
        sizeGuideId: mode === 'CUSTOM' ? guideId || null : null,
        sizeOptionAxisId: sizeOptionAxisId || null,
        fitFeedback: fitFeedback || null,
        modelNote: modelNote.trim() || null,
      });
      setSummary(updated);
      setSheetOpen(false);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not update size guide.');
    } finally {
      setSaving(false);
    }
  }

  async function openPreview() {
    if (!summary?.effectiveGuideId) return;
    try {
      const detail = await fetchGuideDetailV2(summary.effectiveGuideId);
      setPreviewDetail(detail);
      setPreviewOpen(true);
    } catch {
      setError('Could not load guide preview.');
    }
  }

  const previewVersion =
    previewDetail?.currentPublishedVersion ?? previewDetail?.draftVersion ?? null;

  return (
    <section className="rounded-xl bg-card p-5 ring-1 ring-foreground/10">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-primary">
            <Ruler className="size-3.5" aria-hidden="true" />
            Size &amp; Fit Guide
          </p>
          {loading ? (
            <p className="mt-1 text-sm text-muted-foreground">Loading sizing details…</p>
          ) : error ? (
            <p className="mt-1 text-sm text-destructive">{error}</p>
          ) : summary ? (
            <>
              <h2 className="mt-1 font-semibold text-foreground">
                {summary.effectiveGuideName ??
                  (summary.sizeGuideMode === 'NONE'
                    ? 'No size guide'
                    : summary.expectsSizeGuide
                      ? 'No size guide assigned'
                      : 'No size guide (optional)')}
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {summary.effectiveSource === 'CUSTOM'
                  ? 'Assigned directly to this product'
                  : summary.effectiveSource === 'CATEGORY'
                    ? `Inherited from ${summary.effectiveCategoryName ?? 'primary category'}`
                    : summary.sizeGuideMode === 'NONE'
                      ? 'Hidden on the storefront for this product'
                      : 'Inherits when its category has a default guide'}
              </p>
            </>
          ) : null}
        </div>

        {canManage && summary ? (
          <Button size="sm" variant="outline" onClick={() => void openSheet()}>
            <Pencil className="size-3.5" /> Change
          </Button>
        ) : null}
      </div>

      {summary && !loading ? (
        <div className="mt-4 space-y-3">
          {summary.effectiveGuideId && summary.totalSizes > 0 ? (
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg border border-border bg-muted/30 p-2.5">
                <p className="text-[11px] text-muted-foreground">Sizes</p>
                <p className="mt-0.5 font-mono text-base font-semibold tabular-nums">
                  {summary.totalSizes}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-2.5">
                <p className="text-[11px] text-muted-foreground">Matched</p>
                <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-success">
                  {summary.matchedSizes}/{summary.totalSizes}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-2.5">
                <p className="text-[11px] text-muted-foreground">Issues</p>
                <p
                  className={`mt-0.5 font-mono text-base font-semibold tabular-nums ${
                    summary.missingSizes.length + summary.ambiguousSizes.length > 0
                      ? 'text-warning'
                      : 'text-success'
                  }`}
                >
                  {summary.missingSizes.length + summary.ambiguousSizes.length}
                </p>
              </div>
            </div>
          ) : null}

          {summary.missingSizes.length > 0 ? (
            <p className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-2.5 text-xs text-warning">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>Missing from guide: {summary.missingSizes.join(', ')}</span>
            </p>
          ) : summary.ambiguousSizes.length > 0 ? (
            <p className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-2.5 text-xs text-destructive">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>Matches multiple rows: {summary.ambiguousSizes.join(', ')}</span>
            </p>
          ) : summary.effectiveGuideId && summary.totalSizes > 0 ? (
            <p className="flex items-center gap-1.5 text-xs text-success">
              <CheckCircle2 className="size-3.5" /> All product sizes match this guide.
            </p>
          ) : null}

          {summary.fitFeedback || summary.modelNote ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {summary.fitFeedback ? (
                <Badge variant="secondary">{FIT_BADGE_LABEL[summary.fitFeedback]}</Badge>
              ) : null}
              {summary.modelNote ? <span>{summary.modelNote}</span> : null}
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            {summary.effectiveGuideId ? (
              <>
                <Button size="sm" variant="outline" onClick={() => void openPreview()}>
                  <Eye className="size-3.5" /> Preview
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  render={<Link href={`/sizing/${summary.effectiveGuideId}`} />}
                >
                  Open guide
                </Button>
              </>
            ) : null}
            <Button size="sm" variant="ghost" render={<Link href="/sizing/category-defaults" />}>
              Category defaults
            </Button>
          </div>
        </div>
      ) : null}

      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="right" className="gap-0 p-0 sm:max-w-md">
          <SheetHeader className="border-b border-border px-5 py-4">
            <SheetTitle>Size &amp; Fit settings</SheetTitle>
            <SheetDescription>
              Choose which guide shoppers see and add optional fit details for this product.
            </SheetDescription>
          </SheetHeader>
          <SheetBody className="space-y-4 px-5 py-4">
            {saveError ? (
              <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                {saveError}
              </p>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="prod-sg-mode">Size guide source</Label>
              <NativeSelect
                id="prod-sg-mode"
                value={mode}
                onChange={(e) => setMode(e.target.value as ProductSizeGuideMode)}
              >
                <option value="INHERIT">Inherit from primary category</option>
                <option value="CUSTOM">Use a specific guide</option>
                <option value="NONE">No size guide (hide on storefront)</option>
              </NativeSelect>
            </div>

            {mode === 'CUSTOM' ? (
              <div className="space-y-1.5">
                <Label htmlFor="prod-sg-id">Select guide</Label>
                <NativeSelect
                  id="prod-sg-id"
                  value={guideId}
                  onChange={(e) => setGuideId(e.target.value)}
                >
                  <option value="">Choose a guide…</option>
                  {guides.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                      {g.publicationState === 'DRAFT' ? ' (Draft)' : ''}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            ) : null}

            {summary && (summary.availableAxes.length >= 2 || summary.sizeOptionAxisId) ? (
              <div className="space-y-1.5">
                <Label htmlFor="prod-sg-axis">
                  Matched option axis{' '}
                  <span className="font-normal text-muted-foreground">(optional override)</span>
                </Label>
                <NativeSelect
                  id="prod-sg-axis"
                  value={sizeOptionAxisId}
                  onChange={(e) => setSizeOptionAxisId(e.target.value)}
                >
                  <option value="">
                    Auto-detect
                    {summary.detectedSizeAxisName ? ` (${summary.detectedSizeAxisName})` : ''}
                  </option>
                  {summary.availableAxes.map((axis) => (
                    <option key={axis.id} value={axis.id}>
                      {axis.name} ({axis.valueCount} values)
                    </option>
                  ))}
                </NativeSelect>
                <p className="text-[11px] text-muted-foreground">
                  Choose which product option matches rows in this size guide (e.g. Waist vs.
                  Length).
                </p>
              </div>
            ) : null}

            <div className="space-y-1.5 border-t border-border pt-4">
              <Label htmlFor="prod-fit-badge" className="inline-flex items-center gap-1.5">
                <span>
                  Fit badge <span className="font-normal text-muted-foreground">(optional)</span>
                </span>
                <SizingHelpTooltip
                  label="About fit badge"
                  content="Shown above the size guide on the Storefront to help shoppers pick confidently (e.g. 'Runs small — size up')."
                />
              </Label>
              <NativeSelect
                id="prod-fit-badge"
                value={fitFeedback}
                onChange={(e) => setFitFeedback(e.target.value as ProductFitFeedback | '')}
              >
                <option value="">Not specified</option>
                <option value="RUNS_SMALL">Runs small</option>
                <option value="TRUE_TO_SIZE">True to size</option>
                <option value="RUNS_LARGE">Runs large</option>
              </NativeSelect>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="prod-model-note" className="inline-flex items-center gap-1.5">
                <span>
                  Model note <span className="font-normal text-muted-foreground">(optional)</span>
                </span>
                <SizingHelpTooltip
                  label="Example model note"
                  content={`Example: "Model is 5'5\\", bust 34\\", wearing size S."`}
                />
              </Label>
              <Input
                id="prod-model-note"
                value={modelNote}
                onChange={(e) => setModelNote(e.target.value)}
                placeholder={'e.g. Model is 5\'5", wearing size S'}
              />
            </div>
          </SheetBody>
          <SheetFooter className="border-t border-border px-5 py-3 sm:flex-row sm:justify-end">
            <Button variant="outline" size="sm" onClick={() => setSheetOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={saving || (mode === 'CUSTOM' && !guideId)}
              onClick={() => void save()}
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : null}
              Save
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Customer preview</DialogTitle>
            <DialogDescription>
              Exact view shown to shoppers for this product.
            </DialogDescription>
          </DialogHeader>
          {previewDetail && previewVersion ? (
            <GuideCustomerPreviewV2
              name={previewDetail.name}
              measurementBasis={previewDetail.measurementBasis}
              defaultUnit={previewDetail.defaultUnit}
              diagramImageUrl={previewDetail.diagramImageUrl}
              fitNotes={previewVersion.fitNotes}
              instructions={previewVersion.instructions}
              content={previewVersion.content}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </section>
  );
}
