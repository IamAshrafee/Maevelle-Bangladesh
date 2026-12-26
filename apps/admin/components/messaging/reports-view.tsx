'use client';

import {
  CalendarClock,
  CheckCircle2,
  Clock3,
  Facebook,
  HelpCircle,
  Inbox,
  Instagram,
  MessageSquare,
  MessageSquareReply,
  MessageSquareText,
  RefreshCw,
  UsersRound,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { format, subDays } from 'date-fns';
import type { MessagingReportSummary } from '@maevelle/contracts/messaging';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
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

export function ReportsView() {
  const defaults = useMemo(
    () => ({
      from: format(subDays(new Date(), 30), 'yyyy-MM-dd'),
      to: format(new Date(), 'yyyy-MM-dd'),
    }),
    [],
  );
  const [range, setRange] = useState(defaults);
  const [report, setReport] = useState<MessagingReportSummary | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');

  async function load(customRange?: { from: string; to: string }) {
    const activeRange = customRange ?? range;
    setState('loading');
    try {
      const summary = await api.getReport({
        from: new Date(`${activeRange.from}T00:00:00`).toISOString(),
        to: new Date(`${activeRange.to}T23:59:59.999`).toISOString(),
      });
      setReport(summary);
      setState('ready');
    } catch {
      setState('error');
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function setPresetDays(days: number) {
    const next = {
      from: format(subDays(new Date(), days), 'yyyy-MM-dd'),
      to: format(new Date(), 'yyyy-MM-dd'),
    };
    setRange(next);
    void load(next);
  }

  if (state === 'error' && !report) {
    return (
      <ErrorState
        title="Report unavailable"
        message="The messaging report could not be loaded."
        onRetry={() => void load()}
        className="m-4"
      />
    );
  }

  const totals = report?.totals;

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6 bg-background">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Header & Date Controls */}
        <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between shadow-2xs">
          <div>
            <h2 className="text-xl font-bold tracking-tight">Messaging Analytics</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Service velocity, volume distribution, team workload, and resolution performance.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 bg-muted/40 p-1 rounded-lg border border-border">
              <label className="text-xs text-muted-foreground pl-1.5 font-medium">From</label>
              <Input
                type="date"
                value={range.from}
                onChange={(event) => setRange({ ...range, from: event.target.value })}
                className="h-8 text-xs font-mono w-32 border-0 bg-transparent shadow-none"
              />
              <span className="text-xs text-muted-foreground font-mono">→</span>
              <label className="text-xs text-muted-foreground font-medium">To</label>
              <Input
                type="date"
                value={range.to}
                onChange={(event) => setRange({ ...range, to: event.target.value })}
                className="h-8 text-xs font-mono w-32 border-0 bg-transparent shadow-none"
              />
              <Button size="sm" className="h-8 px-3 text-xs" onClick={() => void load()}>
                Apply
              </Button>
            </div>

            <div className="flex items-center gap-1">
              {[
                { label: '7d', days: 7 },
                { label: '30d', days: 30 },
                { label: '90d', days: 90 },
              ].map((preset) => (
                <Button
                  key={preset.label}
                  variant="outline"
                  size="sm"
                  onClick={() => setPresetDays(preset.days)}
                  className="h-8 px-2.5 text-xs font-mono"
                >
                  {preset.label}
                </Button>
              ))}
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => void load()}
                disabled={state === 'loading'}
                aria-label="Refresh report"
                className="h-8 w-8"
              >
                <RefreshCw className={cn('size-3.5', state === 'loading' && 'animate-spin')} />
              </Button>
            </div>
          </div>
        </div>

        {!report || !totals ? (
          <div className="space-y-6">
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
              'space-y-6 transition-opacity duration-150',
              state === 'loading' && 'opacity-60',
            )}
          >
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
                  <StatsDescription>Total threads in active range</StatsDescription>
                </StatsCard>

                <StatsCard>
                  <StatsTitle className="flex items-center gap-1.5">
                    <Clock3 className="size-3.5 text-primary" />
                    Avg. First Response
                  </StatsTitle>
                  <StatsValue>{duration(report.response.averageFirstResponseSeconds)}</StatsValue>
                  <StatsDescription>
                    {report.response.firstResponseCount} responses measured
                  </StatsDescription>
                </StatsCard>

                <StatsCard>
                  <StatsTitle className="flex items-center gap-1.5">
                    <CheckCircle2 className="size-3.5 text-success" />
                    Avg. Resolution Time
                  </StatsTitle>
                  <StatsValue>{duration(report.response.averageResolutionSeconds)}</StatsValue>
                  <StatsDescription>
                    {report.response.resolutionCount} resolved tickets
                  </StatsDescription>
                </StatsCard>

                <StatsCard>
                  <StatsTitle className="flex items-center gap-1.5">
                    <UsersRound className="size-3.5 text-primary" />
                    Active Team Agents
                  </StatsTitle>
                  <StatsValue>{report.byAgent.length}</StatsValue>
                  <StatsDescription>Team members with assignments</StatsDescription>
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
                  <StatsDescription>Staff replies sent</StatsDescription>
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
                  <StatsDescription>Awaiting first staff response</StatsDescription>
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

            {report.feedback ? (
              <Card className="shadow-2xs border-border">
                <CardHeader>
                  <CardTitle className="text-sm font-semibold">
                    Customer Satisfaction (CSAT)
                  </CardTitle>
                  <CardDescription className="text-xs">
                    One-tap post-conversation feedback from resolved and closed chats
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
                    Current lifecycle state of all recorded conversations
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
                    Operational task queue status across customer conversations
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
                        Scheduled for future action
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

            {/* Channel Breakdown & Team Workload Table */}
            <div className="grid gap-4 lg:grid-cols-2">
              {/* Channel Breakdown */}
              <Card className="shadow-2xs border-border">
                <CardHeader className="flex flex-row items-center justify-between pb-3">
                  <div>
                    <CardTitle className="text-sm font-semibold">Volume by Channel</CardTitle>
                    <CardDescription className="text-xs">
                      Inbound traffic per connected service
                    </CardDescription>
                  </div>
                  <Badge variant="outline" className="font-mono text-xs tabular-nums">
                    {report.byChannel.length} channel{report.byChannel.length === 1 ? '' : 's'}
                  </Badge>
                </CardHeader>
                <CardContent className="space-y-4">
                  {report.byChannel.map((item) => {
                    const max = Math.max(1, ...report.byChannel.map((row) => row.count));
                    const percentage = Math.round((item.count / (totals.total || 1)) * 100);

                    const channelIcon =
                      item.channelKind === 'FACEBOOK' ? (
                        <Facebook className="size-4 text-info" />
                      ) : item.channelKind === 'INSTAGRAM' ? (
                        <Instagram className="size-4 text-primary" />
                      ) : (
                        <MessageSquare className="size-4 text-primary" />
                      );

                    const channelLabel =
                      item.channelKind === 'FACEBOOK'
                        ? 'Facebook Messenger'
                        : item.channelKind === 'INSTAGRAM'
                          ? 'Instagram Direct'
                          : 'Website Live Chat';

                    return (
                      <div key={item.channelKind} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-2 font-medium">
                            {channelIcon}
                            {channelLabel}
                          </span>
                          <span className="font-mono tabular-nums text-muted-foreground">
                            {item.count} threads ({percentage}%)
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                          <div
                            className="h-full rounded-full bg-primary transition-[width] duration-300"
                            style={{ width: `${(item.count / max) * 100}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                  {!report.byChannel.length ? (
                    <p className="py-8 text-center text-xs text-muted-foreground">
                      No channel activity in this time range.
                    </p>
                  ) : null}
                </CardContent>
              </Card>

              {/* Agent Workload Table */}
              <Card className="shadow-2xs border-border">
                <CardHeader className="flex flex-row items-center justify-between pb-3">
                  <div>
                    <CardTitle className="text-sm font-semibold">
                      Staff Workload & Replies
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Assigned load and response throughput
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

function duration(seconds: number | null) {
  if (seconds === null) return '—';
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  return `${(seconds / 3600).toFixed(1)}h`;
}
