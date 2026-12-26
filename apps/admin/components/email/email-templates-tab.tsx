'use client';

import { useRef, useState } from 'react';
import { Eye } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmailPreviewFrame } from './email-preview-frame';
import { EmailTemplateEditor } from './email-template-editor';
import { buildEmailPreviewRequest } from './email-preview-request';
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

export function EmailTemplatesTab({ templates, policies, diagnostic, onTemplatesChanged }: EmailTemplatesTabProps) {
  const [selectedTemplate, setSelectedTemplate] = useState<EmailTemplateSummary | null>(null);
  const [previewData, setPreviewData] = useState<EmailPreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [orderIdInput, setOrderIdInput] = useState('');
  const [activeFixtureKey, setActiveFixtureKey] = useState('multi-item');
  const [previewMode, setPreviewMode] = useState<'fixture' | 'order'>('fixture');
  const previewRequest = useRef(0);

  const policyMap = new Map(policies.map((p) => [p.notification_type, p]));

  const openPreview = async (
    template: EmailTemplateSummary,
    overrideOrderId?: string,
    overrideFixtureKey?: string,
    requestedMode: 'fixture' | 'order' = previewMode,
  ) => {
    const requestId = ++previewRequest.current;
    setSelectedTemplate(template);
    setPreviewLoading(true);
    setPreviewError('');

    const eventType = templateKeyToEventMap[template.key];
    const targetOrderId = overrideOrderId !== undefined ? overrideOrderId : orderIdInput;
    const targetFixture = overrideFixtureKey !== undefined ? overrideFixtureKey : activeFixtureKey;

    try {
      if (!eventType) throw new Error('Preview is not available for this template.');
      const response = await fetchEmailApi<{ data: EmailPreviewResponse }>(
        `/admin/email/templates/${eventType}/preview`,
        {
          method: 'POST',
          body: JSON.stringify(template.key.startsWith('shopper-') || template.key.startsWith('staff-') || template.key.startsWith('review-') ? {} : buildEmailPreviewRequest(requestedMode, targetOrderId, targetFixture)),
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
      void openPreview(selectedTemplate, '', fixtureKey, 'fixture');
    }
  };

  const handleOrderPreviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderIdInput.trim() || !selectedTemplate) return;
    setPreviewMode('order');
    void openPreview(selectedTemplate, orderIdInput.trim(), undefined, 'order');
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base sm:text-lg font-bold tracking-tight text-foreground">
          Email Templates ({templates.length})
        </h2>
        <p className="text-xs text-muted-foreground mt-0.5 max-w-2xl">
          Preview email designs with sample data or a real order. Edit order, review invitation and
          account-verification wording; links, codes, event details and safety warnings remain protected.
        </p>
      </div>

      {/* Template Card Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {templates.map((tpl) => {
          const eventType = templateKeyToEventMap[tpl.key];
          const policy = eventType ? policyMap.get(eventType) : undefined;
          const friendlyTitle = (eventType && eventDisplayLabels[eventType]) || tpl.key;

          return (
            <Card
              key={tpl.key}
              className="flex flex-col justify-between transition-colors duration-150 hover:border-primary/50 shadow-2xs group"
            >
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm sm:text-base font-semibold group-hover:text-primary transition-colors">
                      {friendlyTitle}
                    </CardTitle>
                    <p className="font-mono text-[11px] text-muted-foreground mt-0.5">{tpl.key}</p>
                  </div>
                  <Badge variant="outline" className="font-mono text-xs tabular-nums">
                    v{tpl.version}
                  </Badge>
                </div>
                <CardDescription className="text-xs line-clamp-2 mt-2 leading-relaxed">
                  {tpl.description}
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-3 pt-0">
                {/* Policy Badges */}
                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t text-[11px]">
                  <span className="text-muted-foreground">Policy:</span>
                  {policy ? <><Badge
                    variant={policy?.automatic_enabled ? 'outline' : 'secondary'}
                    className={
                      policy?.automatic_enabled
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-[10px]'
                        : 'text-[10px]'
                    }
                  >
                    Auto: {policy.automatic_enabled ? 'ON' : 'OFF'}
                  </Badge>
                  <Badge
                    variant={policy?.manual_allowed ? 'outline' : 'secondary'}
                    className="text-[10px]"
                  >
                    Manual: {tpl.key.startsWith('review-') ? 'UNAVAILABLE' : policy.manual_allowed ? 'ALLOWED' : 'BLOCKED'}
                  </Badge></> : <span>Not available here</span>}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t">
                  <span className="text-[11px] text-muted-foreground truncate max-w-[170px]">
                    {tpl.key === 'staff-security-notice' ? 'Subject: Depends on the account event' : <>Subject: &quot;{tpl.subject}&quot;</>}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs shrink-0 font-medium"
                    onClick={() => void openPreview(tpl)}
                  >
                    <Eye className="mr-1.5 size-3.5" aria-hidden="true" /> Preview
                  </Button>
                  {eventType && <EmailTemplateEditor templateKey={tpl.key} eventType={eventType} onPublished={onTemplatesChanged} />}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Preview Dialog Modal */}
      <Dialog
        open={Boolean(selectedTemplate)}
        onOpenChange={(open) => {
          if (!open) {
            previewRequest.current++;
            setSelectedTemplate(null);
            setPreviewData(null);
            setPreviewError('');
          }
        }}
      >
        <DialogContent className="sm:max-w-4xl max-h-[92vh] overflow-y-auto p-0 flex flex-col">
          <DialogHeader className="p-4 sm:px-6 border-b bg-muted/20 sticky top-0 z-10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <DialogTitle className="text-base sm:text-lg">
                  {selectedTemplate
                    ? eventDisplayLabels[templateKeyToEventMap[selectedTemplate.key] ?? ''] ||
                      selectedTemplate.key
                    : 'Email Preview'}
                </DialogTitle>
                <DialogDescription className="text-xs font-mono">
                  Template: {selectedTemplate?.key} · Version {previewData?.templateVersion ?? selectedTemplate?.version ?? 1}
                </DialogDescription>
              </div>
            </div>

            {/* Data Source Switcher */}
            {!selectedTemplate?.key.startsWith('shopper-') && !selectedTemplate?.key.startsWith('staff-') && !selectedTemplate?.key.startsWith('review-') && <div className="mt-3 flex flex-wrap items-center gap-3 pt-2 border-t">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-muted-foreground">Data source:</span>
                <div className="flex rounded-md border bg-background p-0.5 text-xs shadow-2xs">
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewMode('fixture');
                      if (selectedTemplate)
                        void openPreview(selectedTemplate, '', activeFixtureKey, 'fixture');
                    }}
                    className={`px-2.5 py-1 rounded font-medium transition-colors ${
                      previewMode === 'fixture'
                        ? 'bg-primary-subtle text-primary-hover dark:text-primary border border-primary/25 font-semibold shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Preset Fixture
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode('order')}
                    className={`px-2.5 py-1 rounded font-medium transition-colors ${
                      previewMode === 'order'
                        ? 'bg-primary-subtle text-primary-hover dark:text-primary border border-primary/25 font-semibold shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Real Order
                  </button>
                </div>
              </div>

              {previewMode === 'fixture' ? (
                <div className="flex items-center gap-2">
                  <NativeSelect
                    value={activeFixtureKey}
                    onChange={(e) => handleFixtureChange(e.target.value)}
                    className="h-8 text-xs"
                  >
                    {emailSampleFixtures.map((fixture) => (
                      <NativeSelectOption key={fixture.key} value={fixture.key}>{fixture.label}</NativeSelectOption>
                    ))}
                  </NativeSelect>
                </div>
              ) : (
                <form onSubmit={handleOrderPreviewSubmit} className="flex items-center gap-2">
                  <Input
                    value={orderIdInput}
                    onChange={(e) => setOrderIdInput(e.target.value)}
                    placeholder="Enter Order ID or Number (e.g. MV-10248)…"
                    className="h-8 w-56 text-xs font-mono"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    disabled={previewLoading}
                  >
                    Render Order
                  </Button>
                </form>
              )}
            </div>}
          </DialogHeader>

          {/* Dialog Body with Preview Frame */}
          <div className="p-4 sm:p-6 flex-1">
            {previewError ? (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-xs text-destructive">
                <p className="font-semibold">Preview Render Failed</p>
                <p className="mt-1">{previewError}</p>
              </div>
            ) : null}

            {previewLoading ? (
              <div className="flex h-96 items-center justify-center text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-2">
                  <span className="size-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                  Rendering production email template…
                </span>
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
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
