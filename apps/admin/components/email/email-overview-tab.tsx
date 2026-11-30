'use client';

import {
  CheckCircle2,
  AlertTriangle,
  Server,
  Radio,
  Mail,
  ShieldAlert,
  ArrowRight,
  TrendingUp,
  Activity,
  Zap,
  Eye,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { RefreshButton } from '@/components/ui/refresh-button';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { EmailStatusBadge } from './email-status-badge';
import {
  type EmailDiagnosticsDto,
  type EmailNotificationRowDto,
  type EmailTabKey,
  formatDateTime,
  eventDisplayLabels,
} from './email-types';

interface EmailOverviewTabProps {
  readonly diagnostic: EmailDiagnosticsDto | undefined;
  readonly recentEmails: readonly EmailNotificationRowDto[];
  readonly onSelectTab: (tab: EmailTabKey) => void;
  readonly onInspectEmail: (email: EmailNotificationRowDto) => void;
  readonly onRefresh: () => void;
}

export function EmailOverviewTab({
  diagnostic,
  recentEmails,
  onSelectTab,
  onInspectEmail,
  onRefresh,
}: EmailOverviewTabProps) {
  const isGlobalDisabled = diagnostic && !diagnostic.enabled;
  const isRedirectActive = Boolean(diagnostic?.testRecipientOverride);
  const isMissingSecrets =
    diagnostic && (!diagnostic.providerConfigured || !diagnostic.webhookConfigured);

  const recentFailures = recentEmails.filter(
    (e) =>
      e.status === 'FAILED' ||
      e.status === 'BOUNCED' ||
      e.status === 'COMPLAINED' ||
      e.status === 'REJECTED',
  );

  return (
    <div className="space-y-6">
      {/* Warning Banners */}
      {isGlobalDisabled ? (
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-xs text-destructive">
          <div className="flex items-start gap-3">
            <AlertTriangle className="size-5 shrink-0 mt-0.5 text-destructive" />
            <div>
              <h3 className="font-semibold text-sm">Transactional Sending Disabled Globally</h3>
              <p className="mt-0.5 text-xs opacity-90 leading-relaxed">
                System email delivery is suppressed. Customer transactional communications will not
                dispatch until re-enabled.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => onSelectTab('policies')}
            className="shrink-0 h-8 text-xs font-medium"
          >
            Review Policies
          </Button>
        </div>
      ) : null}

      {isRedirectActive ? (
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 rounded-xl border border-blue-500/30 bg-blue-500/10 p-4 text-xs text-blue-900 dark:text-blue-200">
          <div className="flex items-start gap-3">
            <Radio className="size-5 shrink-0 text-blue-600 dark:text-blue-400 mt-0.5 animate-pulse" />
            <div>
              <h3 className="font-semibold text-sm">Development Recipient Redirect Active</h3>
              <p className="mt-0.5 text-xs opacity-90 leading-relaxed">
                Customer emails in this environment are redirected to{' '}
                <strong className="font-mono">{diagnostic?.testRecipientOverride}</strong> to
                prevent accidental shopper messaging.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onSelectTab('diagnostics')}
            className="shrink-0 h-8 text-xs border-blue-500/30"
          >
            Diagnostics
          </Button>
        </div>
      ) : null}

      {isMissingSecrets ? (
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-900 dark:text-amber-200">
          <div className="flex items-start gap-3">
            <ShieldAlert className="size-5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <div>
              <h3 className="font-semibold text-sm">Provider Setup Verification Needed</h3>
              <p className="mt-0.5 text-xs opacity-90 leading-relaxed">
                {!diagnostic?.providerConfigured
                  ? 'Resend API key is not configured in environment variables. '
                  : ''}
                {!diagnostic?.webhookConfigured
                  ? 'Webhook Secret is missing. Svix delivery event signatures cannot be verified.'
                  : ''}
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onSelectTab('diagnostics')}
            className="shrink-0 h-8 text-xs border-amber-500/30"
          >
            Setup Checklist
          </Button>
        </div>
      ) : null}

      {/* Primary Telemetry Stat Cards */}
      <section className="grid gap-4 grid-cols-2 sm:grid-cols-2 lg:grid-cols-5">
        {/* Email System Status */}
        <Card className="shadow-2xs">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>System Status</span>
              <span
                className={`size-2 rounded-full ${
                  diagnostic?.enabled ? 'bg-emerald-500' : 'bg-destructive'
                }`}
                aria-hidden="true"
              />
            </CardDescription>
            <CardTitle className="text-lg font-bold">
              {diagnostic?.enabled ? 'Sending Active' : 'Disabled'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground truncate">
            {diagnostic?.provider === 'resend' ? 'Resend Provider' : 'Local Adapter'}
          </CardContent>
        </Card>

        {/* Worker Queue Status */}
        <Card className="shadow-2xs">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Delivery Worker</span>
              <Server className="size-3.5 text-muted-foreground" aria-hidden="true" />
            </CardDescription>
            <CardTitle className="text-lg font-bold capitalize">
              {diagnostic?.worker_status?.toLowerCase() ?? 'Healthy'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground truncate">
            {diagnostic?.queued ? (
              <span className="text-amber-600 dark:text-amber-400 font-medium font-mono tabular-nums">
                {diagnostic.queued} queued in backlog
              </span>
            ) : (
              'Queue clear · Idle'
            )}
          </CardContent>
        </Card>

        {/* Environment */}
        <Card className="shadow-2xs">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Environment</span>
              <Badge variant="outline" className="text-[10px] font-mono uppercase py-0 px-1">
                {diagnostic?.environment ?? 'local'}
              </Badge>
            </CardDescription>
            <CardTitle className="text-lg font-bold capitalize">
              {diagnostic?.environment ?? 'Development'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground truncate font-mono">
            {diagnostic?.from
              ? diagnostic.from.replace(/<.*>/, '').trim() || 'Maevelle'
              : 'Maevelle'}
          </CardContent>
        </Card>

        {/* Webhooks Activity */}
        <Card className="shadow-2xs">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Last Webhook</span>
              <Activity className="size-3.5 text-muted-foreground" aria-hidden="true" />
            </CardDescription>
            <CardTitle className="text-base font-semibold truncate font-mono tabular-nums">
              {diagnostic?.last_webhook_at
                ? formatDateTime(diagnostic.last_webhook_at)
                : 'No Events'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {diagnostic?.webhookConfigured ? 'Svix Signed ✓' : 'Secret Missing'}
          </CardContent>
        </Card>

        {/* Reply-To Channel */}
        <Card className="shadow-2xs col-span-2 lg:col-span-1">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              <span>Customer Reply-To</span>
              <Mail className="size-3.5 text-muted-foreground" aria-hidden="true" />
            </CardDescription>
            <CardTitle className="text-xs font-semibold truncate text-primary font-mono">
              {diagnostic?.replyTo ?? 'maevelleBangladesh@gmail.com'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">Human support mailbox</CardContent>
        </Card>
      </section>

      {/* Deliverability Metrics & Operational Health */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Deliverability Snapshot */}
        <Card className="lg:col-span-8 shadow-2xs">
          <CardHeader className="pb-3 border-b bg-muted/20">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base">Today&apos;s Deliverability Snapshot</CardTitle>
                <CardDescription className="text-xs">
                  Real-time operational metrics for transactional delivery dispatches
                </CardDescription>
              </div>
              <RefreshButton
                size="icon-sm"
                variant="ghost"
                onRefresh={onRefresh}
                tooltip="Refresh metrics snapshot"
              />
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border bg-card p-3 shadow-2xs">
                <span className="text-xs text-muted-foreground">Delivered</span>
                <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {diagnostic?.today?.delivered ?? diagnostic?.delivered ?? 0}
                </p>
                <span className="text-[11px] text-muted-foreground">Successful handoffs</span>
              </div>
              <div className="rounded-lg border bg-card p-3 shadow-2xs">
                <span className="text-xs text-muted-foreground">Queued</span>
                <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
                  {diagnostic?.today?.queued ?? diagnostic?.queued ?? 0}
                </p>
                <span className="text-[11px] text-muted-foreground">Pending worker send</span>
              </div>
              <div className="rounded-lg border bg-card p-3 shadow-2xs">
                <span className="text-xs text-muted-foreground">Failed</span>
                <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-destructive">
                  {diagnostic?.today?.failed ?? diagnostic?.failed ?? 0}
                </p>
                <span className="text-[11px] text-muted-foreground">Technical send errors</span>
              </div>
              <div className="rounded-lg border bg-card p-3 shadow-2xs">
                <span className="text-xs text-muted-foreground">Bounced / Blocks</span>
                <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-purple-700 dark:text-purple-400">
                  {(diagnostic?.today?.bounced ?? 0) + (diagnostic?.suppressed ?? 0)}
                </p>
                <span className="text-[11px] text-muted-foreground">Rejected or Suppressed</span>
              </div>
            </div>

            {/* 7-Day Success Rate Indicator */}
            <div className="mt-5 rounded-lg border bg-muted/30 p-4">
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="font-semibold flex items-center gap-1.5 text-foreground">
                  <TrendingUp className="size-3.5 text-primary" aria-hidden="true" />
                  7-Day Delivery Success Ratio
                </span>
                <span className="font-bold text-sm font-mono tabular-nums text-foreground">
                  {diagnostic?.last_7_days?.success_rate != null
                    ? `${diagnostic.last_7_days.success_rate}%`
                    : '100%'}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-emerald-600 rounded-full transition-[width] duration-150 ease-out"
                  style={{
                    width: `${diagnostic?.last_7_days?.success_rate ?? 100}%`,
                  }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                <span>
                  Calculated from {diagnostic?.last_7_days?.total ?? 0} transactional dispatches
                </span>
                <span>Target: &gt; 98.5%</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Operational Health & Triage */}
        <Card className="lg:col-span-4 flex flex-col justify-between shadow-2xs">
          <CardHeader className="pb-3 border-b bg-muted/20">
            <CardTitle className="text-base">Operational Health</CardTitle>
            <CardDescription className="text-xs">
              Worker backlog and delivery triage status
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 pt-4 flex-1 text-xs">
            {diagnostic?.top_failure_reason ? (
              <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                <span className="font-semibold text-destructive flex items-center gap-1.5">
                  <AlertTriangle className="size-3.5" aria-hidden="true" /> Top Failure Reason
                </span>
                <p className="mt-1 font-mono font-medium text-foreground">
                  {diagnostic.top_failure_reason.code} ({diagnostic.top_failure_reason.count}{' '}
                  occurrences)
                </p>
              </div>
            ) : (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-emerald-800 dark:text-emerald-300">
                <p className="font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5" aria-hidden="true" /> No Systemic Failures
                </p>
                <p className="mt-0.5 text-muted-foreground text-[11px]">
                  All deliverability channels operating within normal thresholds.
                </p>
              </div>
            )}

            <div className="space-y-2 divide-y divide-border/60">
              <div className="flex justify-between py-1.5">
                <span className="text-muted-foreground">Active Suppressions:</span>
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  {diagnostic?.suppressed ?? 0}
                </span>
              </div>
              <div className="flex justify-between py-1.5">
                <span className="text-muted-foreground">Oldest Queued:</span>
                <span className="font-mono text-foreground tabular-nums">
                  {diagnostic?.oldest_queued_at
                    ? formatDateTime(diagnostic.oldest_queued_at)
                    : 'Queue Clear'}
                </span>
              </div>
              <div className="flex justify-between py-1.5">
                <span className="text-muted-foreground">Dev Recipient Override:</span>
                <span className="font-mono text-foreground truncate max-w-[140px]">
                  {diagnostic?.testRecipientOverride ?? 'Disabled'}
                </span>
              </div>
            </div>
          </CardContent>

          <div className="border-t p-3 flex gap-2 bg-muted/10">
            <Button
              size="sm"
              variant="outline"
              className="flex-1 text-xs h-8"
              onClick={() => onSelectTab('test-lab')}
            >
              <Zap className="mr-1.5 size-3.5 text-primary" aria-hidden="true" /> Test Lab
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="flex-1 text-xs h-8"
              onClick={() => onSelectTab('templates')}
            >
              Templates
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="flex-1 text-xs h-8"
              onClick={() => onSelectTab('policies')}
            >
              Policies
            </Button>
          </div>
        </Card>
      </div>

      {/* Recent Delivery Attention Table */}
      {recentFailures.length > 0 ? (
        <Card className="border-destructive/30 shadow-2xs">
          <CardHeader className="pb-3 border-b bg-destructive/5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="size-4 text-destructive" aria-hidden="true" />
                <CardTitle className="text-sm font-semibold text-destructive">
                  Recent Delivery Issues Requiring Attention ({recentFailures.length})
                </CardTitle>
              </div>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs text-primary"
                onClick={() => onSelectTab('activity')}
              >
                View all in Activity <ArrowRight className="ml-1 size-3" aria-hidden="true" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <Table density="compact">
              <TableHeader>
                <TableRow>
                  <TableHead className="hidden sm:table-cell w-36">Created</TableHead>
                  <TableHead>Event / Subject</TableHead>
                  <TableHead>Recipient</TableHead>
                  <TableHead className="hidden md:table-cell">Failure Code</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentFailures.slice(0, 5).map((row) => (
                  <TableRow
                    key={row.id}
                    className="cursor-pointer hover:bg-muted/40 transition-colors"
                    onClick={() => onInspectEmail(row)}
                  >
                    <TableCell className="hidden sm:table-cell font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                      {formatDateTime(row.created_at)}
                    </TableCell>
                    <TableCell>
                      <div className="font-medium text-xs text-foreground">
                        {eventDisplayLabels[row.notification_type] || row.notification_type}
                      </div>
                      {row.rendered_subject ? (
                        <p className="text-[11px] text-muted-foreground truncate max-w-[180px] sm:max-w-xs">
                          {row.rendered_subject}
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-foreground">
                      <span className="truncate max-w-[130px] sm:max-w-[180px] block">
                        {row.intended_recipient ?? 'No email on file'}
                      </span>
                    </TableCell>
                    <TableCell className="hidden md:table-cell font-mono text-xs text-destructive">
                      {row.failure_code || 'DELIVERY_ERROR'}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <EmailStatusBadge status={row.status} size="sm" />
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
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
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
