'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  Copy,
  Check,
  AlertTriangle,
  RotateCw,
  Send,
  ExternalLink,
  ShieldAlert,
  Clock,
  User,
  Server,
  Mail,
  Info,
} from 'lucide-react';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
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
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { EmailStatusBadge } from './email-status-badge';
import { EmailPreviewFrame } from './email-preview-frame';
import {
  type EmailNotificationDetailDto,
  formatDateTime,
  fetchEmailApi,
  eventDisplayLabels,
} from './email-types';

interface EmailDetailDrawerProps {
  readonly notification: EmailNotificationDetailDto | null;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onActionCompleted: () => void;
}

export function EmailDetailDrawer({
  notification,
  open,
  onOpenChange,
  onActionCompleted,
}: EmailDetailDrawerProps) {
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [retryDialogOpen, setRetryDialogOpen] = useState(false);
  const [resendDialogOpen, setResendDialogOpen] = useState(false);
  const [retryReason, setRetryReason] = useState('Operator retry after technical recovery');
  const [resendReason, setResendReason] = useState('Customer requested another copy');
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState('');
  const [showSnapshot, setShowSnapshot] = useState(false);

  if (!notification) return null;

  const copyToClipboard = async (text: string, field: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      // ignore
    }
  };

  const executeRetry = async () => {
    setSubmitting(true);
    setActionError('');
    try {
      await fetchEmailApi(`/admin/email/operations/${notification.id}/retry`, {
        method: 'POST',
        body: JSON.stringify({ reason: retryReason.trim() }),
      });
      setRetryDialogOpen(false);
      onActionCompleted();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Retry failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const executeResend = async () => {
    setSubmitting(true);
    setActionError('');
    try {
      await fetchEmailApi(`/admin/email/operations/${notification.id}/resend`, {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: crypto.randomUUID(),
          reason: resendReason.trim(),
        }),
      });
      setResendDialogOpen(false);
      onActionCompleted();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Resend failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const isRedirected =
    notification.effective_recipient &&
    notification.intended_recipient &&
    notification.effective_recipient.toLowerCase() !==
      notification.intended_recipient.toLowerCase();

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="sm:max-w-2xl">
          {/* Header */}
          <SheetHeader className="border-b border-border bg-card">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-1.5">
                  <EmailStatusBadge status={notification.status} />
                  <Badge variant="outline" className="text-xs font-mono uppercase">
                    {notification.trigger_type}
                  </Badge>
                  {notification.template_version ? (
                    <Badge variant="secondary" className="text-xs font-mono tabular-nums">
                      v{notification.template_version}
                    </Badge>
                  ) : null}
                </div>
                <SheetTitle className="text-base sm:text-lg font-semibold leading-snug">
                  {notification.rendered_subject ||
                    eventDisplayLabels[notification.notification_type] ||
                    notification.notification_type}
                </SheetTitle>
                <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
                  <span className="font-mono">ID: {notification.id.slice(0, 13)}…</span>
                  <TooltipProvider delay={100}>
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <button
                            type="button"
                            onClick={() => copyToClipboard(notification.id, 'id')}
                            className="hover:text-foreground inline-flex items-center p-0.5"
                            aria-label="Copy full Notification ID"
                          />
                        }
                      >
                        {copiedField === 'id' ? (
                          <Check className="size-3 text-success" />
                        ) : (
                          <Copy className="size-3" />
                        )}
                      </TooltipTrigger>
                      <TooltipContent side="top" className="text-xs">
                        {copiedField === 'id' ? 'Copied ID!' : 'Copy Full ID'}
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
              </div>
            </div>
          </SheetHeader>

          {/* Drawer Body */}
          <SheetBody className="space-y-5 p-4 sm:p-5 text-xs">
            {/* Action Error Alert */}
            {actionError ? (
              <div
                role="alert"
                className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
              >
                {actionError}
              </div>
            ) : null}

            {/* Recipient Suppression Warning */}
            {notification.recipientSuppressed ? (
              <div className="flex items-start gap-3 rounded-xl border border-warning/35 bg-warning/10 p-3 text-xs text-foreground">
                <ShieldAlert
                  className="size-4 shrink-0 text-warning mt-0.5"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold">Recipient Currently Suppressed</p>
                  <p className="mt-0.5 text-muted-foreground leading-snug">
                    This email address is currently blocked in the suppression registry. Future
                    automated deliveries to this recipient will be prevented.
                  </p>
                </div>
              </div>
            ) : null}

            {/* Development Override Redirection Notice */}
            {isRedirected ? (
              <div className="flex items-start gap-3 rounded-xl border border-info/35 bg-info/10 p-3 text-xs text-foreground">
                <Info
                  className="size-4 shrink-0 text-info mt-0.5"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold">Development Override Redirect Active</p>
                  <p className="mt-0.5 leading-snug">
                    Intended customer:{' '}
                    <span className="font-mono font-medium">{notification.intended_recipient}</span>
                    <br />
                    Delivered to allow-listed test recipient:{' '}
                    <span className="font-mono font-medium">
                      {notification.effective_recipient}
                    </span>
                  </p>
                </div>
              </div>
            ) : null}

            {/* Failure Analysis */}
            {notification.status === 'FAILED' ||
            notification.status === 'BOUNCED' ||
            notification.status === 'REJECTED' ? (
              <section className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-xs space-y-2">
                <div className="flex items-center gap-2 font-medium text-destructive">
                  <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                  <span>Delivery Technical Issue</span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div>
                    <span className="text-muted-foreground">Failure code:</span>
                    <p className="font-mono font-semibold text-foreground">
                      {notification.failure_code || 'PROVIDER_DELIVERY_ERROR'}
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Action recommendation:</span>
                    <p className="font-medium text-foreground">
                      {notification.status === 'BOUNCED'
                        ? 'Mailbox permanently rejected. Check customer email address.'
                        : 'Temporary error. Safe to retry delivery.'}
                    </p>
                  </div>
                </div>
                {notification.failure_message ? (
                  <div className="pt-2 border-t border-destructive/20">
                    <span className="text-muted-foreground">Error message:</span>
                    <p className="mt-0.5 font-mono text-[11px] text-foreground bg-background/60 p-2 rounded">
                      {notification.failure_message}
                    </p>
                  </div>
                ) : null}
              </section>
            ) : null}

            {/* Quick Actions Panel */}
            <div className="flex flex-wrap items-center gap-2">
              {notification.availableActions?.canRetry ? (
                <Button size="sm" onClick={() => setRetryDialogOpen(true)} className="h-8 text-xs">
                  <RotateCw className="mr-1.5 size-3.5" aria-hidden="true" /> Retry Technical Send
                </Button>
              ) : null}
              {notification.availableActions?.canResend ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setResendDialogOpen(true)}
                  className="h-8 text-xs"
                >
                  <Send className="mr-1.5 size-3.5" aria-hidden="true" /> Send Another Copy
                </Button>
              ) : null}
              {notification.rendered_html ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setShowSnapshot(!showSnapshot)}
                  className="h-8 text-xs"
                >
                  {showSnapshot ? 'Hide Rendered Snapshot' : 'View Historical Snapshot'}
                </Button>
              ) : null}
              {notification.source_domain === 'orders.order' && notification.source_id ? (
                <Link
                  href={`/orders/${notification.source_id}`}
                  className="inline-flex items-center justify-center rounded-md border border-input bg-card h-8 px-2.5 text-xs font-medium text-foreground hover:bg-muted transition-colors"
                >
                  <ExternalLink className="mr-1.5 size-3.5" aria-hidden="true" /> View Order
                </Link>
              ) : null}
              {notification.customer_id ? (
                <Link
                  href={`/customers/${notification.customer_id}`}
                  className="inline-flex items-center justify-center rounded-md border border-input bg-card h-8 px-2.5 text-xs font-medium text-foreground hover:bg-muted transition-colors"
                >
                  <User className="mr-1.5 size-3.5" aria-hidden="true" /> View Customer
                </Link>
              ) : null}
            </div>

            {/* Snapshot Preview Accordion */}
            {showSnapshot && notification.rendered_html ? (
              <div className="pt-2">
                <EmailPreviewFrame
                  subject={notification.rendered_subject || 'Email Preview'}
                  html={notification.rendered_html}
                  text={notification.rendered_body}
                  from={notification.sender_from ?? undefined}
                  replyTo={notification.reply_to ?? undefined}
                  recipient={notification.effective_recipient || notification.intended_recipient}
                  showBanner={false}
                />
              </div>
            ) : null}

            {/* Summary Metadata Grid */}
            <section className="rounded-xl border bg-card p-4 text-xs shadow-2xs">
              <h3 className="mb-3 font-semibold text-sm text-foreground flex items-center gap-2">
                <Mail className="size-4 text-primary" aria-hidden="true" /> Delivery Metadata
              </h3>
              <dl className="grid gap-3 sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground">Intended Recipient</dt>
                  <dd className="font-medium font-mono text-foreground">
                    {notification.intended_recipient || 'None'}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Effective Delivery Recipient</dt>
                  <dd className="font-medium font-mono text-foreground">
                    {notification.effective_recipient || 'None'}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Template Key</dt>
                  <dd className="font-medium text-foreground">
                    {notification.template_key || '—'}{' '}
                    {notification.template_version ? `(v${notification.template_version})` : ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Event Type</dt>
                  <dd className="font-medium text-foreground">
                    {eventDisplayLabels[notification.notification_type] ||
                      notification.notification_type}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Delivery Provider</dt>
                  <dd className="font-medium capitalize text-foreground">
                    {notification.provider || 'local'}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Provider Message ID</dt>
                  <dd className="font-mono text-foreground flex items-center gap-1">
                    {notification.provider_message_id ? (
                      <>
                        <span className="truncate max-w-[160px]">
                          {notification.provider_message_id}
                        </span>
                        <TooltipProvider delay={100}>
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <button
                                  type="button"
                                  onClick={() =>
                                    copyToClipboard(
                                      notification.provider_message_id!,
                                      'provider_id',
                                    )
                                  }
                                  className="text-muted-foreground hover:text-foreground p-0.5"
                                  aria-label="Copy Provider Message ID"
                                />
                              }
                            >
                              {copiedField === 'provider_id' ? (
                                <Check className="size-3 text-success" />
                              ) : (
                                <Copy className="size-3" />
                              )}
                            </TooltipTrigger>
                            <TooltipContent side="top" className="text-xs">
                              {copiedField === 'provider_id' ? 'Copied ID!' : 'Copy Provider ID'}
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </>
                    ) : (
                      'Not assigned yet'
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Created At</dt>
                  <dd className="font-medium font-mono tabular-nums text-foreground">
                    {formatDateTime(notification.created_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Delivered / Updated At</dt>
                  <dd className="font-medium font-mono tabular-nums text-foreground">
                    {formatDateTime(notification.delivered_at || notification.created_at)}
                  </dd>
                </div>
              </dl>
            </section>

            {/* Delivery Timeline */}
            <section className="rounded-xl border bg-card p-4 text-xs shadow-2xs">
              <h3 className="mb-3 font-semibold text-sm text-foreground flex items-center gap-2">
                <Clock className="size-4 text-primary" aria-hidden="true" /> Delivery Lifecycle
                Timeline
              </h3>
              <ol className="relative border-l border-muted pl-4 space-y-4">
                {(notification.timeline ?? []).map((event) => (
                  <li key={event.id} className="relative">
                    <span className="absolute -left-[21px] top-1 size-2 rounded-full bg-primary" />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <EmailStatusBadge status={event.event_type} showTooltip={false} size="sm" />
                      <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                        {formatDateTime(event.event_at)}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                      <span>
                        Source: <strong className="text-foreground">{event.source}</strong>
                      </span>
                      {event.provider_event_id ? (
                        <span>
                          · Webhook ID:{' '}
                          <code className="font-mono">{event.provider_event_id.slice(0, 12)}…</code>
                        </span>
                      ) : null}
                    </div>
                  </li>
                ))}
                {!notification.timeline || notification.timeline.length === 0 ? (
                  <li className="text-muted-foreground">No chronological events logged yet.</li>
                ) : null}
              </ol>
            </section>

            {/* Attempts History */}
            <section className="rounded-xl border bg-card p-4 text-xs shadow-2xs">
              <h3 className="mb-3 font-semibold text-sm text-foreground flex items-center gap-2">
                <Server className="size-4 text-primary" aria-hidden="true" /> Delivery Attempt Log
              </h3>
              <div className="space-y-2">
                {(notification.attempts ?? []).map((attempt) => (
                  <div
                    key={attempt.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-2.5 bg-muted/10"
                  >
                    <div>
                      <p className="font-medium text-foreground">
                        Attempt #{attempt.attempt_number} ·{' '}
                        <span className="capitalize">{attempt.provider}</span>
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-muted-foreground">
                        Started: {formatDateTime(attempt.started_at)}
                        {attempt.completed_at
                          ? ` · Completed: ${formatDateTime(attempt.completed_at)}`
                          : ''}
                      </p>
                      {attempt.error_code ? (
                        <p className="mt-1 font-mono text-[11px] text-destructive">
                          Error: {attempt.error_code}
                        </p>
                      ) : null}
                    </div>
                    <EmailStatusBadge status={attempt.status} showTooltip={false} size="sm" />
                  </div>
                ))}
                {!notification.attempts || notification.attempts.length === 0 ? (
                  <p className="text-muted-foreground">
                    No individual attempts logged by worker yet.
                  </p>
                ) : null}
              </div>
            </section>
          </SheetBody>
          <SheetFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      {/* Retry Confirmation Dialog */}
      <Dialog open={retryDialogOpen} onOpenChange={setRetryDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Retry Technical Send</DialogTitle>
            <DialogDescription className="text-xs">
              Re-queue the notification after a technical timeout or network error without creating
              a duplicate customer notification.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2 text-xs">
            <div className="rounded-lg bg-muted/40 border p-3 space-y-1">
              <p>
                <strong>Recipient:</strong>{' '}
                <span className="font-mono">
                  {notification.effective_recipient || notification.intended_recipient}
                </span>
              </p>
              <p>
                <strong>Last Error:</strong>{' '}
                <span className="font-mono">
                  {notification.failure_code || 'PROVIDER_NETWORK_ERROR'}
                </span>
              </p>
              <p>
                <strong>Attempts So Far:</strong> {notification.attempts.length}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="retry-reason">Operator Reason</Label>
              <Input
                id="retry-reason"
                value={retryReason}
                onChange={(e) => setRetryReason(e.target.value)}
                placeholder="Why is this send being retried?"
                className="h-9 text-xs"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setRetryDialogOpen(false)}
              disabled={submitting}
              className="h-9 text-xs"
            >
              Cancel
            </Button>
            <Button
              onClick={executeRetry}
              disabled={submitting || !retryReason.trim()}
              className="h-9 text-xs font-semibold"
            >
              {submitting ? 'Queueing…' : 'Schedule Retry'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Resend Confirmation Dialog */}
      <Dialog open={resendDialogOpen} onOpenChange={setResendDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Send Another Copy (Resend)</DialogTitle>
            <DialogDescription className="text-xs">
              Creates a <strong>new, audited delivery copy</strong> to the customer linked back to
              this parent record.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2 text-xs">
            <div className="rounded-lg bg-muted/40 border p-3 space-y-1">
              <p>
                <strong>Recipient:</strong>{' '}
                <span className="font-mono">{notification.intended_recipient}</span>
              </p>
              <p>
                <strong>Template:</strong> {notification.template_key} v
                {notification.template_version || 1}
              </p>
              <p>
                <strong>Original Send:</strong> {formatDateTime(notification.created_at)}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="resend-reason">Audited Reason</Label>
              <Input
                id="resend-reason"
                value={resendReason}
                onChange={(e) => setResendReason(e.target.value)}
                placeholder="e.g. Customer requested copy via WhatsApp support"
                className="h-9 text-xs"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setResendDialogOpen(false)}
              disabled={submitting}
              className="h-9 text-xs"
            >
              Cancel
            </Button>
            <Button
              onClick={executeResend}
              disabled={submitting || !resendReason.trim()}
              className="h-9 text-xs font-semibold"
            >
              {submitting ? 'Creating Copy…' : 'Send New Copy'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
