'use client';

import {
  CalendarClock,
  CheckCircle2,
  Clock3,
  HelpCircle,
  Inbox,
  MessageSquareReply,
  MessageSquareText,
  RefreshCw,
  UsersRound,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { MessagingReportSummary } from '@maevelle/contracts/messaging';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorState } from '@/components/ui/page-shell';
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
import { cn } from '@/lib/utils';
import * as api from './api';
import { defaultReportFilters, reportChannels, ReportsControls, type ReportFilters } from './reports-controls';
import { MessagingActivityChart } from './reports-activity-chart';
import { ReportsChannelBreakdown } from './reports-channel-breakdown';
import { formatMessagingDuration } from './format';

function reportCacheKey(filters: ReportFilters) {
  return `${filters.from}|${filters.to}|${filters.channelKind}|${filters.assigneeMembershipId}`;
}

export function ReportsView() {
  const [draft, setDraft] = useState(defaultReportFilters);
  const [applied, setApplied] = useState(draft);
  const [result, setResult] = useState<{ report: MessagingReportSummary; filters: ReportFilters } | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState('');
  const cacheRef = useRef(new Map<string, MessagingReportSummary>());

  useEffect(() => {
    const controller = new AbortController();
    const key = reportCacheKey(applied);
    const cached = cacheRef.current.get(key);
    if (cached) {
      setResult({ report: cached, filters: applied });
      setState('ready');
      setRefreshing(true);
    } else if (result) {
      setRefreshing(true);
    } else {
      setState('loading');
    }
    void api.getReport(applied, controller.signal)
      .then((report) => {
        if (controller.signal.aborted) return;
        cacheRef.current.set(key, report);
        setResult({ report, filters: applied });
        setError('');
        setState('ready');
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        if (!cached) {
          setError(failure instanceof Error ? failure.message : 'Try loading the messaging report again.');
          setState('error');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setRefreshing(false);
      });
    return () => controller.abort();
  }, [applied, refreshKey]);

  function applyFilters(next: ReportFilters) {
    setDraft(next);
    setApplied({ ...next });
    const cached = cacheRef.current.get(reportCacheKey(next));
    if (cached) {
      setResult({ report: cached, filters: next });
      setState('ready');
    }
  }

  const report = result?.report;
  const totals = report?.totals;

  return (
    <div className="h-full overflow-y-auto bg-background p-3 [scrollbar-width:thin] [scrollbar-color:color-mix(in_srgb,var(--muted-foreground)_40%,transparent)_transparent] sm:p-5">
      <div className="mx-auto max-w-6xl space-y-5">
        <ReportsControls
          draft={draft}
          onChange={setDraft}
          onApply={applyFilters}
          onRefresh={() => setRefreshKey((key) => key + 1)}
          assignees={report?.assigneeOptions ?? []}
          loading={refreshing || state === 'loading'}
        />
        {state === 'error' ? (
          <ErrorState
            title="Report unavailable"
            message={error}
            onRetry={() => setRefreshKey((key) => key + 1)}
          />
        ) : null}
        {result ? (
          <p className="text-xs text-muted-foreground font-mono tabular-nums" aria-live="polite">
            Showing {result.filters.from} → {result.filters.to}
            {result.filters.channelKind ? ` · ${reportChannels[result.filters.channelKind]}` : ''}
            {result.filters.assigneeMembershipId
              ? ` · ${report?.assigneeOptions?.find((agent) => agent.membershipId === result.filters.assigneeMembershipId)?.displayName ?? 'Selected assignee'}`
              : ''}
          </p>
        ) : null}

        {!report || !totals ? (
          state === 'loading' && <div className="space-y-6" aria-label="Loading messaging report">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="rounded-xl border border-border bg-card p-4 space-y-2">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-7 w-20" />
                  <Skeleton className="h-3 w-28" />
                </div>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="rounded-xl border border-border bg-card p-4 space-y-2">
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-7 w-20" />
                  <Skeleton className="h-3 w-28" />
                </div>
              ))}
            </div>
            <div className="h-64 rounded-xl border border-border bg-card p-4">
              <Skeleton className="h-full w-full" />
            </div>
          </div>
        ) : (
          <div
            className={cn(
              'space-y-5 transition-opacity duration-150',
              refreshing && 'opacity-75',
            )}
          >
            <MessagingActivityChart days={report.dailyActivity ?? []} />
            {/* Primary KPI Stats Grid */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                Operational Velocity & Scale
              </h3>
              <Stats className="grid-cols-2 lg:grid-cols-4">
                <StatsCard>
                  <StatsTitle className="flex items-center gap-1.5">
                    <MessageSquareText className="size-3.5 text-primary" />
                    Total Conversations
                  </StatsTitle>
                  <StatsValue>{totals.total ?? 0}</StatsValue>
                  <StatsDescription>Threads first messaged by customers during the period</StatsDescription>
                </StatsCard>

                <StatsCard>
                  <StatsTitle className="flex items-center gap-1.5">
                    <Clock3 className="size-3.5 text-primary" />
                    Avg. First Response
                  </StatsTitle>
                  <StatsValue>{formatMessagingDuration(report.response.averageFirstResponseSeconds)}</StatsValue>
                  <StatsDescription>
                    {report.response.firstResponseCount} threads answered by period end
                  </StatsDescription>
                </StatsCard>

                <StatsCard>
                  <StatsTitle className="flex items-center gap-1.5">
                    <CheckCircle2 className="size-3.5 text-success" />
                    Avg. Resolution Time
                  </StatsTitle>
                  <StatsValue>{formatMessagingDuration(report.response.averageResolutionSeconds)}</StatsValue>
                  <StatsDescription>
                    {report.response.resolutionCount} threads resolved or closed by period end
                  </StatsDescription>
                </StatsCard>

                <StatsCard>
                  <StatsTitle className="flex items-center gap-1.5">
                    <UsersRound className="size-3.5 text-primary" />
                    Staff with Activity
                  </StatsTitle>
                  <StatsValue>{report.byAgent.length}</StatsValue>
                  <StatsDescription>Staff with assignments or sent replies</StatsDescription>
                </StatsCard>
              </Stats>
            </div>

            {/* Secondary KPIs */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                Message Throughput & Health
              </h3>
              <Stats className="grid-cols-2 lg:grid-cols-4">
                <StatsCard>
                  <StatsTitle className="flex items-center gap-1.5">
                    <Inbox className="size-3.5 text-primary" />
                    Inbound Messages
                  </StatsTitle>
                  <StatsValue>{totals.inboundMessages ?? 0}</StatsValue>
                  <StatsDescription>Customer messages received</StatsDescription>
                </StatsCard>

                <StatsCard>
                  <StatsTitle className="flex items-center gap-1.5">
                    <MessageSquareReply className="size-3.5 text-primary" />
                    Outbound Replies
                  </StatsTitle>
                  <StatsValue>{totals.outboundMessages ?? 0}</StatsValue>
                  <StatsDescription>Sent via Maevelle or recorded in Meta history</StatsDescription>
                </StatsCard>

                <StatsCard
                  className={cn(
                    Boolean(totals.unanswered && totals.unanswered > 0) && 'bg-warning/5',
                  )}
                >
                  <StatsTitle className="flex items-center gap-1.5">
                    <HelpCircle
                      className={cn(
                        'size-3.5',
                        (totals.unanswered ?? 0) > 0 ? 'text-warning' : 'text-primary',
                      )}
                    />
                    Unanswered Threads
                  </StatsTitle>
                  <StatsValue
                    className={cn(
                      Boolean(totals.unanswered && totals.unanswered > 0) &&
                        'text-warning font-bold',
                    )}
                  >
                    {totals.unanswered ?? 0}
                  </StatsValue>
                  <StatsDescription>Current queue across all dates</StatsDescription>
                </StatsCard>

                <StatsCard>
                  <StatsTitle className="flex items-center gap-1.5">
                    <RefreshCw className="size-3.5 text-primary" />
                    Reopened Threads
                  </StatsTitle>
                  <StatsValue>{totals.reopened ?? 0}</StatsValue>
                  <StatsDescription>Resumed after previous resolution</StatsDescription>
                </StatsCard>
              </Stats>
            </div>

            {report.feedback && (!result?.filters.channelKind || result.filters.channelKind === 'WEBSITE') ? (
              <Card className="shadow-2xs border-border">
                <CardHeader>
                  <CardTitle className="text-sm font-semibold">
                    Customer Satisfaction (CSAT)
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Website Live Chat feedback submitted during the selected period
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
              {/* Status Breakdown Card */}
              <Card className="shadow-2xs border-border">
                <CardHeader>
                  <CardTitle className="text-sm font-semibold">
                    Conversation Status Distribution
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Current status of threads first messaged by customers during the selected period
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {[
                      {
                        label: 'New',
                        count: totals.new ?? 0,
                        color: 'text-info bg-info/10 border-info/20',
                      },
                      {
                        label: 'Open',
                        count: totals.open ?? 0,
                        color: 'text-primary bg-primary/10 border-primary/20',
                      },
                      {
                        label: 'Pending',
                        count: totals.pending ?? 0,
                        color: 'text-warning bg-warning/10 border-warning/20',
                      },
                      {
                        label: 'Resolved',
                        count: totals.resolved ?? 0,
                        color: 'text-success bg-success/10 border-success/20',
                      },
                      {
                        label: 'Closed',
                        count: totals.closed ?? 0,
                        color: 'text-muted-foreground bg-muted/40 border-border',
                      },
                    ].map((status) => (
                      <div
                        key={status.label}
                        className={cn(
                          'rounded-xl border p-3 text-center transition-colors',
                          status.color,
                        )}
                      >
                        <p className="text-xs font-medium">{status.label}</p>
                        <p className="mt-1 font-mono text-xl font-bold tabular-nums">
                          {status.count}
                        </p>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>

              {/* Follow-up Operations Card */}
              <Card className="shadow-2xs border-border">
                <CardHeader>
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
                    <div className="rounded-xl border border-border bg-muted/20 p-4">
                      <p className="text-xs text-muted-foreground font-medium">Pending Reminders</p>
                      <p className="mt-2 font-mono text-3xl font-bold tabular-nums">
                        {totals.pendingFollowUps ?? 0}
                      </p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Includes overdue reminders
                      </p>
                    </div>

                    <div
                      className={cn(
                        'rounded-xl border p-4 transition-colors',
                        totals.overdueFollowUps
                          ? 'border-destructive/40 bg-destructive/10'
                          : 'border-border bg-muted/20',
                      )}
                    >
                      <p className="text-xs text-muted-foreground font-medium">Overdue Reminders</p>
                      <p
                        className={cn(
                          'mt-2 font-mono text-3xl font-bold tabular-nums',
                          totals.overdueFollowUps ? 'text-destructive' : 'text-foreground',
                        )}
                      >
                        {totals.overdueFollowUps ?? 0}
                      </p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Passed deadline without closure
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>

            <ReportsChannelBreakdown
              channels={report.byChannel}
              selectedChannel={result?.filters.channelKind ?? ''}
            />

            <div className="space-y-4">
              {/* Agent Workload Table */}
              <Card className="shadow-2xs border-border">
                <CardHeader className="flex flex-row items-center justify-between pb-3">
                  <div>
                    <CardTitle className="text-sm font-semibold">
                      Staff Workload & Replies
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Current assignments for the selected conversations and replies credited to Maevelle staff
                    </CardDescription>
                  </div>
                  <Badge variant="outline" className="font-mono text-xs tabular-nums">
                    {report.byAgent.length} agent{report.byAgent.length === 1 ? '' : 's'}
                  </Badge>
                </CardHeader>
                <CardContent className="p-0">
                  <Table density="compact" containerClassName="border-0 rounded-none shadow-none">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Staff Member</TableHead>
                        <TableHead className="text-right">Assigned</TableHead>
                        <TableHead className="text-right">Outbound Replies</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {report.byAgent.map((agent) => (
                        <TableRow key={agent.membershipId}>
                          <TableCell className="font-medium text-xs">
                            <div className="flex items-center gap-2">
                              <Avatar size="sm">
                                <AvatarFallback className="text-[10px]">
                                  {agent.displayName.slice(0, 2).toUpperCase()}
                                </AvatarFallback>
                              </Avatar>
                              <span className="truncate max-w-40">{agent.displayName}</span>
                            </div>
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs tabular-nums text-muted-foreground">
                            {agent.assigned}
                          </TableCell>
                          <TableCell className="text-right">
                            <Badge variant="secondary" className="font-mono text-xs tabular-nums">
                              {agent.outboundMessages} replies
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                      {!report.byAgent.length ? (
                        <TableRow>
                          <TableCell
                            colSpan={3}
                            className="text-center py-8 text-xs text-muted-foreground"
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
          </div>
        )}
      </div>
    </div>
  );
}
