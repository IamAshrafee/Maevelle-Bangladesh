'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  History,
  Loader2,
  Lock,
  PenLine,
  Plus,
  RotateCcw,
  Save,
  Send,
} from 'lucide-react';
import { useAdminContext } from '@/components/admin-capabilities';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { EmailPreviewFrame } from './email-preview-frame';
import {
  EMAIL_COPY_LIMITS,
  classifyEmailTemplate,
  hasTemplateCopyChanges,
  validateTemplateCopyDraft,
  type EmailTemplateCopyDraft,
} from './email-template-meta';
import {
  eventDisplayLabels,
  fetchEmailApi,
  formatDateTime,
  type EmailDiagnosticsDto,
  type EmailPreviewResponse,
} from './email-types';

type VersionRecord = EmailTemplateCopyDraft & {
  id: string;
  version: number;
  status: 'DRAFT' | 'PUBLISHED' | 'SUPERSEDED';
  created_at: string;
};

type VersionList = {
  defaultCopy: EmailTemplateCopyDraft;
  versions: VersionRecord[];
  active: VersionRecord | null;
  pagination: { page: number; pageSize: number; totalItems: number };
};

export interface EmailTemplateEditorProps {
  readonly templateKey: string;
  readonly eventType: string;
  readonly diagnostic?: EmailDiagnosticsDto | undefined;
  readonly onPublished?: (() => void) | undefined;
  /** Optional controlled open state (used when launched from Preview dialog). */
  readonly open?: boolean | undefined;
  readonly onOpenChange?: ((open: boolean) => void) | undefined;
  /** Hide the built-in trigger button when opened programmatically. */
  readonly hideTrigger?: boolean | undefined;
}

export function EmailTemplateEditor({
  templateKey,
  eventType,
  diagnostic,
  onPublished,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  hideTrigger = false,
}: EmailTemplateEditorProps) {
  const context = useAdminContext();
  const meta = useMemo(() => classifyEmailTemplate(templateKey), [templateKey]);
  const canManage = meta.isProtected
    ? context.isOwner
    : context.isOwner || context.capabilities.includes('notifications.manage');
  const displayTitle = eventDisplayLabels[eventType] || templateKey;

  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;

  const [list, setList] = useState<VersionList>();
  const [loadingList, setLoadingList] = useState(false);
  const [copy, setCopy] = useState<EmailTemplateCopyDraft>();
  const [baselineCopy, setBaselineCopy] = useState<EmailTemplateCopyDraft>();
  const [selectedId, setSelectedId] = useState<string>();
  const [pendingVersionSwitch, setPendingVersionSwitch] = useState<{
    readonly target: VersionRecord | 'default' | 'close';
  } | null>(null);
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<EmailPreviewResponse>();
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [mobilePane, setMobilePane] = useState<'edit' | 'preview'>('edit');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const previewRequestId = useRef(0);
  const endpoint = `/admin/email/templates/${encodeURIComponent(templateKey)}/versions`;

  const selected =
    list?.versions.find((item) => item.id === selectedId) ??
    (list?.active?.id === selectedId ? list?.active : undefined);

  const isDirty = hasTemplateCopyChanges(copy, baselineCopy);
  const fieldErrors = useMemo(
    () => (copy ? validateTemplateCopyDraft(copy, meta) : {}),
    [copy, meta],
  );
  const hasValidationErrors = Object.keys(fieldErrors).length > 0;

  const fetchPreview = useCallback(
    async (versionId?: string) => {
      const reqId = ++previewRequestId.current;
      setPreviewLoading(true);
      setPreviewError('');
      try {
        const payload: Record<string, string> = {};
        if (meta.supportsOrderPreview) {
          payload.fixtureKey = 'multi-item';
        }
        if (versionId) {
          payload.previewVersionId = versionId;
        }
        const result = await fetchEmailApi<{ data: EmailPreviewResponse }>(
          `/admin/email/templates/${encodeURIComponent(eventType)}/preview`,
          { method: 'POST', body: JSON.stringify(payload) },
        );
        if (reqId === previewRequestId.current) {
          setPreview(result.data);
        }
      } catch (err) {
        if (reqId === previewRequestId.current) {
          setPreview(undefined);
          setPreviewError(err instanceof Error ? err.message : 'Could not render preview.');
        }
      } finally {
        if (reqId === previewRequestId.current) {
          setPreviewLoading(false);
        }
      }
    },
    [eventType, meta.supportsOrderPreview],
  );

  const loadVersions = useCallback(
    async (preferredId?: string, page = 1) => {
      setLoadingList(true);
      setError('');
      try {
        const result = await fetchEmailApi<{ data: VersionList }>(`${endpoint}?page=${page}`);
        setList(result.data);
        const next =
          (preferredId ? result.data.versions.find((item) => item.id === preferredId) : undefined) ??
          result.data.active;
        const nextCopy: EmailTemplateCopyDraft = next
          ? {
              subject: next.subject,
              heading: next.heading,
              message: next.message,
              cta: next.cta,
            }
          : result.data.defaultCopy;
        setSelectedId(next?.id);
        setCopy(nextCopy);
        setBaselineCopy(nextCopy);
        setPendingVersionSwitch(null);
        void fetchPreview(next?.id);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load template versions.');
      } finally {
        setLoadingList(false);
      }
    },
    [endpoint, fetchPreview],
  );

  const resetDialogState = useCallback(() => {
    previewRequestId.current += 1;
    setError('');
    setNotice('');
    setReason('');
    setPreviewError('');
    setPendingVersionSwitch(null);
    setMobilePane('edit');
  }, []);

  const applyOpenChange = useCallback(
    (next: boolean) => {
      if (isControlled) {
        controlledOnOpenChange?.(next);
      } else {
        setInternalOpen(next);
      }
    },
    [controlledOnOpenChange, isControlled],
  );

  const handleDialogOpenChange = useCallback(
    (next: boolean) => {
      if (!next && isDirty && !busy) {
        setPendingVersionSwitch({ target: 'close' });
        return;
      }
      if (!next) {
        resetDialogState();
      }
      applyOpenChange(next);
    },
    [applyOpenChange, busy, isDirty, resetDialogState],
  );

  useEffect(() => {
    if (open) {
      resetDialogState();
      void loadVersions();
    }
  }, [open, loadVersions, resetDialogState]);

  function applyVersionSelection(version?: VersionRecord) {
    const nextCopy = version
      ? {
          subject: version.subject,
          heading: version.heading,
          message: version.message,
          cta: version.cta,
        }
      : list?.defaultCopy;
    setSelectedId(version?.id);
    setCopy(nextCopy);
    setBaselineCopy(nextCopy);
    setReason('');
    setNotice('');
    setError('');
    setPendingVersionSwitch(null);
    void fetchPreview(version?.id);
  }

  function requestVersionSelection(target: VersionRecord | 'default') {
    if (busy) return;
    if (target === 'default' && !selectedId) return;
    if (target !== 'default' && selectedId === target.id) return;
    if (isDirty) {
      setPendingVersionSwitch({ target });
      return;
    }
    applyVersionSelection(target === 'default' ? undefined : target);
  }

  function confirmDiscard() {
    if (!pendingVersionSwitch) return;
    const target = pendingVersionSwitch.target;
    setPendingVersionSwitch(null);
    if (target === 'close') {
      resetDialogState();
      applyOpenChange(false);
    } else {
      applyVersionSelection(target === 'default' ? undefined : target);
    }
  }

  function changeField(field: keyof EmailTemplateCopyDraft, value: string) {
    setCopy((previous) => (previous ? { ...previous, [field]: value } : previous));
    setNotice('');
  }

  function insertOrderNumberVariable() {
    if (!copy) return;
    if (copy.subject.includes('{{orderNumber}}')) return;
    const trimmed = copy.subject.trimEnd();
    const nextSubject = trimmed ? `${trimmed} {{orderNumber}}` : '{{orderNumber}}';
    changeField('subject', nextSubject.slice(0, EMAIL_COPY_LIMITS.subject));
  }

  async function runAction(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The action could not be completed.');
    } finally {
      setBusy(false);
    }
  }

  const editableFields = (['subject', 'heading', 'message', 'cta'] as const).filter(
    (field) =>
      (field !== 'cta' || meta.supportsCustomCta) &&
      (field !== 'subject' || meta.supportsCustomSubject),
  );

  const formContent = (
    <div className="space-y-5">
      {/* Unsaved-changes inline confirmation bar */}
      {pendingVersionSwitch ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning"
        >
          <span className="font-medium">
            You have unsaved edits. Discard them to{' '}
            {pendingVersionSwitch.target === 'close' ? 'close the editor' : 'switch versions'}?
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={() => setPendingVersionSwitch(null)}
            >
              Keep editing
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              className="h-7 text-xs"
              onClick={confirmDiscard}
            >
              Discard changes
            </Button>
          </div>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="flex-1 space-y-2">
            <p>{error}</p>
            {!list ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => void loadVersions()}
              >
                Retry
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {notice ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-success/35 bg-success/10 p-3 text-xs font-medium text-success"
        >
          <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      ) : null}

      {loadingList && !list ? (
        <div className="flex h-64 items-center justify-center text-xs text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin text-primary" aria-hidden="true" />
          Loading template versions…
        </div>
      ) : list && copy ? (
        <>
          {/* Version Selector */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <History className="size-3.5 text-muted-foreground" aria-hidden="true" />
                <span>Versions</span>
              </div>
              <span className="text-[11px] text-muted-foreground">
                Live:{' '}
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {list.active ? `v${list.active.version}` : 'Built-in v1'}
                </span>
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => requestVersionSelection('default')}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors',
                  !selectedId
                    ? 'border-primary bg-primary-subtle text-primary-hover dark:text-primary font-semibold'
                    : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground',
                )}
              >
                <span>Built-in v1</span>
                {!list.active ? (
                  <span className="size-1.5 rounded-full bg-success" aria-label="Active" />
                ) : null}
              </button>

              {list.versions.map((version) => {
                const isSelected = selectedId === version.id;
                const statusClass =
                  version.status === 'PUBLISHED'
                    ? 'bg-success'
                    : version.status === 'DRAFT'
                      ? 'bg-warning'
                      : 'bg-muted-foreground/50';
                return (
                  <button
                    type="button"
                    key={version.id}
                    disabled={busy}
                    title={`${version.status} · Created ${formatDateTime(version.created_at)}`}
                    onClick={() => requestVersionSelection(version)}
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors',
                      isSelected
                        ? 'border-primary bg-primary-subtle text-primary-hover dark:text-primary font-semibold'
                        : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground',
                    )}
                  >
                    <span className={cn('size-1.5 rounded-full', statusClass)} aria-hidden="true" />
                    <span className="font-mono tabular-nums">v{version.version}</span>
                    <span className="capitalize text-[11px] opacity-80">
                      {version.status === 'PUBLISHED' ? 'Live' : version.status.toLowerCase()}
                    </span>
                  </button>
                );
              })}
            </div>

            {selected ? (
              <p className="text-[11px] text-muted-foreground">
                Viewing{' '}
                <span className="font-mono font-medium text-foreground tabular-nums">
                  v{selected.version}
                </span>{' '}
                · Saved {formatDateTime(selected.created_at)}
              </p>
            ) : null}

            {list.pagination.totalItems > list.pagination.pageSize ? (
              <div className="flex items-center gap-2 pt-1 text-xs">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  disabled={busy || list.pagination.page <= 1}
                  onClick={() => void loadVersions(undefined, list.pagination.page - 1)}
                >
                  Previous
                </Button>
                <span className="font-mono text-muted-foreground tabular-nums">
                  {list.pagination.page} /{' '}
                  {Math.ceil(list.pagination.totalItems / list.pagination.pageSize)}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  disabled={
                    busy ||
                    list.pagination.page * list.pagination.pageSize >= list.pagination.totalItems
                  }
                  onClick={() => void loadVersions(undefined, list.pagination.page + 1)}
                >
                  Next
                </Button>
              </div>
            ) : null}
          </div>

          {/* Read-only or protected info */}
          <div className="rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground">
            {meta.isProtected ? (
              <div className="flex items-start gap-2">
                <Lock className="mt-0.5 size-3.5 shrink-0 text-foreground/70" aria-hidden="true" />
                <span>
                  Protected template — links, verification codes, event details, and safety notices
                  stay locked in the layout.
                  {!canManage ? ' Only owners can edit or publish this template.' : ''}
                </span>
              </div>
            ) : (
              <span>
                Edit copy below, save a draft, verify the live preview, and publish when ready.
                Already-queued emails keep their original version.
              </span>
            )}
          </div>

          {/* Copy Fields */}
          <div className="space-y-4">
            {editableFields.map((field) => {
              const limit = EMAIL_COPY_LIMITS[field];
              const fieldLabel =
                field === 'cta' ? 'Button text' : field[0]!.toUpperCase() + field.slice(1);
              const fieldError = fieldErrors[field];
              const fieldId = `template-${templateKey}-${field}`;

              return (
                <div key={field} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor={fieldId} className="text-xs font-medium">
                      {fieldLabel}
                    </Label>
                    <div className="flex items-center gap-2">
                      {field === 'subject' && meta.supportsOrderNumberVariable && canManage ? (
                        <button
                          type="button"
                          onClick={insertOrderNumberVariable}
                          disabled={busy || copy.subject.includes('{{orderNumber}}')}
                          className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-45"
                        >
                          <Plus className="size-2.5" aria-hidden="true" />
                          {'{{orderNumber}}'}
                        </button>
                      ) : null}
                      <span
                        className={cn(
                          'font-mono text-[10px] tabular-nums',
                          copy[field].length > limit ? 'text-destructive' : 'text-muted-foreground',
                        )}
                      >
                        {copy[field].length} / {limit}
                      </span>
                    </div>
                  </div>

                  {field === 'message' ? (
                    <Textarea
                      id={fieldId}
                      value={copy[field]}
                      onChange={(e) => changeField(field, e.target.value)}
                      maxLength={limit}
                      rows={4}
                      disabled={!canManage || busy}
                      className={cn(
                        'bg-card text-sm',
                        fieldError && 'border-destructive focus-visible:ring-destructive/20',
                      )}
                    />
                  ) : (
                    <Input
                      id={fieldId}
                      value={copy[field]}
                      onChange={(e) => changeField(field, e.target.value)}
                      maxLength={limit}
                      disabled={!canManage || busy}
                      className={cn(
                        'bg-card text-sm',
                        fieldError && 'border-destructive focus-visible:ring-destructive/20',
                      )}
                    />
                  )}

                  {fieldError ? (
                    <p className="text-[11px] text-destructive">{fieldError}</p>
                  ) : null}
                </div>
              );
            })}
          </div>

          {/* Save Draft Bar */}
          {canManage ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
              <div className="flex items-center gap-2 text-xs">
                {isDirty ? (
                  <Badge
                    variant="outline"
                    className="border-warning/40 bg-warning/10 text-warning text-[10px]"
                  >
                    Unsaved changes
                  </Badge>
                ) : (
                  <span className="text-muted-foreground">No unsaved changes</span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {isDirty ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      if (baselineCopy) setCopy(baselineCopy);
                      setError('');
                    }}
                  >
                    <RotateCcw className="mr-1.5 size-3.5" aria-hidden="true" />
                    Revert
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  disabled={busy || hasValidationErrors || !isDirty}
                  onClick={() =>
                    void runAction(async () => {
                      const result = await fetchEmailApi<{ data: { id: string; version: number } }>(
                        endpoint,
                        { method: 'POST', body: JSON.stringify(copy) },
                      );
                      await loadVersions(result.data.id);
                      setNotice(
                        `Draft v${result.data.version} saved and loaded into the preview.`,
                      );
                    })
                  }
                >
                  <Save className="mr-1.5 size-3.5" aria-hidden="true" />
                  Save new draft
                </Button>
              </div>
            </div>
          ) : null}

          {/* Publish / Restore Section */}
          {canManage && selected && selected.status !== 'PUBLISHED' ? (
            <div className="space-y-2.5 rounded-lg border border-border bg-muted/20 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <Label
                  htmlFor={`template-publish-reason-${templateKey}`}
                  className="text-xs font-semibold"
                >
                  {selected.status === 'SUPERSEDED'
                    ? `Restore v${selected.version} as live`
                    : `Publish draft v${selected.version}`}
                </Label>
                <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                  {reason.trim().length} / {EMAIL_COPY_LIMITS.publishReasonMax}
                </span>
              </div>
              <Input
                id={`template-publish-reason-${templateKey}`}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={EMAIL_COPY_LIMITS.publishReasonMax}
                placeholder="Reason for audit log (e.g. Refine order confirmation tone)"
                className="bg-card text-xs"
                disabled={busy || isDirty}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-muted-foreground">
                  {isDirty
                    ? 'Save your edits as a new draft before publishing.'
                    : 'Applies to future emails only; queued messages stay unchanged.'}
                </p>
                <Button
                  type="button"
                  size="sm"
                  disabled={
                    busy ||
                    isDirty ||
                    reason.trim().length < EMAIL_COPY_LIMITS.publishReasonMin
                  }
                  onClick={() =>
                    void runAction(async () => {
                      await fetchEmailApi(`${endpoint}/${selected.id}/publish`, {
                        method: 'POST',
                        body: JSON.stringify({ reason: reason.trim() }),
                      });
                      await loadVersions(selected.id);
                      setReason('');
                      setNotice(`Version v${selected.version} is now live.`);
                      onPublished?.();
                    })
                  }
                >
                  <Send className="mr-1.5 size-3.5" aria-hidden="true" />
                  {selected.status === 'SUPERSEDED' ? 'Restore version' : 'Publish version'}
                </Button>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );

  const previewContent = (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">
          {selected ? (
            <>
              Previewing saved{' '}
              <span className="font-mono font-semibold text-foreground tabular-nums">
                v{selected.version}
              </span>
            </>
          ) : (
            'Previewing built-in v1'
          )}
          {isDirty ? (
            <span className="ml-1.5 text-warning">· Save draft to update preview</span>
          ) : null}
        </p>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 text-xs"
          disabled={previewLoading}
          onClick={() => void fetchPreview(selected?.id)}
        >
          Refresh preview
        </Button>
      </div>

      {previewError ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-xs text-destructive">
          <p className="font-semibold">Preview failed</p>
          <p className="mt-1">{previewError}</p>
        </div>
      ) : null}

      {previewLoading ? (
        <div className="flex h-[460px] items-center justify-center rounded-xl border border-border bg-muted/20 text-xs text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin text-primary" aria-hidden="true" />
          Rendering email preview…
        </div>
      ) : preview ? (
        <EmailPreviewFrame
          subject={preview.subject}
          html={preview.html}
          text={preview.text}
          from={diagnostic?.from}
          replyTo={diagnostic?.replyTo}
          templateKey={preview.templateKey}
          templateVersion={preview.templateVersion}
          qa={preview.qa}
          isSampleFixture={preview.isSampleFixture}
          fixtureName={preview.fixtureKey}
          showBanner={false}
        />
      ) : null}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      {!hideTrigger ? (
        <DialogTrigger
          render={
            <Button size="sm" variant="secondary" className="h-8 text-xs font-medium" />
          }
        >
          {canManage ? (
            <>
              <PenLine className="mr-1.5 size-3.5" aria-hidden="true" />
              Edit
            </>
          ) : (
            <>
              <Eye className="mr-1.5 size-3.5" aria-hidden="true" />
              Versions
            </>
          )}
        </DialogTrigger>
      ) : null}
      <DialogContent className="flex max-h-[94dvh] w-[calc(100vw-1rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-6xl">
        <DialogHeader className="shrink-0 border-b border-border bg-muted/20 px-4 py-3.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-2 pr-8">
            <DialogTitle className="text-base sm:text-lg">{displayTitle}</DialogTitle>
            <Badge variant="outline" className="font-mono text-[10px]">
              {templateKey}
            </Badge>
            {meta.isProtected ? (
              <Badge variant="secondary" className="text-[10px]">
                <Lock className="mr-1 size-3" aria-hidden="true" />
                {canManage ? 'Owner edit' : 'Read-only'}
              </Badge>
            ) : null}
          </div>
          <DialogDescription className="text-xs">
            Manage wording versions, inspect light/dark and mobile rendering, and publish updates
            safely.
          </DialogDescription>
        </DialogHeader>

        {/* Mobile / Tablet Tab Switcher */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="lg:hidden">
            <Tabs
              value={mobilePane}
              onValueChange={(value) => setMobilePane(value as 'edit' | 'preview')}
            >
              <TabsList className="mb-4 grid w-full grid-cols-2">
                <TabsTrigger value="edit">Edit &amp; Versions</TabsTrigger>
                <TabsTrigger value="preview">Live Preview</TabsTrigger>
              </TabsList>
              <TabsContent value="edit">{formContent}</TabsContent>
              <TabsContent value="preview">{previewContent}</TabsContent>
            </Tabs>
          </div>

          {/* Desktop Split Workspace */}
          <div className="hidden gap-6 lg:grid lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.15fr)] lg:items-start">
            <div className="min-w-0">{formContent}</div>
            <div className="min-w-0 lg:sticky lg:top-0">{previewContent}</div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
