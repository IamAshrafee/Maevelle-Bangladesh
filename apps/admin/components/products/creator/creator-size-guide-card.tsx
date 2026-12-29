'use client';

import { CheckCircle2, ExternalLink, Eye, Plus, Ruler, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  detectSizeOptionAxis,
  matchProductOptionsToGuide,
  type CategorySizingDefaultRowDto,
  type ProductFitFeedback,
  type ProductSizeGuideMode,
  type SizeGuideDetailV2Dto,
  type SizeGuideSummaryV2Dto,
} from '@maevelle/contracts/sizing';

import { GuideCustomerPreviewV2 } from '@/components/sizing/v2/guide-customer-preview';
import { SizingHelpTooltip } from '@/components/sizing/v2/sizing-help';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
  fetchCategorySizingDefaultsV2,
  fetchGuideDetailV2,
  fetchGuidesV2,
} from '@/lib/sizing/v2-api';

export interface CreatorSizeGuideState {
  readonly mode: ProductSizeGuideMode;
  readonly guideId: string;
  readonly fitFeedback: ProductFitFeedback | '';
  readonly modelNote: string;
}

export interface CreatorOptionAxisInput {
  readonly id: string;
  readonly name: string;
  readonly values: readonly { readonly id: string; readonly label: string }[];
}

export function CreatorSizeGuideCard({
  primaryCategoryId,
  optionAxes = [],
  value,
  onChange,
}: {
  readonly primaryCategoryId: string;
  readonly optionAxes?: readonly CreatorOptionAxisInput[];
  readonly value: CreatorSizeGuideState;
  readonly onChange: (next: CreatorSizeGuideState) => void;
}) {
  const [guides, setGuides] = useState<readonly SizeGuideSummaryV2Dto[]>([]);
  const [categories, setCategories] = useState<readonly CategorySizingDefaultRowDto[]>([]);
  const [guideDetails, setGuideDetails] = useState<Record<string, SizeGuideDetailV2Dto>>({});
  const [loading, setLoading] = useState(true);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewDetail, setPreviewDetail] = useState<SizeGuideDetailV2Dto | null>(null);
  const [categoryChangeNotice, setCategoryChangeNotice] = useState<string | null>(null);
  const prevInheritedRef = useRef<{ categoryId: string; guideId: string | null; guideName: string | null } | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void Promise.all([
      fetchGuidesV2({ status: 'ACTIVE', pageSize: 100 }),
      fetchCategorySizingDefaultsV2(),
    ])
      .then(([guideList, categoryRows]) => {
        if (!active) return;
        setGuides(guideList.items);
        setCategories(categoryRows);
      })
      .catch(() => {
        // Keep card usable even if sizing references fail temporarily.
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const inheritedCategory = useMemo(
    () => categories.find((cat) => cat.id === primaryCategoryId) ?? null,
    [categories, primaryCategoryId],
  );

  const effectiveGuideId =
    value.mode === 'CUSTOM'
      ? value.guideId || null
      : value.mode === 'INHERIT'
        ? (inheritedCategory?.effectiveGuideId ?? null)
        : null;

  const effectiveGuideName =
    value.mode === 'CUSTOM'
      ? (guides.find((g) => g.id === value.guideId)?.name ?? null)
      : value.mode === 'INHERIT'
        ? (inheritedCategory?.effectiveGuideName ?? null)
        : null;

  // Fetch and cache the effective guide detail for live pre-save size match checks.
  useEffect(() => {
    if (!effectiveGuideId || guideDetails[effectiveGuideId]) return;
    let active = true;
    void fetchGuideDetailV2(effectiveGuideId)
      .then((detail) => {
        if (!active) return;
        setGuideDetails((prev) => (prev[effectiveGuideId] ? prev : { ...prev, [effectiveGuideId]: detail }));
      })
      .catch(() => {
        // Keep card usable if detail fetch fails temporarily.
      });
    return () => {
      active = false;
    };
  }, [effectiveGuideId, guideDetails]);

  // Warn when changing primary category shifts the inherited guide.
  useEffect(() => {
    if (loading || !primaryCategoryId || value.mode !== 'INHERIT') {
      if (value.mode !== 'INHERIT') setCategoryChangeNotice(null);
      return;
    }
    const nextGuideId = inheritedCategory?.effectiveGuideId ?? null;
    const nextGuideName = inheritedCategory?.effectiveGuideName ?? null;
    const prev = prevInheritedRef.current;
    if (prev && prev.categoryId !== primaryCategoryId && prev.guideId !== nextGuideId) {
      if (prev.guideName || nextGuideName) {
        setCategoryChangeNotice(
          `Category guide changed: ${prev.guideName ?? 'None'} → ${nextGuideName ?? 'None'}`,
        );
      } else {
        setCategoryChangeNotice(null);
      }
    }
    prevInheritedRef.current = {
      categoryId: primaryCategoryId,
      guideId: nextGuideId,
      guideName: nextGuideName,
    };
  }, [inheritedCategory, loading, primaryCategoryId, value.mode]);

  const liveMatch = useMemo(() => {
    if (!effectiveGuideId) return null;
    const detail = guideDetails[effectiveGuideId];
    const version = detail?.currentPublishedVersion ?? detail?.draftVersion ?? null;
    if (!detail || !version) return null;
    const hasPerSize = version.content.sections.some((s) => s.mode === 'PER_SIZE');
    if (!hasPerSize) return null;
    const axis = detectSizeOptionAxis(
      optionAxes.map((a) => ({ id: a.id, code: a.name, name: a.name, values: a.values })),
    );
    if (!axis || axis.values.length === 0) return null;
    const result = matchProductOptionsToGuide(version.content.sections, axis.values);
    return {
      axisName: axis.name,
      total: axis.values.length,
      matched: result.matchedCount,
      missing: result.missingLabels,
      ambiguous: result.ambiguousLabels,
      isDraftOnly: !detail.currentPublishedVersion,
    };
  }, [effectiveGuideId, guideDetails, optionAxes]);

  async function openPreview() {
    if (!effectiveGuideId) return;
    const cached = guideDetails[effectiveGuideId];
    if (cached) {
      setPreviewDetail(cached);
      setPreviewOpen(true);
      return;
    }
    try {
      const detail = await fetchGuideDetailV2(effectiveGuideId);
      setGuideDetails((prev) => ({ ...prev, [effectiveGuideId]: detail }));
      setPreviewDetail(detail);
      setPreviewOpen(true);
    } catch {
      // Ignore transient preview error
    }
  }

  const previewVersion =
    previewDetail?.currentPublishedVersion ?? previewDetail?.draftVersion ?? null;

  return (
    <Card className="border-border shadow-2xs">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Ruler className="size-4 text-primary" aria-hidden="true" />
            <CardTitle className="text-sm font-semibold">Size &amp; Fit Guide</CardTitle>
          </div>
          <Link
            href="/sizing"
            target="_blank"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
          >
            Manage <ExternalLink className="size-2.5" />
          </Link>
        </div>
        <CardDescription className="text-xs">
          Inherit from your category, pick a specific guide, or hide for non-sized items.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="creator-sg-select" className="text-xs font-medium">
            Customer guide
          </Label>
          <NativeSelect
            id="creator-sg-select"
            disabled={loading}
            value={value.mode === 'CUSTOM' ? value.guideId : value.mode}
            onChange={(event) => {
              const selected = event.target.value;
              if (selected === 'INHERIT' || selected === 'NONE') {
                onChange({ ...value, mode: selected, guideId: '' });
              } else {
                onChange({ ...value, mode: 'CUSTOM', guideId: selected });
              }
            }}
            className="text-xs"
          >
            <option value="INHERIT">
              {loading
                ? 'Loading guides…'
                : inheritedCategory?.effectiveGuideName
                  ? `Inherit: ${inheritedCategory.effectiveGuideName}`
                  : 'Inherit from primary category (none set)'}
            </option>
            {guides.map((guide) => (
              <option key={guide.id} value={guide.id}>
                Use: {guide.name}
                {guide.publicationState === 'DRAFT' ? ' (Draft)' : ''}
              </option>
            ))}
            <option value="NONE">No size guide (hide on storefront)</option>
          </NativeSelect>

          <p className="text-[11px] leading-4 text-muted-foreground">
            {value.mode === 'NONE'
              ? 'No Size & Fit Guide will appear for this product.'
              : value.mode === 'CUSTOM' && effectiveGuideName
                ? `Directly assigned: ${effectiveGuideName}.`
                : inheritedCategory?.effectiveGuideName
                  ? inheritedCategory.inheritedFromCategoryName
                    ? `Inherited from parent category "${inheritedCategory.inheritedFromCategoryName}".`
                    : `Default guide for "${inheritedCategory.name}".`
                  : inheritedCategory?.expectsSizeGuide
                    ? `Heads up: "${inheritedCategory.name}" expects a size guide, but none is set yet.`
                    : 'Choose a guide anytime, or leave empty for non-sized items.'}
          </p>

          {categoryChangeNotice ? (
            <p
              role="status"
              className="flex items-start gap-1.5 rounded-md border border-warning/40 bg-warning/10 px-2.5 py-2 text-[11px] text-warning"
            >
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>
                {categoryChangeNotice}
                {liveMatch ? ` (${liveMatch.matched}/${liveMatch.total} sizes match)` : ''}.
              </span>
            </p>
          ) : null}

          {liveMatch ? (
            liveMatch.ambiguous.length > 0 ? (
              <p className="flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-2 text-[11px] text-destructive">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
                <span>
                  {liveMatch.axisName}: matches multiple rows ({liveMatch.ambiguous.join(', ')}).
                </span>
              </p>
            ) : liveMatch.missing.length > 0 ? (
              <p className="flex items-start gap-1.5 rounded-md border border-warning/40 bg-warning/10 px-2.5 py-2 text-[11px] text-warning">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
                <span>
                  {liveMatch.matched}/{liveMatch.total} match — missing: {liveMatch.missing.join(', ')}
                </span>
              </p>
            ) : (
              <p className="flex items-center gap-1.5 text-[11px] text-success">
                <CheckCircle2 className="size-3.5 shrink-0" />
                <span>
                  All {liveMatch.total} {liveMatch.axisName.toLowerCase()} values match
                  {liveMatch.isDraftOnly ? ' (guide is still draft)' : ''}.
                </span>
              </p>
            )
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2">
          {effectiveGuideId ? (
            <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={() => void openPreview()}>
              <Eye className="size-3.5" /> Preview
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 text-xs"
            render={<Link href="/sizing/new" target="_blank" />}
          >
            <Plus className="size-3.5" /> New guide
          </Button>
        </div>

        <div className="space-y-2.5 border-t border-border pt-3">
          <div className="space-y-1">
            <Label htmlFor="creator-fit-badge" className="inline-flex items-center gap-1.5 text-xs font-medium">
              <span>
                Fit badge <span className="font-normal text-muted-foreground">(optional)</span>
              </span>
              <SizingHelpTooltip
                label="About fit badge"
                content="Shown above the size guide on the Storefront (e.g. 'Runs small', 'True to size', or 'Runs large')."
              />
            </Label>
            <NativeSelect
              id="creator-fit-badge"
              value={value.fitFeedback}
              onChange={(event) =>
                onChange({ ...value, fitFeedback: event.target.value as ProductFitFeedback | '' })
              }
              className="text-xs"
            >
              <option value="">Not specified</option>
              <option value="RUNS_SMALL">Runs small</option>
              <option value="TRUE_TO_SIZE">True to size</option>
              <option value="RUNS_LARGE">Runs large</option>
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label htmlFor="creator-model-note" className="inline-flex items-center gap-1.5 text-xs font-medium">
              <span>
                Model note <span className="font-normal text-muted-foreground">(optional)</span>
              </span>
              <SizingHelpTooltip
                label="Example model note"
                content={`Example: "Model is 5'5\\", wearing size S."`}
              />
            </Label>
            <Input
              id="creator-model-note"
              value={value.modelNote}
              onChange={(event) => onChange({ ...value, modelNote: event.target.value })}
              placeholder={'e.g. Model is 5\'5", wearing size S'}
              className="h-9 text-xs"
            />
          </div>
        </div>
      </CardContent>

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Customer preview</DialogTitle>
            <DialogDescription>
              Exact preview shown to shoppers on the storefront.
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
    </Card>
  );
}
