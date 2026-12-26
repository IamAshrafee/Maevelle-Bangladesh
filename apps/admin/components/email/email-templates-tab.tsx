'use client';

import { useMemo, useRef, useState } from 'react';
import { Eye, Loader2, Lock, PenLine, SearchX } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { SearchInput } from '@/components/ui/search-input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { EmailPreviewFrame } from './email-preview-frame';
import { EmailTemplateEditor } from './email-template-editor';
import { buildEmailPreviewRequest } from './email-preview-request';
import {
  EMAIL_TEMPLATE_CATEGORIES,
  classifyEmailTemplate,
  type EmailTemplateCategoryKey,
} from './email-template-meta';
import { emailSampleFixtures } from './email-sample-fixtures';
import {
  type EmailTemplateSummary,
  type EmailPolicyDto,
  type EmailPreviewResponse,
  type EmailDiagnosticsDto,
  templateKeyToEventMap,
  eventDisplayLabels,
  fetchEmailApi,
} from './email-types';

interface EmailTemplatesTabProps {
  readonly templates: readonly EmailTemplateSummary[];
  readonly policies: readonly EmailPolicyDto[];
  readonly diagnostic?: EmailDiagnosticsDto | undefined;
  readonly onTemplatesChanged?: (() => void) | undefined;
}

type CategoryFilter = 'all' | EmailTemplateCategoryKey;

export function EmailTemplatesTab({
  templates,
  policies,
  diagnostic,
  onTemplatesChanged,
}: EmailTemplatesTabProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');

  const [selectedTemplate, setSelectedTemplate] = useState<EmailTemplateSummary | null>(null);
  const [editorTemplate, setEditorTemplate] = useState<EmailTemplateSummary | null>(null);

  const [previewData, setPreviewData] = useState<EmailPreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [orderIdInput, setOrderIdInput] = useState('');
  const [activeFixtureKey, setActiveFixtureKey] = useState('multi-item');
  const [previewMode, setPreviewMode] = useState<'fixture' | 'order'>('fixture');
  const previewRequest = useRef(0);

  const policyMap = useMemo(
    () => new Map(policies.map((p) => [p.notification_type, p])),
    [policies],
  );

  const enrichedTemplates = useMemo(
    () =>
      templates.map((tpl) => {
        const eventType = templateKeyToEventMap[tpl.key];
        const meta = classifyEmailTemplate(tpl.key);
        const friendlyTitle = (eventType && eventDisplayLabels[eventType]) || tpl.key;
        const policy = eventType ? policyMap.get(eventType) : undefined;
        return { tpl, eventType, meta, friendlyTitle, policy };
      }),
    [templates, policyMap],
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryFilter, number> = {
      all: enrichedTemplates.length,
      orders: 0,
      'shopper-auth': 0,
      'staff-security': 0,
      reviews: 0,
    };
    for (const item of enrichedTemplates) {
      counts[item.meta.category] += 1;
    }
    return counts;
  }, [enrichedTemplates]);

  const filteredTemplates = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return enrichedTemplates.filter((item) => {
      if (categoryFilter !== 'all' && item.meta.category !== categoryFilter) return false;
      if (!needle) return true;
      return (
        item.friendlyTitle.toLowerCase().includes(needle) ||
        item.tpl.key.toLowerCase().includes(needle) ||
        item.tpl.description.toLowerCase().includes(needle) ||
        item.tpl.subject.toLowerCase().includes(needle)
      );
    });
  }, [enrichedTemplates, categoryFilter, searchQuery]);

  const groupedSections = useMemo(() => {
    return EMAIL_TEMPLATE_CATEGORIES.map((category) => ({
      category,
      items: filteredTemplates.filter((item) => item.meta.category === category.key),
    })).filter((group) => group.items.length > 0);
  }, [filteredTemplates]);

  const openPreview = async (
    template: EmailTemplateSummary,
    options?: {
      readonly mode?: 'fixture' | 'order';
      readonly orderId?: string;
      readonly fixtureKey?: string;
      readonly resetMode?: boolean;
    },
  ) => {
    const requestId = ++previewRequest.current;
    const meta = classifyEmailTemplate(template.key);
    const nextMode = options?.resetMode ? 'fixture' : (options?.mode ?? previewMode);
    const targetOrderId = options?.orderId !== undefined ? options.orderId : orderIdInput;
    const targetFixture = options?.fixtureKey !== undefined ? options.fixtureKey : activeFixtureKey;

    if (options?.resetMode) {
      setPreviewMode('fixture');
    }

    setSelectedTemplate(template);
    setPreviewLoading(true);
    setPreviewError('');

    const eventType = templateKeyToEventMap[template.key];
    try {
      if (!eventType) throw new Error('Preview is not available for this template.');
      const payload = meta.supportsOrderPreview
        ? buildEmailPreviewRequest(nextMode, targetOrderId, targetFixture)
        : {};
      const response = await fetchEmailApi<{ data: EmailPreviewResponse }>(
        `/admin/email/templates/${eventType}/preview`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
      if (requestId === previewRequest.current) setPreviewData(response.data);
    } catch (err) {
      if (requestId === previewRequest.current) {
        setPreviewData(null);
        setPreviewError(err instanceof Error ? err.message : 'Could not generate email preview.');
      }
    } finally {
      if (requestId === previewRequest.current) setPreviewLoading(false);
    }
  };

  const handleFixtureChange = (fixtureKey: string) => {
    setActiveFixtureKey(fixtureKey);
    setPreviewMode('fixture');
    if (selectedTemplate) {
      void openPreview(selectedTemplate, { mode: 'fixture', orderId: '', fixtureKey });
    }
  };

  const handleOrderPreviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderIdInput.trim() || !selectedTemplate) return;
    setPreviewMode('order');
    void openPreview(selectedTemplate, { mode: 'order', orderId: orderIdInput.trim() });
  };

  const selectedMeta = selectedTemplate ? classifyEmailTemplate(selectedTemplate.key) : null;
  const selectedEventType = selectedTemplate ? templateKeyToEventMap[selectedTemplate.key] : undefined;
  const editorEventType = editorTemplate ? templateKeyToEventMap[editorTemplate.key] : undefined;

  return (
    <div className="space-y-6">
      {/* Header & Discovery Toolbar */}
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-base sm:text-lg font-semibold tracking-tight text-foreground">
              Email Templates
            </h2>
            <p className="mt-0.5 max-w-2xl text-xs text-muted-foreground">
              Preview live storefront-styled emails with sample fixtures or real orders, and edit
              versioned wording with instant side-by-side QA.
            </p>
          </div>
          <div className="w-full sm:w-72">
            <SearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search templates…"
              label="Search email templates"
              shortcut="/"
            />
          </div>
        </div>

        {/* Category Filter Bar */}
        <div
          role="group"
          aria-label="Filter templates by category"
          className="flex flex-wrap items-center gap-1.5"
        >
          {(
            [
              { key: 'all', label: 'All templates' },
              ...EMAIL_TEMPLATE_CATEGORIES.map((c) => ({ key: c.key, label: c.shortLabel })),
            ] as const
          ).map((item) => {
            const active = categoryFilter === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                onClick={() => setCategoryFilter(item.key)}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors',
                  active
                    ? 'border-primary bg-primary-subtle text-primary-hover dark:text-primary font-semibold'
                    : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground',
                )}
              >
                <span>{item.label}</span>
                <span className="font-mono text-[10px] opacity-75 tabular-nums">
                  {categoryCounts[item.key]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Grouped Gallery or Empty State */}
      {groupedSections.length === 0 ? (
        <Empty className="border border-border bg-card py-12">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <SearchX className="size-4" aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No templates match</EmptyTitle>
            <EmptyDescription>
              Try a different search term or reset your category filter.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setSearchQuery('');
                setCategoryFilter('all');
              }}
            >
              Clear filters
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="space-y-8">
          {groupedSections.map(({ category, items }) => (
            <section key={category.key} className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-foreground">{category.label}</h3>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {items.length}
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground">{category.description}</p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {items.map(({ tpl, eventType, meta, friendlyTitle, policy }) => (
                  <Card
                    key={tpl.key}
                    className="group flex flex-col justify-between shadow-2xs transition-colors duration-150 hover:border-primary/45"
                  >
                    <CardHeader className="space-y-2 pb-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <CardTitle className="text-sm font-semibold text-foreground transition-colors group-hover:text-primary">
                            {friendlyTitle}
                          </CardTitle>
                          <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                            {tpl.key}
                          </p>
                        </div>
                        <Badge
                          variant="outline"
                          className="shrink-0 font-mono text-[10px] tabular-nums"
                        >
                          v{tpl.version}
                        </Badge>
                      </div>
                      <CardDescription className="line-clamp-2 text-xs leading-relaxed">
                        {tpl.description}
                      </CardDescription>
                    </CardHeader>

                    <CardContent className="space-y-3 pt-0">
                      {/* Subject preview line */}
                      <p
                        className="truncate rounded-md bg-muted/45 px-2.5 py-1.5 text-[11px] text-muted-foreground"
                        title={
                          tpl.key === 'staff-security-notice'
                            ? 'Subject depends on the account event'
                            : tpl.subject
                        }
                      >
                        <span className="font-medium text-foreground/80">Subject:</span>{' '}
                        {tpl.key === 'staff-security-notice'
                          ? 'Dynamic per security event'
                          : tpl.subject}
                      </p>

                      {/* Policy & Governance Chips */}
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        {policy ? (
                          <Badge
                            variant={policy.automatic_enabled ? 'outline' : 'secondary'}
                            className={cn(
                              'text-[10px]',
                              policy.automatic_enabled &&
                                'border-success/30 bg-success/10 text-success',
                            )}
                          >
                            Auto {policy.automatic_enabled ? 'on' : 'off'}
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] text-muted-foreground">
                            System event
                          </Badge>
                        )}
                        {meta.isProtected ? (
                          <Badge variant="secondary" className="text-[10px]">
                            <Lock className="mr-1 size-2.5" aria-hidden="true" />
                            Protected
                          </Badge>
                        ) : null}
                        {meta.isUnsubscribeEligible ? (
                          <Badge
                            variant="outline"
                            className="border-info/30 bg-info/10 text-info text-[10px]"
                          >
                            Unsubscribe
                          </Badge>
                        ) : null}
                        {policy && !meta.supportsManualSend ? (
                          <Badge variant="outline" className="text-[10px] text-muted-foreground">
                            No manual send
                          </Badge>
                        ) : null}
                      </div>

                      {/* Actions */}
                      <div className="flex items-center gap-2 border-t border-border pt-3">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 flex-1 text-xs font-medium"
                          onClick={() => void openPreview(tpl, { resetMode: true })}
                        >
                          <Eye className="mr-1.5 size-3.5" aria-hidden="true" />
                          Preview
                        </Button>
                        {eventType ? (
                          <EmailTemplateEditor
                            templateKey={tpl.key}
                            eventType={eventType}
                            diagnostic={diagnostic}
                            onPublished={onTemplatesChanged}
                          />
                        ) : null}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Programmatic Editor Dialog (when launched from inside Preview dialog) */}
      {editorTemplate && editorEventType ? (
        <EmailTemplateEditor
          key={editorTemplate.key}
          templateKey={editorTemplate.key}
          eventType={editorEventType}
          diagnostic={diagnostic}
          open={Boolean(editorTemplate)}
          onOpenChange={(next) => {
            if (!next) setEditorTemplate(null);
          }}
          hideTrigger
          onPublished={onTemplatesChanged}
        />
      ) : null}

      {/* Full Preview Dialog Modal */}
      <Dialog
        open={Boolean(selectedTemplate)}
        onOpenChange={(open) => {
          if (!open) {
            previewRequest.current += 1;
            setSelectedTemplate(null);
            setPreviewData(null);
            setPreviewError('');
            setPreviewMode('fixture');
          }
        }}
      >
        <DialogContent className="flex max-h-[94dvh] w-[calc(100vw-1rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
          <DialogHeader className="shrink-0 border-b border-border bg-muted/20 p-4 sm:px-6">
            <div className="flex flex-wrap items-start justify-between gap-3 pr-8">
              <div className="min-w-0">
                <DialogTitle className="text-base sm:text-lg">
                  {selectedTemplate && selectedEventType
                    ? eventDisplayLabels[selectedEventType] || selectedTemplate.key
                    : 'Email Preview'}
                </DialogTitle>
                <DialogDescription className="mt-0.5 font-mono text-xs tabular-nums">
                  {selectedTemplate?.key} · v
                  {previewData?.templateVersion ?? selectedTemplate?.version ?? 1}
                </DialogDescription>
              </div>
              {selectedTemplate && selectedEventType ? (
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-8 text-xs"
                  onClick={() => {
                    const tpl = selectedTemplate;
                    previewRequest.current += 1;
                    setSelectedTemplate(null);
                    setPreviewData(null);
                    setPreviewError('');
                    setEditorTemplate(tpl);
                  }}
                >
                  <PenLine className="mr-1.5 size-3.5" aria-hidden="true" />
                  Edit wording
                </Button>
              ) : null}
            </div>

            {/* Data Source Switcher (Order Templates Only) */}
            {selectedMeta?.supportsOrderPreview ? (
              <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-border pt-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Data source:</span>
                  <div className="flex rounded-md border border-border bg-background p-0.5 text-xs shadow-2xs">
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewMode('fixture');
                        if (selectedTemplate) {
                          void openPreview(selectedTemplate, {
                            mode: 'fixture',
                            orderId: '',
                            fixtureKey: activeFixtureKey,
                          });
                        }
                      }}
                      className={cn(
                        'rounded px-2.5 py-1 font-medium transition-colors',
                        previewMode === 'fixture'
                          ? 'bg-primary-subtle text-primary-hover dark:text-primary font-semibold'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      Sample fixture
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        previewRequest.current += 1;
                        setPreviewMode('order');
                        setPreviewError('');
                        if (orderIdInput.trim() && selectedTemplate) {
                          void openPreview(selectedTemplate, {
                            mode: 'order',
                            orderId: orderIdInput.trim(),
                          });
                        } else {
                          setPreviewData(null);
                        }
                      }}
                      className={cn(
                        'rounded px-2.5 py-1 font-medium transition-colors',
                        previewMode === 'order'
                          ? 'bg-primary-subtle text-primary-hover dark:text-primary font-semibold'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      Real order
                    </button>
                  </div>
                </div>

                {previewMode === 'fixture' ? (
                  <NativeSelect
                    value={activeFixtureKey}
                    onChange={(e) => handleFixtureChange(e.target.value)}
                    aria-label="Choose sample order fixture"
                    className="h-8 text-xs"
                  >
                    {emailSampleFixtures.map((fixture) => (
                      <NativeSelectOption key={fixture.key} value={fixture.key}>
                        {fixture.label}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                ) : (
                  <form onSubmit={handleOrderPreviewSubmit} className="flex flex-wrap items-center gap-2">
                    <Input
                      value={orderIdInput}
                      onChange={(e) => setOrderIdInput(e.target.value)}
                      placeholder="Order ID or number (e.g. MV-10248)…"
                      aria-label="Order ID or number"
                      className="h-8 w-56 bg-card font-mono text-xs"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs"
                      disabled={previewLoading || !orderIdInput.trim()}
                    >
                      Render order
                    </Button>
                  </form>
                )}
              </div>
            ) : null}
          </DialogHeader>

          {/* Dialog Body */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6">
            {previewError ? (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-xs text-destructive">
                <p className="font-semibold">Preview render failed</p>
                <p className="mt-1">{previewError}</p>
              </div>
            ) : null}

            {previewLoading ? (
              <div className="flex h-96 items-center justify-center text-xs text-muted-foreground">
                <Loader2 className="mr-2 size-4 animate-spin text-primary" aria-hidden="true" />
                Rendering production email template…
              </div>
            ) : previewData ? (
              <EmailPreviewFrame
                subject={previewData.subject}
                html={previewData.html}
                text={previewData.text}
                from={diagnostic?.from}
                replyTo={diagnostic?.replyTo}
                isSampleFixture={previewData.isSampleFixture}
                fixtureName={previewData.fixtureKey}
                recipient={previewData.intendedRecipient}
                templateKey={previewData.templateKey}
                templateVersion={previewData.templateVersion}
                qa={previewData.qa}
                showBanner={true}
              />
            ) : previewMode === 'order' && !previewError ? (
              <Empty className="border border-border bg-card py-16">
                <EmptyHeader>
                  <EmptyTitle>Enter an order number</EmptyTitle>
                  <EmptyDescription>
                    Type an order ID or order number above and select Render order to preview with
                    real order data.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
