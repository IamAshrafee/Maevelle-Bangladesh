'use client';

import {
  Archive,
  ArrowLeft,
  Copy,
  Eye,
  FileText,
  History,
  ImagePlus,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  formatSizeGuideAsText,
  type GuideSection,
  type MeasurementBasis,
  type SizeGuideArchiveImpactDto,
  type SizeGuideContent,
  type SizeGuideDetailV2Dto,
  type SizeGuidePublishPreviewV2Dto,
  type SizeGuideUsageDto,
  type SizeGuideVersionDetailDto,
  type SizingUnit,
} from '@maevelle/contracts/sizing';

import { useAdminCapability } from '@/components/admin-capabilities';
import { AssetPickerDialog } from '@/components/media/asset-picker-dialog';
import { Badge } from '@/components/ui/badge';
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
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { AdminPage, ErrorState, PagePanel } from '@/components/ui/page-shell';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import {
  archiveGuideV2,
  discardGuideDraftV2,
  duplicateGuideV2,
  fetchGuideArchiveImpactV2,
  fetchGuideDetailV2,
  fetchGuidePublishPreviewV2,
  fetchGuideUsageV2,
  fetchGuideVersionV2,
  publishGuideV2,
  restoreGuideV2,
  restoreGuideVersionAsDraftV2,
  updateGuideV2,
} from '@/lib/sizing/v2-api';
import { GuideCustomerPreviewV2 } from './guide-customer-preview';
import { SectionMatrixEditor } from './section-matrix-editor';
import { SizingHelpTooltip, SizingHowToButton } from './sizing-help';

export function GuideEditorV2() {
  const params = useParams();
  const router = useRouter();
  const guideId = String(params?.guideId ?? '');
  const canManage =
    useAdminCapability('sizing.guides.manage') || useAdminCapability('sizing.manage');
  const canPublish =
    useAdminCapability('sizing.guides.publish') || useAdminCapability('sizing.manage');

  const [guide, setGuide] = useState<SizeGuideDetailV2Dto | null>(null);
  const [usage, setUsage] = useState<SizeGuideUsageDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Editable working state
  const [name, setName] = useState('');
  const [basis, setBasis] = useState<MeasurementBasis>('GARMENT');
  const [defaultUnit, setDefaultUnit] = useState<SizingUnit>('inch');
  const [fitNotes, setFitNotes] = useState('');
  const [instructions, setInstructions] = useState('');
  const [diagramMediaId, setDiagramMediaId] = useState('');
  const [content, setContent] = useState<SizeGuideContent>({ sections: [] });
  const [activeSectionId, setActiveSectionId] = useState('');
  const [hasCellErrors, setHasCellErrors] = useState(false);
  const [removedSectionUndo, setRemovedSectionUndo] = useState<GuideSection | null>(null);
  const [historyPreview, setHistoryPreview] = useState<SizeGuideVersionDetailDto | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error' | 'conflict'>(
    'idle',
  );
  const [feedback, setFeedback] = useState<{ message: string; tone: 'success' | 'danger' | 'warning' } | null>(
    null,
  );

  // Dialogs
  const [showPreview, setShowPreview] = useState(false);
  const [diagramPickerOpen, setDiagramPickerOpen] = useState(false);
  const [showManualDiagramId, setShowManualDiagramId] = useState(false);
  const [publishPreview, setPublishPreview] = useState<SizeGuidePublishPreviewV2Dto | null>(null);
  const [archiveImpact, setArchiveImpact] = useState<SizeGuideArchiveImpactDto | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [activeTab, setActiveTab] = useState('chart');

  const versionsRef = useRef<{ head: number; draftLock?: number }>({ head: 1 });

  const hydrateFromDetail = useCallback((detail: SizeGuideDetailV2Dto) => {
    setGuide(detail);
    setName(detail.name);
    setBasis(detail.measurementBasis);
    setDefaultUnit(detail.defaultUnit);
    const activeVersion = detail.draftVersion ?? detail.currentPublishedVersion;
    setFitNotes(activeVersion?.fitNotes ?? '');
    setInstructions(activeVersion?.instructions ?? '');
    setDiagramMediaId(detail.diagramMediaId ?? '');
    const nextContent = activeVersion?.content ?? { sections: [] };
    setContent(nextContent);
    setActiveSectionId((prev) =>
      prev && nextContent.sections.some((s) => s.id === prev)
        ? prev
        : (nextContent.sections[0]?.id ?? ''),
    );
    versionsRef.current = {
      head: detail.version,
      ...(detail.draftVersion ? { draftLock: detail.draftVersion.lockVersion } : {}),
    };
    setDirty(false);
    setSaveState('idle');
  }, []);

  const load = useCallback(async () => {
    if (!guideId) return;
    setLoading(true);
    setLoadError('');
    try {
      const [detail, usageData] = await Promise.all([
        fetchGuideDetailV2(guideId),
        fetchGuideUsageV2(guideId),
      ]);
      hydrateFromDetail(detail);
      setUsage(usageData);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load size guide.');
    } finally {
      setLoading(false);
    }
  }, [guideId, hydrateFromDetail]);

  useEffect(() => {
    void load();
  }, [load]);

  const persistChanges = useCallback(async (): Promise<SizeGuideDetailV2Dto | null> => {
    if (!guide || !canManage || guide.status !== 'ACTIVE') return null;
    setSaveState('saving');
    try {
      const updated = await updateGuideV2(guide.id, {
        name: name.trim() || guide.name,
        measurementBasis: basis,
        defaultUnit,
        diagramMediaId: diagramMediaId.trim() || null,
        fitNotes: fitNotes.trim() || null,
        instructions: instructions.trim() || null,
        content,
        expectedHeadVersion: versionsRef.current.head,
        ...(versionsRef.current.draftLock !== undefined
          ? { expectedDraftLockVersion: versionsRef.current.draftLock }
          : {}),
      });
      setGuide(updated);
      versionsRef.current = {
        head: updated.version,
        ...(updated.draftVersion ? { draftLock: updated.draftVersion.lockVersion } : {}),
      };
      setDirty(false);
      setSaveState('saved');
      return updated;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Save failed.';
      if (msg.toLowerCase().includes('another tab') || msg.toLowerCase().includes('reload')) {
        setSaveState('conflict');
        setFeedback({ message: msg, tone: 'warning' });
      } else {
        setSaveState('error');
        setFeedback({ message: msg, tone: 'danger' });
      }
      return null;
    }
  }, [basis, canManage, content, defaultUnit, diagramMediaId, fitNotes, guide, instructions, name]);

  // Debounced autosave (halts automatically on error/conflict to prevent retry storms)
  useEffect(() => {
    if (!dirty || !guide || !canManage || guide.status !== 'ACTIVE') return;
    if (saveState === 'conflict' || saveState === 'error' || saveState === 'saving') return;
    const timer = window.setTimeout(() => {
      void persistChanges();
    }, 800);
    return () => window.clearTimeout(timer);
  }, [dirty, guide, canManage, saveState, persistChanges]);

  // Warn before closing tab with unsaved changes
  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  function markDirty() {
    setDirty(true);
    setFeedback(null);
    if (saveState === 'saved' || saveState === 'error') setSaveState('idle');
  }

  function updateSection(updated: GuideSection) {
    setContent((prev) => ({
      sections: prev.sections.map((s) => (s.id === updated.id ? updated : s)),
    }));
    markDirty();
  }

  function addSection(mode: GuideSection['mode']) {
    const newSec: GuideSection = {
      id: crypto.randomUUID(),
      title: mode === 'FIXED' ? 'Dupatta / Accessory' : `Section ${content.sections.length + 1}`,
      mode,
      columns:
        mode === 'FIXED'
          ? [
              { id: crypto.randomUUID(), name: 'Length', type: 'MEASURE', unit: defaultUnit },
              { id: crypto.randomUUID(), name: 'Width', type: 'MEASURE', unit: defaultUnit },
            ]
          : [
              { id: crypto.randomUUID(), name: 'Bust', type: 'MEASURE', unit: defaultUnit },
              { id: crypto.randomUUID(), name: 'Length', type: 'MEASURE', unit: defaultUnit },
            ],
      rows:
        mode === 'FIXED'
          ? [{ id: crypto.randomUUID(), label: 'Standard', cells: {} }]
          : [
              { id: crypto.randomUUID(), label: 'S', cells: {} },
              { id: crypto.randomUUID(), label: 'M', cells: {} },
              { id: crypto.randomUUID(), label: 'L', cells: {} },
            ],
    };
    setContent((prev) => ({ sections: [...prev.sections, newSec] }));
    setActiveSectionId(newSec.id);
    markDirty();
  }

  function removeSection(sectionId: string) {
    const removed = content.sections.find((s) => s.id === sectionId) ?? null;
    if (removed) setRemovedSectionUndo(removed);
    const next = content.sections.filter((s) => s.id !== sectionId);
    setContent({ sections: next });
    if (activeSectionId === sectionId) setActiveSectionId(next[0]?.id ?? '');
    markDirty();
  }

  async function viewHistoryVersion(versionId: string) {
    if (!guide) return;
    setActionBusy(true);
    try {
      setHistoryPreview(await fetchGuideVersionV2(guide.id, versionId));
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Could not load historical version.',
        tone: 'danger',
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function restoreHistoryVersion(versionId: string, versionNumber: number) {
    if (!guide || !window.confirm(`Restore v${versionNumber} into a new working draft? Live customers won't see it until you publish.`))
      return;
    setActionBusy(true);
    try {
      hydrateFromDetail(await restoreGuideVersionAsDraftV2(guide.id, versionId));
      setHistoryPreview(null);
      setActiveTab('chart');
      setFeedback({
        message: `Restored v${versionNumber} as a working draft. Review and publish when ready.`,
        tone: 'success',
      });
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Could not restore version.',
        tone: 'danger',
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function openPublishReview() {
    if (!guide || !canPublish) return;
    if (hasCellErrors) {
      setFeedback({
        message: 'Fix the highlighted invalid cell values before reviewing publication.',
        tone: 'warning',
      });
      return;
    }
    setActionBusy(true);
    setFeedback(null);
    try {
      if (dirty) {
        const saved = await persistChanges();
        if (!saved) return;
      }
      const preview = await fetchGuidePublishPreviewV2(guide.id);
      setPublishPreview(preview);
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Could not prepare publish preview.',
        tone: 'danger',
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function confirmPublish() {
    if (!guide || !publishPreview) return;
    setActionBusy(true);
    try {
      const updated = await publishGuideV2(guide.id, publishPreview.draftLockVersion);
      hydrateFromDetail(updated);
      setPublishPreview(null);
      setFeedback({ message: 'Guide published live to your Storefront!', tone: 'success' });
      setUsage(await fetchGuideUsageV2(guide.id));
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Could not publish guide.',
        tone: 'danger',
      });
      setPublishPreview(null);
    } finally {
      setActionBusy(false);
    }
  }

  async function handleDiscardDraft() {
    if (!guide || !window.confirm('Discard all unpublished changes and revert to the live version?'))
      return;
    setActionBusy(true);
    try {
      hydrateFromDetail(await discardGuideDraftV2(guide.id));
      setFeedback({ message: 'Unpublished changes discarded.', tone: 'success' });
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Could not discard draft.',
        tone: 'danger',
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCopyText() {
    if (!guide) return;
    try {
      const text = formatSizeGuideAsText({
        name,
        measurementBasis: basis,
        defaultUnit,
        fitNotes,
        content,
      });
      await navigator.clipboard.writeText(text);
      setFeedback({ message: 'Formatted size chart copied for chat/sharing.', tone: 'success' });
    } catch {
      setFeedback({
        message: 'Could not access clipboard. Select and copy manually from Preview.',
        tone: 'danger',
      });
    }
  }

  async function handleDuplicate() {
    if (!guide) return;
    setActionBusy(true);
    try {
      const created = await duplicateGuideV2(guide.id);
      router.push(`/sizing/${created.id}`);
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Could not duplicate guide.',
        tone: 'danger',
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function confirmArchive() {
    if (!archiveImpact) return;
    setActionBusy(true);
    try {
      await archiveGuideV2(archiveImpact.guideId);
      setArchiveImpact(null);
      await load();
      setFeedback({ message: 'Guide archived.', tone: 'success' });
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Could not archive guide.',
        tone: 'danger',
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleRestore() {
    if (!guide) return;
    setActionBusy(true);
    try {
      await restoreGuideV2(guide.id);
      await load();
      setFeedback({ message: 'Guide restored.', tone: 'success' });
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Could not restore guide.',
        tone: 'danger',
      });
    } finally {
      setActionBusy(false);
    }
  }

  if (loading && !guide) {
    return (
      <AdminPage>
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-72 w-full rounded-xl" />
      </AdminPage>
    );
  }

  if (!guide) {
    return (
      <AdminPage>
        <ErrorState
          title="Could not load size guide"
          message={loadError || 'This size guide was not found.'}
          onRetry={() => void load()}
        />
      </AdminPage>
    );
  }

  const editable = canManage && guide.status === 'ACTIVE';
  const hasDraft = Boolean(guide.draftVersion) || dirty;
  const activeSection =
    content.sections.find((s) => s.id === activeSectionId) ?? content.sections[0] ?? null;

  return (
    <AdminPage>
      {/* Header */}
      <div className="space-y-3 border-b border-border pb-5">
        <Link
          href="/sizing"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          Back to Size Guides
        </Link>

        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-2xl font-bold tracking-tight text-foreground">
                {name || guide.name}
              </h1>
              {guide.status === 'ARCHIVED' ? (
                <Badge variant="secondary">Archived</Badge>
              ) : guide.publicationState === 'PUBLISHED' && !dirty ? (
                <Badge variant="secondary" className="bg-success/15 text-success">
                  Published
                </Badge>
              ) : guide.currentPublishedVersion ? (
                <Badge variant="secondary" className="bg-warning/15 text-warning">
                  Unpublished changes
                </Badge>
              ) : (
                <Badge variant="secondary">Draft</Badge>
              )}
              <span className="text-xs text-muted-foreground" role="status">
                {saveState === 'saving'
                  ? 'Saving…'
                  : saveState === 'saved'
                    ? 'All changes saved'
                    : saveState === 'conflict'
                      ? 'Conflict — reload needed'
                      : dirty
                        ? 'Unsaved changes…'
                        : ''}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              Used by{' '}
              <span className="font-mono font-medium text-foreground">
                {guide.directProductCount + guide.inheritedProductCount}
              </span>{' '}
              product{guide.directProductCount + guide.inheritedProductCount === 1 ? '' : 's'} ·{' '}
              <span className="font-mono font-medium text-foreground">{guide.categoryCount}</span>{' '}
              categor{guide.categoryCount === 1 ? 'y' : 'ies'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SizingHowToButton variant="ghost" />
            <Button variant="outline" size="sm" onClick={() => setShowPreview(true)}>
              <Eye className="size-3.5" /> Preview
            </Button>
            <Button variant="outline" size="sm" onClick={() => void handleCopyText()}>
              <FileText className="size-3.5" /> Copy text
            </Button>
            {canPublish && guide.status === 'ACTIVE' && hasDraft ? (
              <Button
                size="sm"
                disabled={actionBusy || saveState === 'conflict'}
                onClick={() => void openPublishReview()}
                className="bg-success text-success-foreground hover:bg-success/90"
              >
                {actionBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
                <span>Review &amp; Publish</span>
              </Button>
            ) : null}
            {canManage && guide.currentPublishedVersion && guide.draftVersion ? (
              <Button variant="ghost" size="sm" disabled={actionBusy} onClick={() => void handleDiscardDraft()}>
                Discard draft
              </Button>
            ) : null}
            {canManage ? (
              <Button variant="ghost" size="sm" disabled={actionBusy} onClick={() => void handleDuplicate()}>
                <Copy className="size-3.5" /> Duplicate
              </Button>
            ) : null}
            {canManage && guide.status === 'ACTIVE' ? (
              <Button
                variant="ghost"
                size="sm"
                className="text-destructive hover:bg-destructive/10"
                disabled={actionBusy}
                onClick={() => {
                  setActionBusy(true);
                  void fetchGuideArchiveImpactV2(guide.id)
                    .then(setArchiveImpact)
                    .catch((err) =>
                      setFeedback({
                        message:
                          err instanceof Error
                            ? err.message
                            : 'Could not inspect archive impact.',
                        tone: 'danger',
                      }),
                    )
                    .finally(() => setActionBusy(false));
                }}
              >
                <Archive className="size-3.5" /> Archive
              </Button>
            ) : canManage ? (
              <Button
                variant="outline"
                size="sm"
                className="text-success"
                disabled={actionBusy}
                onClick={() => void handleRestore()}
              >
                <RotateCcw className="size-3.5" /> Restore
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {feedback ? (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-sm ${
            feedback.tone === 'success'
              ? 'border-success/30 bg-success/10 text-success'
              : feedback.tone === 'warning'
                ? 'border-warning/40 bg-warning/10 text-warning'
                : 'border-destructive/30 bg-destructive/10 text-destructive'
          }`}
        >
          <span>{feedback.message}</span>
          {saveState === 'conflict' ? (
            <Button size="sm" variant="outline" onClick={() => void load()}>
              Reload latest
            </Button>
          ) : saveState === 'error' ? (
            <Button size="sm" variant="outline" onClick={() => void persistChanges()}>
              Retry save
            </Button>
          ) : null}
        </div>
      ) : null}

      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-5">
        <TabsList>
          <TabsTrigger value="chart" className="gap-1.5">
            <Layers className="size-3.5" /> Chart Editor
          </TabsTrigger>
          <TabsTrigger value="usage" className="gap-1.5">
            <Users className="size-3.5" /> Used By ({guide.categoryCount + guide.directProductCount + guide.inheritedProductCount})
          </TabsTrigger>
          <TabsTrigger value="history" className="gap-1.5">
            <History className="size-3.5" /> History ({guide.history.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="chart" className="space-y-5">
          {/* Guide basics */}
          <PagePanel className="grid gap-4 p-4 sm:grid-cols-[1fr_16rem_12rem]">
            <div className="space-y-1">
              <Label htmlFor="edit-guide-name" className="text-xs">
                Guide name
              </Label>
              <Input
                id="edit-guide-name"
                disabled={!editable}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  markDirty();
                }}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-guide-basis" className="inline-flex items-center gap-1.5 text-xs">
                <span>Measurements describe</span>
                <SizingHelpTooltip
                  label="About measurement basis"
                  content="Garment = flat item (e.g. Bust 38 in laid flat). Body = customer's own body. Product = scarf, chain, ring, or fabric dimensions."
                />
              </Label>
              <NativeSelect
                id="edit-guide-basis"
                disabled={!editable}
                value={basis}
                onChange={(e) => {
                  setBasis(e.target.value as MeasurementBasis);
                  markDirty();
                }}
              >
                <option value="GARMENT">Garment measurements</option>
                <option value="BODY">Body measurements</option>
                <option value="PRODUCT">Product dimensions</option>
              </NativeSelect>
            </div>
            <div className="space-y-1">
              <Label htmlFor="edit-guide-unit" className="inline-flex items-center gap-1.5 text-xs">
                <span>Default unit</span>
                <SizingHelpTooltip
                  label="About default unit"
                  content="Shoppers can toggle in ↔ cm for sections measured in inch or cm. Use mm (rings) or m (dupatta/fabric) to keep exact natural units."
                />
              </Label>
              <NativeSelect
                id="edit-guide-unit"
                disabled={!editable}
                value={defaultUnit}
                onChange={(e) => {
                  setDefaultUnit(e.target.value as SizingUnit);
                  markDirty();
                }}
              >
                <option value="inch">inch</option>
                <option value="cm">cm</option>
                <option value="mm">mm</option>
                <option value="m">m</option>
              </NativeSelect>
            </div>
          </PagePanel>

          {/* Section switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {content.sections.map((section) => {
                const active = activeSection?.id === section.id;
                return (
                  <div key={section.id} className="inline-flex items-center">
                    <button
                      type="button"
                      onClick={() => setActiveSectionId(section.id)}
                      className={`min-h-9 rounded-lg border px-3 text-xs font-medium transition-colors ${
                        active
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-card text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {section.title}
                      <span className="ml-1.5 opacity-75">
                        ({section.mode === 'FIXED' ? 'Fixed' : `${section.rows.length} sizes`})
                      </span>
                    </button>
                    {editable && content.sections.length > 1 && active ? (
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        className="ml-0.5 text-muted-foreground hover:text-destructive"
                        aria-label={`Remove ${section.title} section`}
                        onClick={() => removeSection(section.id)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    ) : null}
                  </div>
                );
              })}
            </div>

            {editable ? (
              <div className="flex items-center gap-1.5">
                <Button type="button" size="sm" variant="outline" onClick={() => addSection('PER_SIZE')}>
                  <Plus className="size-3.5" /> Size section
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => addSection('FIXED')}>
                  <Plus className="size-3.5" /> Fixed spec
                </Button>
              </div>
            ) : null}
          </div>

          {removedSectionUndo ? (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
              <span>Removed section &ldquo;{removedSectionUndo.title}&rdquo;.</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => {
                  setContent((prev) => ({ sections: [...prev.sections, removedSectionUndo] }));
                  setActiveSectionId(removedSectionUndo.id);
                  setRemovedSectionUndo(null);
                  markDirty();
                }}
              >
                Undo
              </Button>
            </div>
          ) : null}

          {activeSection ? (
            <SectionMatrixEditor
              key={activeSection.id}
              section={activeSection}
              defaultUnit={defaultUnit}
              editable={editable}
              onChange={updateSection}
              onHasErrorsChange={setHasCellErrors}
            />
          ) : (
            <PagePanel className="p-8 text-center text-sm text-muted-foreground">
              Add a chart section above to begin entering measurements.
            </PagePanel>
          )}

          {/* Fit notes & instructions */}
          <PagePanel className="grid gap-4 p-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="fit-notes" className="inline-flex items-center gap-1.5 text-xs">
                <span>
                  General fit note <span className="font-normal text-muted-foreground">(shown to customers)</span>
                </span>
                <SizingHelpTooltip
                  label="Example fit note"
                  content='Example: "True to size with a relaxed silhouette. If between sizes, size down for a closer fit."'
                />
              </Label>
              <Textarea
                id="fit-notes"
                rows={3}
                disabled={!editable}
                value={fitNotes}
                onChange={(e) => {
                  setFitNotes(e.target.value);
                  markDirty();
                }}
                placeholder="e.g. True to size. Relaxed silhouette. If between sizes, size down."
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="measure-instructions" className="inline-flex items-center gap-1.5 text-xs">
                <span>
                  Before measuring <span className="font-normal text-muted-foreground">(optional)</span>
                </span>
                <SizingHelpTooltip
                  label="Example measuring instruction"
                  content='Example: "Lay a similar garment flat on a table and measure edge to edge without stretching."'
                />
              </Label>
              <Textarea
                id="measure-instructions"
                rows={3}
                disabled={!editable}
                value={instructions}
                onChange={(e) => {
                  setInstructions(e.target.value);
                  markDirty();
                }}
                placeholder="e.g. Lay a similar garment flat and measure edge to edge."
              />
            </div>
            <div className="space-y-2 sm:col-span-2 border-t border-border pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <Label htmlFor="diagram-media-id" className="text-xs">
                    How-to-measure diagram{' '}
                    <span className="font-normal text-muted-foreground">(optional)</span>
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    Choose or upload a public image showing where each measurement is taken.
                  </p>
                </div>
                {editable ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setDiagramPickerOpen(true)}
                    >
                      <ImagePlus className="size-3.5" />
                      {diagramMediaId.trim() ? 'Change image' : 'Choose from Media Library'}
                    </Button>
                    {diagramMediaId.trim() ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:bg-destructive/10"
                        onClick={() => {
                          setDiagramMediaId('');
                          markDirty();
                        }}
                      >
                        Remove
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {diagramMediaId.trim() ? (
                <div className="flex flex-wrap items-center gap-4 rounded-lg border border-border bg-muted/20 p-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/media/public/${encodeURIComponent(diagramMediaId.trim())}?rendition=pdp`}
                    alt="Measurement diagram preview"
                    className="max-h-40 w-auto rounded object-contain"
                  />
                  <div className="space-y-1 text-xs text-muted-foreground">
                    <p className="font-medium text-foreground">Public diagram image attached</p>
                    <p className="font-mono text-[11px] break-all">{diagramMediaId.trim()}</p>
                  </div>
                </div>
              ) : null}

              {editable ? (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowManualDiagramId((prev) => !prev)}
                    className="text-[11px] font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground"
                  >
                    {showManualDiagramId
                      ? 'Hide manual asset ID'
                      : 'Or enter a Media asset ID manually'}
                  </button>
                  {showManualDiagramId ? (
                    <Input
                      id="diagram-media-id"
                      value={diagramMediaId}
                      onChange={(e) => {
                        setDiagramMediaId(e.target.value);
                        markDirty();
                      }}
                      placeholder="Optional public image asset UUID"
                      className="mt-1.5 max-w-md font-mono text-xs"
                    />
                  ) : null}
                </div>
              ) : null}
            </div>
          </PagePanel>
        </TabsContent>

        <TabsContent value="usage" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <PagePanel className="space-y-3 p-4">
              <h2 className="text-sm font-semibold">Category defaults ({usage?.categories.length ?? 0})</h2>
              {!usage || usage.categories.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No categories use this guide as their default.{' '}
                  <Link href="/sizing/category-defaults" className="text-primary underline">
                    Set category defaults
                  </Link>
                </p>
              ) : (
                <ul className="divide-y divide-border text-sm">
                  {usage.categories.map((c) => (
                    <li key={c.id} className="flex items-center justify-between py-2">
                      <span className="font-medium text-foreground">{c.path}</span>
                      <Badge variant="outline" className="text-[10px]">
                        {c.expectsSizeGuide ? 'Required' : 'Optional'}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </PagePanel>

            <PagePanel className="space-y-3 p-4">
              <h2 className="text-sm font-semibold">
                Products ({usage?.pagination.totalItems ?? 0})
              </h2>
              {!usage || usage.products.length === 0 ? (
                <p className="text-xs text-muted-foreground">No products currently use this guide.</p>
              ) : (
                <ul className="divide-y divide-border text-sm">
                  {usage.products.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2 py-2">
                      <Link href={`/products/${p.id}`} className="truncate font-medium hover:text-primary hover:underline">
                        {p.title}
                      </Link>
                      <Badge variant="secondary" className="shrink-0 text-[10px]">
                        {p.source === 'CUSTOM' ? 'Direct' : `From ${p.categoryName ?? 'category'}`}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </PagePanel>
          </div>
        </TabsContent>

        <TabsContent value="history">
          <PagePanel className="overflow-hidden p-0">
            <ul className="divide-y divide-border text-sm">
              {guide.history.map((ver) => (
                <li key={ver.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold tabular-nums">v{ver.versionNumber}</span>
                      <Badge variant={ver.status === 'PUBLISHED' ? 'secondary' : 'outline'} className="text-[10px]">
                        {ver.status === 'PUBLISHED' ? 'Published' : 'Working draft'}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {ver.sectionCount} section{ver.sectionCount === 1 ? '' : 's'} · {ver.rowCount} rows
                      {ver.publishedAt
                        ? ` · Published ${new Date(ver.publishedAt).toLocaleString()}`
                        : ` · Created ${new Date(ver.createdAt).toLocaleString()}`}
                      {ver.publishedByName ? ` by ${ver.publishedByName}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={actionBusy}
                      onClick={() => void viewHistoryVersion(ver.id)}
                    >
                      <Eye className="size-3.5" /> View
                    </Button>
                    {editable && ver.status === 'PUBLISHED' ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={actionBusy}
                        onClick={() => void restoreHistoryVersion(ver.id, ver.versionNumber)}
                      >
                        <RotateCcw className="size-3.5" /> Restore as draft
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </PagePanel>
        </TabsContent>
      </Tabs>

      {/* Media Library Picker for How-to-Measure Diagram */}
      <AssetPickerDialog
        open={diagramPickerOpen}
        onOpenChange={setDiagramPickerOpen}
        multiple={false}
        visibility="PUBLIC"
        assetType="IMAGE"
        targetLabel={name || guide.name}
        excludedAssetIds={diagramMediaId.trim() ? [diagramMediaId.trim()] : []}
        onSelect={(assets) => {
          const picked = assets[0];
          if (!picked) return;
          setDiagramMediaId(picked.id);
          setDiagramPickerOpen(false);
          markDirty();
        }}
      />

      {/* Historical version preview modal */}
      <Dialog open={Boolean(historyPreview)} onOpenChange={(open) => !open && setHistoryPreview(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Version v{historyPreview?.versionNumber} snapshot</DialogTitle>
            <DialogDescription>
              Read-only snapshot of this version. Restoring creates a fresh working draft without
              modifying history.
            </DialogDescription>
          </DialogHeader>
          {historyPreview ? (
            <GuideCustomerPreviewV2
              name={name}
              measurementBasis={basis}
              defaultUnit={defaultUnit}
              fitNotes={historyPreview.fitNotes}
              instructions={historyPreview.instructions}
              content={historyPreview.content}
            />
          ) : null}
          {editable && historyPreview?.status === 'PUBLISHED' ? (
            <DialogFooter>
              <Button variant="outline" onClick={() => setHistoryPreview(null)}>
                Close
              </Button>
              <Button
                disabled={actionBusy}
                onClick={() =>
                  void restoreHistoryVersion(historyPreview.id, historyPreview.versionNumber)
                }
              >
                <RotateCcw className="size-3.5" /> Restore as draft
              </Button>
            </DialogFooter>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Preview Dialog */}
      <Dialog open={showPreview} onOpenChange={setShowPreview}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Customer preview</DialogTitle>
            <DialogDescription>
              Exact preview of how shoppers will see this guide on the Storefront.
            </DialogDescription>
          </DialogHeader>
          <GuideCustomerPreviewV2
            name={name}
            measurementBasis={basis}
            defaultUnit={defaultUnit}
            diagramImageUrl={
              diagramMediaId.trim()
                ? `/api/media/public/${encodeURIComponent(diagramMediaId.trim())}?rendition=pdp`
                : null
            }
            fitNotes={fitNotes}
            instructions={instructions}
            content={content}
          />
        </DialogContent>
      </Dialog>

      {/* Publish Impact Dialog */}
      <Dialog open={Boolean(publishPreview)} onOpenChange={(open) => !open && setPublishPreview(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Review &amp; publish changes</DialogTitle>
            <DialogDescription>
              Shoppers keep seeing the live version until you confirm.
            </DialogDescription>
          </DialogHeader>
          {publishPreview ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  ['Products affected', publishPreview.affectedProducts],
                  ['Categories', publishPreview.affectedCategories],
                  ['Added rows', publishPreview.addedRows],
                  ['Removed rows', publishPreview.removedRows],
                ].map(([label, val]) => (
                  <div key={String(label)} className="rounded-lg border border-border p-3">
                    <p className="font-mono text-lg font-semibold tabular-nums">{val}</p>
                    <p className="text-xs text-muted-foreground">{label}</p>
                  </div>
                ))}
              </div>

              {publishPreview.validationErrors.length > 0 ? (
                <div className="space-y-1 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                  <p className="font-semibold">Fix these before publishing:</p>
                  <ul className="list-disc pl-4">
                    {publishPreview.validationErrors.map((err) => (
                      <li key={err}>{err}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {publishPreview.totalConflictProducts > 0 ? (
                <div className="space-y-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning">
                  <p className="font-semibold">
                    {publishPreview.totalConflictProducts} product
                    {publishPreview.totalConflictProducts === 1 ? '' : 's'} will have unmatched sizes:
                  </p>
                  <ul className="space-y-1">
                    {publishPreview.conflicts.slice(0, 8).map((c) => (
                      <li key={c.productId}>
                        <Link href={`/products/${c.productId}`} className="underline">
                          {c.productTitle}
                        </Link>
                        {c.missingSizes.length > 0 ? ` — missing: ${c.missingSizes.join(', ')}` : ''}
                        {c.ambiguousSizes.length > 0 ? ` — ambiguous: ${c.ambiguousSizes.join(', ')}` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPublishPreview(null)}>
              Keep editing
            </Button>
            <Button
              disabled={actionBusy || Boolean(publishPreview?.validationErrors.length)}
              onClick={() => void confirmPublish()}
              className="bg-success text-success-foreground hover:bg-success/90"
            >
              {actionBusy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              Publish live
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Archive Impact Dialog */}
      <Dialog open={Boolean(archiveImpact)} onOpenChange={(open) => !open && setArchiveImpact(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Archive &ldquo;{archiveImpact?.guideName}&rdquo;?</DialogTitle>
            <DialogDescription>
              Shoppers will stop seeing this guide immediately until it is restored.
            </DialogDescription>
          </DialogHeader>
          {archiveImpact ? (
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg border border-border p-3">
                <p className="font-mono text-lg font-semibold tabular-nums">{archiveImpact.categoryCount}</p>
                <p className="text-xs text-muted-foreground">Categories</p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="font-mono text-lg font-semibold tabular-nums">{archiveImpact.directProductCount}</p>
                <p className="text-xs text-muted-foreground">Direct</p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="font-mono text-lg font-semibold tabular-nums">{archiveImpact.inheritedProductCount}</p>
                <p className="text-xs text-muted-foreground">Inherited</p>
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setArchiveImpact(null)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={actionBusy} onClick={() => void confirmArchive()}>
              Archive guide
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminPage>
  );
}
