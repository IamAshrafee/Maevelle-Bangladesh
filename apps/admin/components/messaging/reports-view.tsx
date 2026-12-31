'use client';

import {
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Clock3,
  HelpCircle,
  Inbox,
  MessageSquareReply,
  MessageSquareText,
  RefreshCw,
  ShieldAlert,
  UsersRound,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChannelKind, MessagingReportSummary } from '@maevelle/contracts/messaging';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState, ErrorState } from '@/components/ui/page-shell';
import { Skeleton } from '@/components/ui/skeleton';
import { Stats, StatsCard, StatsDescription, StatsTitle, StatsValue } from '@/components/ui/stats';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useQueryParamsSync } from '@/lib/navigation/use-query-params-sync';
import { cn } from '@/lib/utils';
import * as api from './api';
import { formatMessagingDuration } from './format';
import { useMessaging } from './messaging-provider';
import { MessagingActivityChart } from './reports-activity-chart';
import { ReportsChannelBreakdown } from './reports-channel-breakdown';
import {
  defaultReportFilters,
  isValidReportDate,
  reportChannels,
  ReportsControls,
  type ReportFilters,
} from './reports-controls';
import { exportMessagingReportCsv } from './reports-export';
import { MessagingHourlyChart } from './reports-hourly-chart';
import type { InboxFilters } from './types';

function reportCacheKey(filters: ReportFilters) {
  return `${filters.from}|${filters.to}|${filters.channelKind}|${filters.assigneeMembershipId}`;
}

function parseInitialFilters(searchParams: URLSearchParams): ReportFilters {
  const defaults = defaultReportFilters();
  const fromParam = searchParams.get('reportFrom');
  const toParam = searchParams.get('reportTo');
  const channelParam = searchParams.get('reportChannel');
  const assigneeParam = searchParams.get('reportAssignee');
  const validChannel: ChannelKind | '' =
    channelParam === 'WEBSITE' || channelParam === 'FACEBOOK' || channelParam === 'INSTAGRAM'
      ? channelParam
      : '';
  return {
    from: fromParam && isValidReportDate(fromParam) ? fromParam : defaults.from,
    to: toParam && isValidReportDate(toParam) ? toParam : defaults.to,
    channelKind: validChannel,
    assigneeMembershipId: assigneeParam ?? '',
  };
}

function DeltaBadge({
  current,
  previous,
  invertGood = false,
  format = 'count',
}: {
  current: number | null;
  previous: number | null | undefined;
  invertGood?: boolean;
  format?: 'count' | 'duration';
}) {
  if (current === null || previous === null || previous === undefined) return null;
  if (current === previous) {
    return (
      <span className="font-mono text-[10px] tabular-nums text-muted-foreground">0% vs prev</span>
    );
  }
  const positive = current > previous;
  const good = invertGood ? !positive : positive;
  let label: string;
  if (format === 'duration') {
    const diff = Math.abs(current - previous);
    label = `${positive ? '+' : '−'}${formatMessagingDuration(diff)}`;
  } else if (previous === 0) {
    label = `+${current}`;
  } else {
    const pct = Math.round(((current - previous) / previous) * 100);
    label = `${pct > 0 ? '+' : ''}${pct}%`;
  }
  return (
    <span
      className={cn(
        'font-mono text-[10px] font-medium tabular-nums',
        good ? 'text-success' : 'text-warning',
      )}
    >
      {label} vs prev
    </span>
  );
}

export function ReportsView({
  onDrillDownInbox,
  onOpenFollowUps,
}: {
  onDrillDownInbox?: (partial: Partial<InboxFilters>) => void;
  onOpenFollowUps?: () => void;
}) {
  const messaging = useMessaging();
  const { searchParams, setParams } = useQueryParamsSync();
  const canViewReports = messaging.capabilities.includes('messaging.reports.view');

  const initialFilters = useMemo(() => parseInitialFilters(searchParams), []);
  const [draft, setDraft] = useState<ReportFilters>(initialFilters);
  const [applied, setApplied] = useState<ReportFilters>(initialFilters);
  const [result, setResult] = useState<{
    key: string;
    report: MessagingReportSummary;
    filters: ReportFilters;
  } | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const cacheRef = useRef(new Map<string, MessagingReportSummary>());

  const activeKey = reportCacheKey(applied);

  useEffect(() => {
    if (!canViewReports) return;
    const controller = new AbortController();
    const cached = cacheRef.current.get(activeKey);
    if (cached) {
      setResult({ key: activeKey, report: cached, filters: applied });
      setError(null);
      setState('ready');
      setRefreshing(true);
    } else if (result) {
      setRefreshing(true);
    } else {
      setState('loading');
    }
    void api
      .getReport(applied, controller.signal)
      .then((report) => {
        if (controller.signal.aborted) return;
        cacheRef.current.set(activeKey, report);
        setResult({ key: activeKey, report, filters: applied });
        setError(null);
        setState('ready');
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        setError({
          key: activeKey,
          message:
            failure instanceof Error ? failure.message : 'Try loading the messaging report again.',
        });
        if (!cached) setState('error');
      })
      .finally(() => {
        if (!controller.signal.aborted) setRefreshing(false);
      });
    return () => controller.abort();
  }, [activeKey, applied, refreshKey, canViewReports]);

  function applyFilters(next: ReportFilters) {
    const nextKey = reportCacheKey(next);
    setDraft(next);
    setApplied({ ...next });
    setParams({
      reportFrom: next.from,
      reportTo: next.to,
      reportChannel: next.channelKind || null,
      reportAssignee: next.assigneeMembershipId || null,
    });
    const cached = cacheRef.current.get(nextKey);
    if (cached) {
      setResult({ key: nextKey, report: cached, filters: next });
      setError(null);
      setState('ready');
    } else if (nextKey === activeKey) {
      setRefreshKey((value) => value + 1);
    }
  }

  if (!canViewReports) {
    return (
      <div className="h-full overflow-y-auto bg-background p-4 sm:p-6">
        <EmptyState
          icon={ShieldAlert}
          title="Reports access required"
          description="Ask an administrator for the messaging.reports.view permission to view analytics."
          className="mx-auto my-8 max-w-lg"
        />
      </div>
    );
  }

  // Never show mismatched stale numbers directly under an error for a different filter.
  const visibleResult = error && result && error.key !== result.key ? null : result;
  const report = visibleResult?.report;
  const totals = report?.totals;
  const comparison = report?.comparison;
  const staffReplies = totals ? Math.max(0, totals.outboundMessages - totals.providerReplies) : 0;

  return (
    <div className="h-full overflow-y-auto bg-background p-3 [scrollbar-width:thin] [scrollbar-color:color-mix(in_srgb,var(--muted-foreground)_40%,transparent)_transparent] sm:p-5">
      <div className="mx-auto max-w-6xl space-y-5">
        <ReportsControls
          draft={draft}
          applied={applied}
          onChange={setDraft}
          onApply={applyFilters}
          onRefresh={() => setRefreshKey((key) => key + 1)}
          onExport={() => {
            if (report && visibleResult) exportMessagingReportCsv(report, visibleResult.filters);
          }}
          canExport={Boolean(report)}
          assignees={report?.assigneeOptions ?? []}
          loading={refreshing || state === 'loading'}
        />

        {error ? (
          <ErrorState
            title="Report unavailable"
            message={error.message}
            onRetry={() => setRefreshKey((key) => key + 1)}
          />
        ) : null}

        {visibleResult ? (
          <p className="font-mono text-xs tabular-nums text-muted-foreground" aria-live="polite">
            Showing {visibleResult.filters.from} → {visibleResult.filters.to}
            {visibleResult.filters.channelKind
              ? ` · ${reportChannels[visibleResult.filters.channelKind]}`
              : ''}
            {visibleResult.filters.assigneeMembershipId
              ? ` · ${report?.assigneeOptions?.find((agent) => agent.membershipId === visibleResult.filters.assigneeMembershipId)?.displayName ?? 'Selected assignee'}`
              : ''}
          </p>
        ) : null}

        {!report || !totals ? (
          state === 'loading' ? (
            <div className="space-y-5" aria-label="Loading messaging report">
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="space-y-2 rounded-xl border border-border bg-card p-4">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-7 w-16" />
                    <Skeleton className="h-3 w-24" />
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="space-y-2 rounded-xl border border-border bg-card p-4">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-7 w-16" />
                    <Skeleton className="h-3 w-24" />
                  </div>
                ))}
              </div>
              <div className="h-64 rounded-xl border border-border bg-card p-4">
                <Skeleton className="h-full w-full" />
              </div>
            </div>
          ) : null
        ) : (
          <div className={cn('space-y-5 transition-opacity duration-150', refreshing && 'opacity-75')}>
            <MessagingActivityChart days={report.dailyActivity} />

            {/* Primary KPI Stats Grid */}
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Operational Velocity &amp; Scale
              </h3>
              <Stats className="grid-cols-2 lg:grid-cols-4">
                <StatsCard>
                  <StatsTitle className="flex items-center gap-1.5">
                    <MessageSquareText className="size-3.5 shrink-0 text-primary" />
                    <span className="truncate">Total Conversations</span>
                  </StatsTitle>
                  <StatsValue className="font-mono text-2xl tabular-nums">{totals.total}</StatsValue>
                  <StatsDescription className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                    <span>New threads in period</span>
                    <DeltaBadge
                      current={totals.total}
                      previous={comparison?.totalConversations}
                    />
                  </StatsDescription>
                </StatsCard>

                <StatsCard>
                  <StatsTitle className="flex items-center gap-1.5">
                    <Clock3 className="size-3.5 shrink-0 text-primary" />
                    <span className="truncate">Avg. First Response</span>
                  </StatsTitle>
                  <StatsValue className="font-mono text-2xl tabular-nums">
                    {formatMessagingDuration(report.response.averageFirstResponseSeconds)}
                  </StatsValue>
                  <StatsDescription className="space-y-0.5 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="font-mono tabular-nums">
                        {report.response.firstResponseCount} answered
                      </span>
                      <DeltaBadge
                        current={report.response.averageFirstResponseSeconds}
                        previous={comparison?.averageFirstResponseSeconds}
                        invertGood
                        format="duration"
                      />
                    </div>
                    {report.response.medianFirstResponseSeconds !== undefined &&
                    report.response.medianFirstResponseSeconds !== null ? (
                      <p className="font-mono tabular-nums text-muted-foreground">
                        Median {formatMessagingDuration(report.response.medianFirstResponseSeconds)} ·
                        P90 {formatMessagingDuration(report.response.p90FirstResponseSeconds ?? null)}
                      </p>
                    ) : null}
                  </StatsDescription>
                </StatsCard>

                <StatsCard>
                  <StatsTitle className="flex items-center gap-1.5">
                    <CheckCircle2 className="size-3.5 shrink-0 text-success" />
                    <span className="truncate">First Resolution</span>
                  </StatsTitle>
                  <StatsValue className="font-mono text-2xl tabular-nums">
                    {formatMessagingDuration(report.response.averageResolutionSeconds)}
                  </StatsValue>
                  <StatsDescription className="space-y-0.5 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="font-mono tabular-nums">
                        {report.response.resolutionCount} resolved
                      </span>
                      <DeltaBadge
                        current={report.response.averageResolutionSeconds}
                        previous={comparison?.averageResolutionSeconds}
                        invertGood
                        format="duration"
                      />
                    </div>
                    {report.response.medianResolutionSeconds !== undefined &&
                    report.response.medianResolutionSeconds !== null ? (
                      <p className="font-mono tabular-nums text-muted-foreground">
                        Median {formatMessagingDuration(report.response.medianResolutionSeconds)} ·
                        P90 {formatMessagingDuration(report.response.p90ResolutionSeconds ?? null)}
                      </p>
                    ) : null}
                  </StatsDescription>
                </StatsCard>

                <StatsCard>
                  <StatsTitle className="flex items-center gap-1.5">
                    <UsersRound className="size-3.5 shrink-0 text-primary" />
                    <span className="truncate">Active Staff</span>
                  </StatsTitle>
                  <StatsValue className="font-mono text-2xl tabular-nums">
                    {report.byAgent.length}
                  </StatsValue>
                  <StatsDescription className="text-[11px]">
                    With assignments or sent replies
                  </StatsDescription>
                </StatsCard>
              </Stats>
            </div>

            {/* Secondary KPIs */}
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Message Throughput &amp; Health
              </h3>
              <Stats className="grid-cols-2 lg:grid-cols-4">
                <StatsCard>
                  <StatsTitle className="flex items-center gap-1.5">
                    <Inbox className="size-3.5 shrink-0 text-primary" />
                    <span className="truncate">Inbound Messages</span>
                  </StatsTitle>
                  <StatsValue className="font-mono text-2xl tabular-nums">
                    {totals.inboundMessages}
                  </StatsValue>
                  <StatsDescription className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                    <span>From customers</span>
                    <DeltaBadge
                      current={totals.inboundMessages}
                      previous={comparison?.inboundMessages}
                    />
                  </StatsDescription>
                </StatsCard>

                <StatsCard>
                  <StatsTitle className="flex items-center gap-1.5">
                    <MessageSquareReply className="size-3.5 shrink-0 text-primary" />
                    <span className="truncate">Outbound Replies</span>
                  </StatsTitle>
                  <StatsValue className="font-mono text-2xl tabular-nums">
                    {totals.outboundMessages}
                  </StatsValue>
                  <StatsDescription className="space-y-0.5 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="font-mono tabular-nums">
                        {staffReplies} staff
                        {totals.providerReplies > 0
                          ? ` · ${totals.providerReplies} Meta`
                          : ''}
                      </span>
                      <DeltaBadge
                        current={totals.outboundMessages}
                        previous={comparison?.outboundMessages}
                      />
                    </div>
                  </StatsDescription>
                </StatsCard>

                <StatsCard
                  className={cn(
                    totals.unanswered > 0 && 'bg-warning/5',
                    onDrillDownInbox && 'cursor-pointer transition-colors hover:bg-muted/50',
                  )}
                  onClick={
                    onDrillDownInbox
                      ? () =>
                          onDrillDownInbox({
                            scope: 'all',
                            needsReply: true,
                            ...(visibleResult?.filters.channelKind
                              ? { channelKind: visibleResult.filters.channelKind }
                              : {}),
                          })
                      : undefined
                  }
                >
                  <StatsTitle className="flex items-center justify-between gap-1.5">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <HelpCircle
                        className={cn(
                          'size-3.5 shrink-0',
                          totals.unanswered > 0 ? 'text-warning' : 'text-primary',
                        )}
                      />
                      <span className="truncate">Unanswered</span>
                    </span>
                    {onDrillDownInbox ? (
                      <ArrowUpRight className="size-3 shrink-0 text-muted-foreground" />
                    ) : null}
                  </StatsTitle>
                  <StatsValue
                    className={cn(
                      'font-mono text-2xl tabular-nums',
                      totals.unanswered > 0 && 'font-bold text-warning',
                    )}
                  >
                    {totals.unanswered}
                  </StatsValue>
                  <StatsDescription className="text-[11px]">
                    Current queue across all dates
                  </StatsDescription>
                </StatsCard>

                <StatsCard>
                  <StatsTitle className="flex items-center gap-1.5">
                    <RefreshCw className="size-3.5 shrink-0 text-primary" />
                    <span className="truncate">Reopened</span>
                  </StatsTitle>
                  <StatsValue className="font-mono text-2xl tabular-nums">
                    {totals.reopened}
                  </StatsValue>
                  <StatsDescription className="text-[11px]">
                    Resumed after resolution
                  </StatsDescription>
                </StatsCard>
              </Stats>
            </div>

            {report.hourlyActivity ? <MessagingHourlyChart hours={report.hourlyActivity} /> : null}

            {report.feedback &&
            report.feedback.totalResponses > 0 &&
            (!visibleResult?.filters.channelKind ||
              visibleResult.filters.channelKind === 'WEBSITE') ? (
              <Card className="shadow-2xs border-border">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-semibold">
                    Customer Satisfaction (CSAT)
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Website Live Chat feedback submitted during the selected period (
                    <span className="font-mono tabular-nums">{report.feedback.totalResponses}</span>{' '}
                    responses)
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-lg border border-border p-3">
                      <p className="text-[11px] font-medium text-muted-foreground">Helpful Rate</p>
                      <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-success">
                        {report.feedback.helpfulRatePercent === null
                          ? '—'
                          : `${report.feedback.helpfulRatePercent}%`}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border p-3">
                      <p className="text-[11px] font-medium text-muted-foreground">Helpful</p>
                      <p className="mt-1 font-mono text-2xl font-bold tabular-nums">
                        {report.feedback.helpfulCount}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border p-3">
                      <p className="text-[11px] font-medium text-muted-foreground">
                        Needs Follow-up
                      </p>
                      <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-warning">
                        {report.feedback.needsFollowUpCount}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border p-3">
                      <p className="text-[11px] font-medium text-muted-foreground">Not Helpful</p>
                      <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-destructive">
                        {report.feedback.unhelpfulCount}
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ) : null}

            {/* Status Breakdown & Follow-ups */}
            <div className="grid gap-4 lg:grid-cols-2">
              <Card className="shadow-2xs border-border">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-semibold">
                    Conversation Status Distribution
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Current status of threads first messaged by customers in this period
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {(
                      [
                        {
                          label: 'New',
                          status: 'NEW',
                          count: totals.new,
                          color: 'text-info bg-info/10 border-info/20',
                        },
                        {
                          label: 'Open',
                          status: 'OPEN',
                          count: totals.open,
                          color: 'text-primary bg-primary/10 border-primary/20',
                        },
                        {
                          label: 'Pending',
                          status: 'PENDING',
                          count: totals.pending,
                          color: 'text-warning bg-warning/10 border-warning/20',
                        },
                        {
                          label: 'Resolved',
                          status: 'RESOLVED',
                          count: totals.resolved,
                          color: 'text-success bg-success/10 border-success/20',
                        },
                        {
                          label: 'Closed',
                          status: 'CLOSED',
                          count: totals.closed,
                          color: 'text-muted-foreground bg-muted/40 border-border',
                        },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        disabled={!onDrillDownInbox}
                        onClick={() =>
                          onDrillDownInbox?.({
                            scope: 'all',
                            status: item.status,
                            ...(visibleResult?.filters.channelKind
                              ? { channelKind: visibleResult.filters.channelKind }
                              : {}),
                          })
                        }
                        className={cn(
                          'rounded-xl border p-3 text-center transition-opacity duration-150',
                          onDrillDownInbox && 'cursor-pointer hover:opacity-85',
                          item.color,
                        )}
                      >
                        <p className="text-xs font-medium">{item.label}</p>
                        <p className="mt-1 font-mono text-2xl font-bold tabular-nums">
                          {item.count}
                        </p>
                      </button>
                    ))}
                  </div>
                </CardContent>
              </Card>

              <Card className="shadow-2xs border-border">
                <CardHeader className="pb-3">
                  <div className="flex items-center gap-2">
                    <CalendarClock className="size-4 text-primary" />
                    <CardTitle className="text-sm font-semibold">
                      Scheduled Follow-up Reminders
                    </CardTitle>
                  </div>
                  <CardDescription className="text-xs">
                    Current follow-up queue across matching conversations
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      disabled={!onOpenFollowUps}
                      onClick={() => onOpenFollowUps?.()}
                      className={cn(
                        'rounded-xl border border-border bg-muted/20 p-4 text-left transition-colors',
                        onOpenFollowUps && 'cursor-pointer hover:bg-muted/40',
                      )}
                    >
                      <p className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                        <span>Pending</span>
                        {onOpenFollowUps ? <ArrowUpRight className="size-3.5" /> : null}
                      </p>
                      <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums">
                        {totals.pendingFollowUps}
                      </p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Includes overdue reminders
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={!onOpenFollowUps}
                      onClick={() => onOpenFollowUps?.()}
                      className={cn(
                        'rounded-xl border p-4 text-left transition-colors',
                        totals.overdueFollowUps
                          ? 'border-destructive/40 bg-destructive/10'
                          : 'border-border bg-muted/20',
                        onOpenFollowUps && 'cursor-pointer hover:opacity-90',
                      )}
                    >
                      <p className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                        <span>Overdue</span>
                        {onOpenFollowUps ? <ArrowUpRight className="size-3.5" /> : null}
                      </p>
                      <p
                        className={cn(
                          'mt-1.5 font-mono text-2xl font-bold tabular-nums',
                          totals.overdueFollowUps ? 'text-destructive' : 'text-foreground',
                        )}
                      >
                        {totals.overdueFollowUps}
                      </p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Passed deadline without closure
                      </p>
                    </button>
                  </div>
                </CardContent>
              </Card>
            </div>

            <ReportsChannelBreakdown
              channels={report.byChannel}
              selectedChannel={visibleResult?.filters.channelKind ?? ''}
              {...(onDrillDownInbox
                ? {
                    onSelectChannel: (channelKind: ChannelKind) =>
                      onDrillDownInbox({ scope: 'all', channelKind }),
                  }
                : {})}
            />

            {/* Staff Workload Table */}
            <Card className="shadow-2xs border-border">
              <CardHeader className="flex flex-row items-center justify-between pb-3">
                <div>
                  <CardTitle className="text-sm font-semibold">
                    Staff Workload &amp; Replies
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Sorted by sent replies. Assigned, first response, and resolved reflect threads currently assigned to each staff member.
                  </CardDescription>
                </div>
                <Badge variant="outline" className="shrink-0 font-mono text-xs tabular-nums">
                  {report.byAgent.length} agent{report.byAgent.length === 1 ? '' : 's'}
                </Badge>
              </CardHeader>
              <CardContent className="p-0">
                <Table density="compact" containerClassName="border-0 rounded-none shadow-none">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Staff Member</TableHead>
                      <TableHead className="text-right">Assigned</TableHead>
                      <TableHead className="text-right">Resolved</TableHead>
                      <TableHead className="text-right">First Resp.</TableHead>
                      <TableHead className="text-right">Sent Replies</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {report.byAgent.map((agent) => (
                      <TableRow
                        key={agent.membershipId}
                        className={onDrillDownInbox ? 'cursor-pointer hover:bg-muted/50' : undefined}
                        onClick={
                          onDrillDownInbox
                            ? () =>
                                onDrillDownInbox({
                                  scope: 'all',
                                  assignedMembershipId: agent.membershipId,
                                })
                            : undefined
                        }
                      >
                        <TableCell className="text-xs font-medium">
                          <div className="flex items-center gap-2">
                            <Avatar size="sm">
                              <AvatarFallback className="text-[10px]">
                                {agent.displayName.slice(0, 2).toUpperCase()}
                              </AvatarFallback>
                            </Avatar>
                            <span className="max-w-36 truncate sm:max-w-48">
                              {agent.displayName}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums text-muted-foreground">
                          {agent.assigned}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums text-muted-foreground">
                          {agent.resolvedCount ?? '—'}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums text-muted-foreground">
                          {formatMessagingDuration(agent.averageFirstResponseSeconds ?? null)}
                        </TableCell>
                        <TableCell className="text-right">
                          <Badge variant="secondary" className="font-mono text-xs tabular-nums">
                            {agent.outboundMessages}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                    {!report.byAgent.length ? (
                      <TableRow>
                        <TableCell
                          colSpan={5}
                          className="py-8 text-center text-xs text-muted-foreground"
                        >
                          No staff reply activity recorded in this period.
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
