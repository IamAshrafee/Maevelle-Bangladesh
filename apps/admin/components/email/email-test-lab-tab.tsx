'use client';

import { useState, useEffect } from 'react';
import { Zap, Send, Eye, Mail, ShieldCheck, CheckCircle2, Clock } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { RefreshButton } from '@/components/ui/refresh-button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmailPreviewFrame } from './email-preview-frame';
import { EmailStatusBadge } from './email-status-badge';
import {
  type EmailDiagnosticsDto,
  type EmailTemplateSummary,
  type EmailPreviewResponse,
  type EmailNotificationRowDto,
  eventDisplayLabels,
  templateKeyToEventMap,
  fetchEmailApi,
  formatDateTime,
} from './email-types';

interface EmailTestLabTabProps {
  readonly diagnostic: EmailDiagnosticsDto | undefined;
  readonly templates: readonly EmailTemplateSummary[];
  readonly recentEmails: readonly EmailNotificationRowDto[];
  readonly onInspectEmail: (email: EmailNotificationRowDto) => void;
  readonly onRefresh: () => void;
}

export function EmailTestLabTab({
  diagnostic,
  templates,
  recentEmails,
  onInspectEmail,
  onRefresh,
}: EmailTestLabTabProps) {
  const [selectedTemplateKey, setSelectedTemplateKey] = useState('order-confirmed');
  const [dataSource, setDataSource] = useState<'fixture' | 'order'>('fixture');
  const [fixtureKey, setFixtureKey] = useState('multi-item');
  const [orderId, setOrderId] = useState('');

  // Test send dialog state
  const [sendModalOpen, setSendModalOpen] = useState(false);
  const [testRecipient, setTestRecipient] = useState(
    diagnostic?.allowedTestRecipients?.[0] || 'developer@example.com',
  );
  const [customReason, setCustomReason] = useState('Manual verification send from Test Lab');
  const [sending, setSending] = useState(false);

  // Synchronize test recipient when diagnostics load
  useEffect(() => {
    if (diagnostic?.allowedTestRecipients && diagnostic.allowedTestRecipients.length > 0) {
      setTestRecipient((prev) => {
        if (!prev || prev === 'developer@example.com') {
          return diagnostic.allowedTestRecipients![0] ?? prev;
        }
        return prev;
      });
    }
  }, [diagnostic]);

  // Live preview state
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState<EmailPreviewResponse | null>(null);
  const [successMessage, setSuccessMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const recentTestEmails = recentEmails.filter((e) => e.trigger_type === 'TEST');
  const selectedEvent = templateKeyToEventMap[selectedTemplateKey] ?? 'ORDER_CONFIRMED';

  const loadPreview = async () => {
    setPreviewLoading(true);
    setErrorMessage('');
    try {
      const response = await fetchEmailApi<{ data: EmailPreviewResponse }>(
        `/admin/email/templates/${selectedEvent}/preview`,
        {
          method: 'POST',
          body: JSON.stringify({
            ...(dataSource === 'order' && orderId.trim() ? { orderId: orderId.trim() } : {}),
            ...(dataSource === 'fixture' && fixtureKey ? { fixtureKey } : {}),
          }),
        },
      );
      setPreviewData(response.data);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not generate email preview.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const executeTestSend = async () => {
    setSending(true);
    setErrorMessage('');
    setSuccessMessage('');
    try {
      await fetchEmailApi('/admin/email/test-send', {
        method: 'POST',
        body: JSON.stringify({
          notificationType: selectedEvent,
          testRecipient: testRecipient.trim(),
          ...(dataSource === 'order' && orderId.trim() ? { orderId: orderId.trim() } : {}),
          ...(dataSource === 'fixture' && fixtureKey ? { fixtureKey } : {}),
          reason: customReason.trim(),
        }),
      });
      setSendModalOpen(false);
      setSuccessMessage(
        `Safe test email successfully queued for ${testRecipient.trim()}. Delivery worker will process outbox.`,
      );
      onRefresh();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to send safe test email.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Test Lab Header & Action Bar */}
      <Card className="shadow-2xs">
        <CardContent className="p-4 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Zap className="size-5 text-primary" aria-hidden="true" />
                <h2 className="text-base sm:text-lg font-bold text-foreground">
                  Safe Transactional Email Test Lab
                </h2>
                <Badge
                  variant="outline"
                  className="border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 text-[11px] font-mono"
                >
                  <ShieldCheck className="size-3 mr-1" aria-hidden="true" />
                  Allow-List Safety Active
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground max-w-2xl leading-relaxed">
                Render and dispatch test copies safely without contacting live shoppers. Uses
                authoritative Resend integration and logs cryptographic webhook events.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                onClick={() => {
                  if (diagnostic?.environment === 'production' && dataSource === 'order') {
                    setErrorMessage('Choose sample data before sending a production test email.');
                    return;
                  }
                  setSendModalOpen(true);
                }}
                className="h-9 text-xs font-semibold px-4"
              >
                <Send className="mr-1.5 size-3.5" aria-hidden="true" />
                Send Safe Test Copy
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Success & Error Banners */}
      {successMessage ? (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
            <span className="font-medium">{successMessage}</span>
          </div>
          <Button
            size="sm"
            variant="ghost"
            className="h-6 text-xs"
            onClick={() => setSuccessMessage('')}
          >
            Dismiss
          </Button>
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 p-3.5 text-xs text-destructive"
        >
          {errorMessage}
        </div>
      ) : null}

      {/* Testbench Workspace: Controls Toolbar & Live Preview */}
      <Card className="shadow-2xs">
        <CardHeader className="pb-3 border-b bg-muted/20">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">Interactive Template Testbench</CardTitle>
              <CardDescription className="text-xs">
                Select a template and data fixture to inspect desktop, mobile, and plain text
                rendering
              </CardDescription>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={loadPreview}
              disabled={previewLoading || (dataSource === 'order' && !orderId.trim())}
              className="h-8 text-xs shrink-0"
            >
              <Eye className="mr-1.5 size-3.5" aria-hidden="true" />
              {previewLoading ? 'Rendering…' : 'Load / Refresh Preview'}
            </Button>
          </div>

          {/* Testbench Parameters Bar */}
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-12 pt-2 border-t">
            {/* Template Selector */}
            <div className="sm:col-span-1 lg:col-span-5 space-y-1">
              <label
                htmlFor="test-template-picker"
                className="text-xs font-medium text-muted-foreground"
              >
                Email Template
              </label>
              <NativeSelect
                id="test-template-picker"
                value={selectedTemplateKey}
                onChange={(e) => {
                  setSelectedTemplateKey(e.target.value);
                  setPreviewData(null);
                }}
                className="w-full h-9"
              >
                {templates.filter((tpl) => !tpl.key.startsWith('shopper-')).map((tpl) => (
                  <NativeSelectOption key={tpl.key} value={tpl.key}>
                    {eventDisplayLabels[templateKeyToEventMap[tpl.key] ?? ''] || tpl.key} ({tpl.key}
                    )
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>

            {/* Data Source Mode */}
            <div className="sm:col-span-1 lg:col-span-3 space-y-1">
              <span className="text-xs font-medium text-muted-foreground block">Data Source</span>
              <div className="flex rounded-lg border bg-background p-0.5 text-xs shadow-2xs h-9 items-center">
                <button
                  type="button"
                  onClick={() => {
                    setDataSource('fixture');
                    setPreviewData(null);
                  }}
                  className={`flex-1 rounded-md py-1 px-2 font-medium transition-colors text-center ${
                    dataSource === 'fixture'
                      ? 'bg-primary-subtle text-primary-hover dark:text-primary border border-primary/25 font-semibold shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Preset Fixture
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDataSource('order');
                    setPreviewData(null);
                  }}
                  className={`flex-1 rounded-md py-1 px-2 font-medium transition-colors text-center ${
                    dataSource === 'order'
                      ? 'bg-primary-subtle text-primary-hover dark:text-primary border border-primary/25 font-semibold shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Real Order ID
                </button>
              </div>
            </div>

            {/* Fixture or Order ID Input */}
            <div className="sm:col-span-2 lg:col-span-4 space-y-1">
              {dataSource === 'fixture' ? (
                <>
                  <label
                    htmlFor="test-fixture-picker"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    Sample Data Scenario
                  </label>
                  <NativeSelect
                    id="test-fixture-picker"
                    value={fixtureKey}
                    onChange={(e) => {
                      setFixtureKey(e.target.value);
                      setPreviewData(null);
                    }}
                    className="w-full h-9"
                  >
                    <NativeSelectOption value="multi-item">
                      Multi-item Order (Fatema · Kurti & Dupatta)
                    </NativeSelectOption>
                    <NativeSelectOption value="simple-cod">
                      Simple COD Order (Tanvir · Minimalist Wallet)
                    </NativeSelectOption>
                    <NativeSelectOption value="discounted">
                      Discounted Order (Sabrina · Jewelry Promo)
                    </NativeSelectOption>
                    <NativeSelectOption value="large-order">
                      Large Order (Dr. Nusrat · Saree & Accessories)
                    </NativeSelectOption>
                    <NativeSelectOption value="cancelled">
                      Cancelled Order (Rafiqul · Cotton Panjabi)
                    </NativeSelectOption>
                    <NativeSelectOption value="refunded">
                      Refunded Order (Mehzabin · Anarkali Gown)
                    </NativeSelectOption>
                  </NativeSelect>
                </>
              ) : (
                <>
                  <label
                    htmlFor="test-order-input"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    Order Number or UUID
                  </label>
                  <Input
                    id="test-order-input"
                    value={orderId}
                    onChange={(e) => setOrderId(e.target.value)}
                    placeholder="e.g. MV-10248"
                    className="h-9 text-xs font-mono"
                  />
                </>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-4 sm:p-6">
          {previewData ? (
            <EmailPreviewFrame
              subject={previewData.subject}
              html={previewData.html}
              text={previewData.text}
              recipient={testRecipient || previewData.intendedRecipient}
              isSampleFixture={previewData.isSampleFixture}
              fixtureName={fixtureKey}
              showBanner={true}
            />
          ) : (
            <div className="flex min-h-[360px] flex-col items-center justify-center rounded-xl border border-dashed p-8 text-center text-muted-foreground">
              <Mail className="size-8 opacity-25 mb-2" aria-hidden="true" />
              <p className="font-semibold text-sm text-foreground">No Live Preview Loaded</p>
              <p className="mt-1 text-xs max-w-sm">
                Click <strong>&quot;Load / Refresh Preview&quot;</strong> to render the template
                with deterministic sample data or real order records before sending.
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={loadPreview}
                disabled={previewLoading || (dataSource === 'order' && !orderId.trim())}
                className="mt-4 text-xs h-8"
              >
                {previewLoading ? 'Rendering…' : 'Render Preview Now'}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Recent Test Sends Table Log */}
      <Card className="shadow-2xs">
        <CardHeader className="pb-3 border-b bg-muted/20">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-base">
                Recent Test Sends Log ({recentTestEmails.length})
              </CardTitle>
              <CardDescription className="text-xs">
                History of safe test copies dispatched to allow-listed recipients
              </CardDescription>
            </div>
            <RefreshButton
              size="icon-sm"
              variant="ghost"
              onRefresh={onRefresh}
              tooltip="Refresh test log"
            />
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <Table density="compact">
            <TableHeader>
              <TableRow>
                <TableHead className="w-36 pl-4">Sent At</TableHead>
                <TableHead>Template / Event</TableHead>
                <TableHead>Test Recipient</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden sm:table-cell">Provider Message ID</TableHead>
                <TableHead className="pr-4 text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {recentTestEmails.slice(0, 10).map((row) => (
                <TableRow
                  key={row.id}
                  className="cursor-pointer hover:bg-muted/30 transition-colors"
                  onClick={() => onInspectEmail(row)}
                >
                  <TableCell className="pl-4 font-mono text-xs text-muted-foreground tabular-nums">
                    {formatDateTime(row.created_at)}
                  </TableCell>
                  <TableCell className="font-medium text-xs text-foreground">
                    {eventDisplayLabels[row.notification_type] || row.notification_type}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-foreground">
                    {row.effective_recipient || row.intended_recipient}
                  </TableCell>
                  <TableCell>
                    <EmailStatusBadge status={row.status} size="sm" />
                  </TableCell>
                  <TableCell className="hidden sm:table-cell font-mono text-xs text-muted-foreground">
                    {row.provider_message_id ? (
                      <span className="truncate max-w-[140px] block">
                        {row.provider_message_id}
                      </span>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell className="pr-4 text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs px-2"
                      onClick={(e) => {
                        e.stopPropagation();
                        onInspectEmail(row);
                      }}
                    >
                      <Eye className="size-3 mr-1" aria-hidden="true" /> Inspect
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          {recentTestEmails.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">
              <Clock className="size-6 opacity-30 mx-auto mb-2" aria-hidden="true" />
              No safe test emails sent yet. Click <strong>
                &quot;Send Safe Test Copy&quot;
              </strong>{' '}
              above to verify delivery.
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Focused Send Test Modal Dialog */}
      <Dialog open={sendModalOpen} onOpenChange={setSendModalOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Zap className="size-4 text-primary" aria-hidden="true" />
              Confirm Safe Test Send
            </DialogTitle>
            <DialogDescription className="text-xs">
              Dispatch a test copy through Resend. Test sends will only route to allow-listed test
              recipients.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            {/* Parameters Overview Card */}
            <div className="rounded-lg bg-muted/50 border p-3 space-y-1.5">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Template Event:</span>
                <span className="font-semibold text-foreground">
                  {eventDisplayLabels[selectedEvent] || selectedEvent}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Data Scenario:</span>
                <span className="font-mono text-foreground">
                  {dataSource === 'fixture' ? `Fixture: ${fixtureKey}` : `Order: ${orderId}`}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Provider:</span>
                <span className="capitalize font-medium text-foreground">
                  {diagnostic?.provider ?? 'resend'}
                </span>
              </div>
            </div>

            {/* Recipient Input & Quick-Pick Pills */}
            <div className="space-y-2">
              <Label htmlFor="test-recipient-field">Target Allow-Listed Recipient Email</Label>
              <Input
                id="test-recipient-field"
                type="email"
                value={testRecipient}
                onChange={(e) => setTestRecipient(e.target.value)}
                placeholder="developer@example.com"
                className="h-9 font-mono text-xs"
              />
              {diagnostic?.allowedTestRecipients && diagnostic.allowedTestRecipients.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[11px] text-muted-foreground">Quick pick:</span>
                  {diagnostic.allowedTestRecipients.map((email) => (
                    <button
                      key={email}
                      type="button"
                      onClick={() => setTestRecipient(email)}
                      className={`rounded-md border px-2 py-0.5 font-mono text-[10px] transition-colors ${
                        testRecipient === email
                          ? 'border-primary bg-primary/10 text-primary font-semibold'
                          : 'border-border bg-card text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {email}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            {/* Audited Reason Input */}
            <div className="space-y-2">
              <Label htmlFor="test-send-reason">Audited Reason for Test Send</Label>
              <Input
                id="test-send-reason"
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                placeholder="Why are you dispatching this test?"
                className="h-9 text-xs"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={() => setSendModalOpen(false)}
              disabled={sending}
              className="text-xs h-9"
            >
              Cancel
            </Button>
            <Button
              onClick={executeTestSend}
              disabled={sending || !testRecipient.trim() || !customReason.trim()}
              className="text-xs h-9 font-semibold"
            >
              {sending ? 'Queueing Test…' : 'Confirm & Send Test'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
