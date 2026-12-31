'use client';

import {
  AlarmClockPlus,
  CalendarClock,
  Check,
  Clock3,
  Edit2,
  Facebook,
  Globe,
  Instagram,
  MessageCircle,
  Plus,
  RefreshCw,
  Sun,
  UserRound,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatDistanceToNowStrict } from 'date-fns';

import type {
  AgentAvailabilityView,
  ChannelKind,
  FollowUpView,
} from '@maevelle/contracts/messaging';
import { StatusBadge } from '@/components/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { EmptyState, ErrorState } from '@/components/ui/page-shell';
import { SearchInput } from '@/components/ui/search-input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { toast } from '@/components/ui/toast';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import * as api from './api';
import { FollowUpFormDialog } from './follow-up-form-dialog';
import { formatDateTime, isSameDay } from './format';
import { useMessaging } from './messaging-provider';

type FollowUpStatusFilter = 'PENDING' | 'COMPLETED' | 'CANCELLED';
type DueFilter = 'all' | 'overdue' | 'today';

function tomorrowTenAm(): Date {
  const next = new Date();
  next.setDate(next.getDate() + 1);
  next.setHours(10, 0, 0, 0);
  return next;
}

function channelBadgeMeta(kind?: ChannelKind | null) {
  if (kind === 'FACEBOOK') return { Icon: Facebook, label: 'Messenger', className: 'text-info' };
  if (kind === 'INSTAGRAM') return { Icon: Instagram, label: 'Instagram', className: 'text-primary' };
  return { Icon: Globe, label: 'Website', className: 'text-muted-foreground' };
}

function FollowUpContactChip({ item }: { item: FollowUpView }) {
  const { Icon, label, className } = channelBadgeMeta(item.channelKind);
  const name = item.contactDisplayName?.trim() || `${label} conversation`;
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <Icon className={cn('size-3.5 shrink-0', className)} aria-label={label} />
      <span className="truncate text-xs font-semibold text-foreground">{name}</span>
    </div>
  );
}

export function FollowUpsView({ onOpenConversation }: { onOpenConversation: () => void }) {
  const messaging = useMessaging();
  const [items, setItems] = useState<readonly FollowUpView[]>([]);
  const [statusFilter, setStatusFilter] = useState<FollowUpStatusFilter>('PENDING');
  const [mineOnly, setMineOnly] = useState(false);
  const [dueFilter, setDueFilter] = useState<DueFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [refreshing, setRefreshing] = useState(false);
  const [editingItem, setEditingItem] = useState<FollowUpView | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [agents, setAgents] = useState<readonly AgentAvailabilityView[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [reloadKey, setReloadKey] = useState(0);

  const cacheRef = useRef(new Map<string, readonly FollowUpView[]>());
  const agentsLoadedRef = useRef(false);

  const canManageFollowUps = messaging.capabilities.includes('messaging.follow_ups.manage');
  const canViewAgents = messaging.capabilities.includes('messaging.availability.view');
  const pendingCount = messaging.counts?.pendingFollowUps;
  const headerOverdueCount = mineOnly
    ? (messaging.counts?.myOverdueFollowUps ?? 0)
    : (messaging.counts?.overdueFollowUps ?? 0);

  const cacheKey = `${statusFilter}:${mineOnly}`;
  const reload = () => setReloadKey((key) => key + 1);

  function changeScope(status: FollowUpStatusFilter, mine: boolean) {
    if (status === statusFilter && mine === mineOnly) return;
    setStatusFilter(status);
    setMineOnly(mine);
    setSelectedIds(new Set());
    if (status !== 'PENDING') setDueFilter('all');
    const cached = cacheRef.current.get(`${status}:${mine}`);
    if (cached) {
      setItems(cached);
      setState('ready');
    } else {
      setState('loading');
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const cached = cacheRef.current.get(cacheKey);
    if (cached) {
      setItems(cached);
      setState('ready');
      setRefreshing(true);
    } else {
      setState('loading');
    }
    void Promise.all([
      api.listFollowUps({ status: statusFilter, mine: mineOnly, limit: 200 }, signal),
      agentsLoadedRef.current
        ? Promise.resolve(null)
        : (canViewAgents
            ? api.listEligibleAgents(signal)
            : api.getOwnAvailability(signal).then((agent) => (agent ? [agent] : []))
          ).catch(() => []),
    ])
      .then(([nextItems, eligibleAgents]) => {
        if (signal.aborted) return;
        cacheRef.current.set(cacheKey, nextItems);
        setItems(nextItems);
        if (eligibleAgents !== null) {
          agentsLoadedRef.current = true;
          setAgents(eligibleAgents);
        }
        setState('ready');
      })
      .catch(() => {
        if (!signal.aborted && !cached) setState('error');
      })
      .finally(() => {
        if (!signal.aborted) setRefreshing(false);
      });
    return () => controller.abort();
  }, [cacheKey, statusFilter, mineOnly, canViewAgents, pendingCount, reloadKey]);

  const agentById = useMemo(
    () => new Map(agents.map((agent) => [agent.membershipId, agent])),
    [agents],
  );

  const summary = useMemo(() => {
    const now = new Date();
    let overdue = 0;
    let dueToday = 0;
    for (const item of items) {
      if (item.status !== 'PENDING') continue;
      if (item.isOverdue) overdue += 1;
      else if (isSameDay(item.dueAt, now)) dueToday += 1;
    }
    return {
      total: items.length,
      overdue,
      dueToday,
    };
  }, [items]);

  async function transition(item: FollowUpView, status: 'COMPLETED' | 'CANCELLED') {
    const previous = items;
    setBusyId(item.id);
    // Optimistically remove from current list when status no longer matches active filter.
    const next = items.filter((candidate) => candidate.id !== item.id);
    setItems(next);
    cacheRef.current.set(cacheKey, next);
    try {
      await api.transitionFollowUp(item.id, item.version, status);
      toast.add({
        title: status === 'COMPLETED' ? 'Follow-up completed' : 'Follow-up cancelled',
        type: 'success',
      });
      cacheRef.current.delete(`${status}:${mineOnly}`);
      void messaging.refreshInbox();
    } catch (error) {
      setItems(previous);
      cacheRef.current.set(cacheKey, previous);
      toast.add({
        title: 'Follow-up was not updated',
        description: error instanceof Error ? error.message : 'Try again.',
        type: 'error',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function snoozeItem(item: FollowUpView, preset: '1h' | 'tomorrow') {
    if (!item.responsibleMembershipId) {
      setEditingItem(item);
      return;
    }
    setBusyId(item.id);
    const nextDue =
      preset === '1h'
        ? new Date(Math.max(Date.now(), new Date(item.dueAt).getTime()) + 60 * 60_000)
        : tomorrowTenAm();
    try {
      const updated = await api.updateFollowUp(item.id, item.version, {
        responsibleMembershipId: item.responsibleMembershipId,
        dueAt: nextDue.toISOString(),
        note: item.note,
      });
      const merged: FollowUpView = {
        ...updated,
        contactDisplayName: updated.contactDisplayName ?? item.contactDisplayName ?? null,
        channelKind: updated.channelKind ?? item.channelKind ?? null,
      };
      const nextList = items.map((candidate) => (candidate.id === item.id ? merged : candidate));
      setItems(nextList);
      cacheRef.current.set(cacheKey, nextList);
      toast.add({
        title: preset === '1h' ? 'Snoozed for 1 hour' : 'Snoozed to tomorrow 10 AM',
        type: 'success',
      });
      void messaging.refreshInbox();
    } catch (error) {
      toast.add({
        title: 'Could not snooze follow-up',
        description: error instanceof Error ? error.message : 'Try again.',
        type: 'error',
      });
    } finally {
      setBusyId(null);
    }
  }

  function toggleSelected(id: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function runBulkTransition(status: 'COMPLETED' | 'CANCELLED') {
    const targets = items.filter((item) => selectedIds.has(item.id) && item.status === 'PENDING');
    if (!targets.length) return;
    setBulkBusy(true);
    const succeededIds = new Set<string>();
    const results = await Promise.allSettled(
      targets.map(async (item) => {
        await api.transitionFollowUp(item.id, item.version, status);
        succeededIds.add(item.id);
      }),
    );
    const failed = results.filter((result) => result.status === 'rejected').length;
    if (succeededIds.size > 0) {
      const next = items.filter((item) => !succeededIds.has(item.id));
      setItems(next);
      cacheRef.current.set(cacheKey, next);
      cacheRef.current.delete(`${status}:${mineOnly}`);
      setSelectedIds(new Set());
      void messaging.refreshInbox();
    }
    toast.add({
      title:
        failed === 0
          ? `${succeededIds.size} follow-up${succeededIds.size === 1 ? '' : 's'} ${status === 'COMPLETED' ? 'completed' : 'cancelled'}`
          : `${succeededIds.size} updated, ${failed} failed`,
      type: failed === 0 ? 'success' : 'warning',
    });
    setBulkBusy(false);
  }

  async function runBulkSnooze(preset: '1h' | 'tomorrow') {
    const targets = items.filter(
      (item) =>
        selectedIds.has(item.id) &&
        item.status === 'PENDING' &&
        Boolean(item.responsibleMembershipId),
    );
    if (!targets.length) {
      toast.add({
        title: 'Selected follow-ups need an owner before snoozing',
        type: 'warning',
      });
      return;
    }
    setBulkBusy(true);
    const updatedById = new Map<string, FollowUpView>();
    const results = await Promise.allSettled(
      targets.map(async (item) => {
        const nextDue =
          preset === '1h'
            ? new Date(Math.max(Date.now(), new Date(item.dueAt).getTime()) + 60 * 60_000)
            : tomorrowTenAm();
        const updated = await api.updateFollowUp(item.id, item.version, {
          responsibleMembershipId: item.responsibleMembershipId!,
          dueAt: nextDue.toISOString(),
          note: item.note,
        });
        updatedById.set(item.id, {
          ...updated,
          contactDisplayName: updated.contactDisplayName ?? item.contactDisplayName ?? null,
          channelKind: updated.channelKind ?? item.channelKind ?? null,
        });
      }),
    );
    const failed = results.filter((result) => result.status === 'rejected').length;
    if (updatedById.size > 0) {
      const next = items.map((item) => updatedById.get(item.id) ?? item);
      setItems(next);
      cacheRef.current.set(cacheKey, next);
      setSelectedIds(new Set());
      void messaging.refreshInbox();
    }
    toast.add({
      title:
        failed === 0
          ? `${updatedById.size} follow-up${updatedById.size === 1 ? '' : 's'} snoozed`
          : `${updatedById.size} snoozed, ${failed} failed`,
      type: failed === 0 ? 'success' : 'warning',
    });
    setBulkBusy(false);
  }

  const filteredItems = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const now = new Date();
    return items
      .filter((item) => {
        if (statusFilter === 'PENDING') {
          if (dueFilter === 'overdue' && !item.isOverdue) return false;
          if (dueFilter === 'today' && (item.isOverdue || !isSameDay(item.dueAt, now))) return false;
        }
        if (!q) return true;
        const noteMatch = item.note?.toLowerCase().includes(q);
        const contactMatch = item.contactDisplayName?.toLowerCase().includes(q);
        const agentMatch = item.responsibleMembershipId
          ? agentById.get(item.responsibleMembershipId)?.displayName.toLowerCase().includes(q)
          : false;
        return Boolean(noteMatch || contactMatch || agentMatch);
      })
      .toSorted((left, right) => {
        if (statusFilter === 'PENDING' && left.isOverdue !== right.isOverdue) {
          return left.isOverdue ? -1 : 1;
        }
        return new Date(left.dueAt).getTime() - new Date(right.dueAt).getTime();
      });
  }, [items, searchQuery, dueFilter, statusFilter, agentById]);

  const selectablePending = useMemo(
    () =>
      statusFilter === 'PENDING' && canManageFollowUps
        ? filteredItems.filter((item) => item.status === 'PENDING')
        : [],
    [filteredItems, statusFilter, canManageFollowUps],
  );
  const allSelected =
    selectablePending.length > 0 &&
    selectablePending.every((item) => selectedIds.has(item.id));
  const selectedCount = useMemo(
    () => filteredItems.filter((item) => selectedIds.has(item.id)).length,
    [filteredItems, selectedIds],
  );

  const hasFilters = Boolean(searchQuery.trim() || dueFilter !== 'all');

  return (
    <div className="h-full overflow-y-auto bg-background p-3 [scrollbar-width:thin] [scrollbar-color:color-mix(in_srgb,var(--muted-foreground)_40%,transparent)_transparent] sm:p-5">
      <div className="mx-auto max-w-6xl space-y-4">
        {/* Page Header */}
        <div className="flex flex-col gap-2.5 border-b border-border/80 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold tracking-tight sm:text-xl">Follow-up Queue</h2>
              {headerOverdueCount > 0 && statusFilter === 'PENDING' ? (
                <Badge
                  variant="destructive"
                  className="min-w-[2ch] font-mono text-[10px] tabular-nums"
                >
                  {headerOverdueCount} overdue
                </Badge>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">
              Scheduled reminders and customer callbacks linked to conversations.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              className="size-9"
              onClick={reload}
              disabled={refreshing || state === 'loading'}
              aria-label="Refresh follow-ups"
              title="Refresh follow-ups"
            >
              <RefreshCw
                className={cn('size-4', (refreshing || state === 'loading') && 'animate-spin')}
              />
            </Button>
            {canManageFollowUps ? (
              <Button onClick={() => setCreateOpen(true)} size="sm" className="h-9 gap-1.5">
                <Plus className="size-4" />
                <span>Schedule</span>
              </Button>
            ) : null}
          </div>
        </div>

        {/* Compact KPI Summary Strip (Pending view) */}
        {statusFilter === 'PENDING' ? (
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <button
              type="button"
              aria-pressed={dueFilter === 'all'}
              onClick={() => setDueFilter('all')}
              className={cn(
                'rounded-xl border bg-card p-3 text-left shadow-2xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                dueFilter === 'all'
                  ? 'border-primary/40 bg-primary-subtle/30'
                  : 'border-border hover:bg-muted/40',
              )}
            >
              <p className="text-[11px] font-medium text-muted-foreground">Pending</p>
              <p className="mt-0.5 font-mono text-xl font-bold tabular-nums text-foreground">
                {summary.total}
              </p>
            </button>
            <button
              type="button"
              aria-pressed={dueFilter === 'overdue'}
              onClick={() =>
                setDueFilter((current) => (current === 'overdue' ? 'all' : 'overdue'))
              }
              className={cn(
                'rounded-xl border bg-card p-3 text-left shadow-2xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                dueFilter === 'overdue'
                  ? 'border-destructive/50 bg-destructive/10'
                  : summary.overdue > 0
                    ? 'border-destructive/30 hover:bg-destructive/5'
                    : 'border-border hover:bg-muted/40',
              )}
            >
              <p className="text-[11px] font-medium text-muted-foreground">Overdue</p>
              <p
                className={cn(
                  'mt-0.5 font-mono text-xl font-bold tabular-nums',
                  summary.overdue > 0 ? 'text-destructive' : 'text-foreground',
                )}
              >
                {summary.overdue}
              </p>
            </button>
            <button
              type="button"
              aria-pressed={dueFilter === 'today'}
              onClick={() => setDueFilter((current) => (current === 'today' ? 'all' : 'today'))}
              className={cn(
                'rounded-xl border bg-card p-3 text-left shadow-2xs transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                dueFilter === 'today'
                  ? 'border-primary/45 bg-primary-subtle/35'
                  : 'border-border hover:bg-muted/40',
              )}
            >
              <p className="text-[11px] font-medium text-muted-foreground">Due today</p>
              <p className="mt-0.5 font-mono text-xl font-bold tabular-nums text-foreground">
                {summary.dueToday}
              </p>
            </button>
          </div>
        ) : null}

        {/* Filter Bar */}
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-2.5 shadow-2xs sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="grid grid-flow-col auto-cols-fr gap-0.5 rounded-xl bg-muted/70 p-0.5"
              aria-label="Status filter"
            >
              {(['PENDING', 'COMPLETED', 'CANCELLED'] as const).map((status) => {
                const active = statusFilter === status;
                return (
                  <button
                    key={status}
                    type="button"
                    aria-pressed={active}
                    onClick={() => changeScope(status, mineOnly)}
                    className={cn(
                      'flex h-8 items-center justify-center gap-1 rounded-[10px] px-2.5 text-xs font-medium capitalize transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      active
                        ? 'bg-card text-foreground shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {status.toLowerCase()}
                  </button>
                );
              })}
            </div>

            <div
              className="grid grid-flow-col auto-cols-fr gap-0.5 rounded-xl bg-muted/70 p-0.5"
              aria-label="Scope filter"
            >
              <button
                type="button"
                aria-pressed={mineOnly}
                onClick={() => changeScope(statusFilter, true)}
                className={cn(
                  'h-8 rounded-[10px] px-2.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  mineOnly
                    ? 'bg-card text-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                Mine
              </button>
              <button
                type="button"
                aria-pressed={!mineOnly}
                onClick={() => changeScope(statusFilter, false)}
                className={cn(
                  'h-8 rounded-[10px] px-2.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  !mineOnly
                    ? 'bg-card text-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                All team
              </button>
            </div>
          </div>

          <SearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search customer, note, or staff…"
            aria-label="Filter follow-ups"
            className="h-9 w-full text-xs sm:h-8 sm:w-64"
          />
        </div>

        {/* Bulk Action Bar */}
        {statusFilter === 'PENDING' && canManageFollowUps && selectedCount > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/35 bg-primary-subtle/35 px-3 py-2 text-xs">
            <span className="font-mono font-semibold tabular-nums text-foreground">
              {selectedCount} selected
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                className="h-7 gap-1 bg-success px-2 text-xs text-success-foreground hover:bg-success/90"
                disabled={bulkBusy}
                onClick={() => void runBulkTransition('COMPLETED')}
              >
                <Check className="size-3.5" />
                <span>Done</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-7 gap-1 px-2 text-xs"
                disabled={bulkBusy}
                onClick={() => void runBulkSnooze('1h')}
              >
                <AlarmClockPlus className="size-3.5" />
                <span>+1h</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-7 gap-1 px-2 text-xs"
                disabled={bulkBusy}
                onClick={() => void runBulkSnooze('tomorrow')}
              >
                <Sun className="size-3.5" />
                <span>Tomorrow</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 gap-1 px-2 text-xs text-destructive hover:text-destructive"
                disabled={bulkBusy}
                onClick={() => void runBulkTransition('CANCELLED')}
              >
                <X className="size-3.5" />
                <span>Cancel</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-muted-foreground"
                disabled={bulkBusy}
                onClick={() => setSelectedIds(new Set())}
              >
                Clear
              </Button>
            </div>
          </div>
        ) : null}

        {/* Initial loading skeleton (only when no cached items exist) */}
        {state === 'loading' && !items.length ? (
          <div className="space-y-2.5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="space-y-2.5 rounded-xl border border-border bg-card p-3.5">
                <div className="flex items-start justify-between">
                  <div className="flex-1 space-y-1.5">
                    <Skeleton className="h-4 w-36" />
                    <Skeleton className="h-3 w-48" />
                  </div>
                  <Skeleton className="h-5 w-16 rounded-full" />
                </div>
                <Skeleton className="h-3.5 w-64 max-w-full" />
              </div>
            ))}
          </div>
        ) : null}

        {/* Error state */}
        {state === 'error' ? (
          <ErrorState
            title="Follow-ups unavailable"
            message="The follow-up queue could not be loaded."
            onRetry={reload}
            className="my-4"
          />
        ) : null}

        {/* Empty state */}
        {state === 'ready' && !filteredItems.length ? (
          <EmptyState
            icon={CalendarClock}
            title={
              hasFilters
                ? 'No matching follow-ups'
                : statusFilter === 'PENDING'
                  ? mineOnly
                    ? 'You are all caught up'
                    : 'No pending team follow-ups'
                  : `No ${statusFilter.toLowerCase()} follow-ups`
            }
            description={
              hasFilters
                ? 'Try clearing your search or overdue filter.'
                : statusFilter === 'PENDING'
                  ? 'Follow-up reminders scheduled from customer conversations appear here.'
                  : 'Items with this status appear here once processed.'
            }
            action={
              hasFilters ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearchQuery('');
                    setDueFilter('all');
                  }}
                >
                  Clear filters
                </Button>
              ) : undefined
            }
            className="my-4 border-0"
          />
        ) : null}

        {/* Desktop & Tablet Table */}
        {filteredItems.length ? (
          <div className={cn('hidden md:block', refreshing && 'opacity-75 transition-opacity duration-150')}>
            <Table
              density="comfortable"
              stickyHeader
              containerClassName="border border-border shadow-2xs"
            >
              <TableHeader sticky>
                <TableRow>
                  {statusFilter === 'PENDING' && canManageFollowUps ? (
                    <TableHead className="w-10 text-center">
                      <Checkbox
                        aria-label="Select all visible follow-ups"
                        checked={allSelected}
                        onCheckedChange={(checked) =>
                          setSelectedIds(
                            checked
                              ? new Set(selectablePending.map((item) => item.id))
                              : new Set(),
                          )
                        }
                      />
                    </TableHead>
                  ) : null}
                  <TableHead className="w-48">Due</TableHead>
                  <TableHead className="w-48">Conversation</TableHead>
                  <TableHead className="w-36">Owner</TableHead>
                  <TableHead>Note</TableHead>
                  <TableHead className="w-24 text-center">Status</TableHead>
                  <TableHead className="w-56 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredItems.map((item) => {
                  const agent = item.responsibleMembershipId
                    ? agentById.get(item.responsibleMembershipId)
                    : undefined;
                  const isPending = item.status === 'PENDING';
                  const isOverdue = isPending && item.isOverdue;
                  const busy = busyId === item.id || bulkBusy;
                  const selected = selectedIds.has(item.id);

                  return (
                    <TableRow
                      key={item.id}
                      className={cn(
                        'transition-colors duration-150',
                        isOverdue && 'bg-destructive/5 hover:bg-destructive/10',
                        selected && 'bg-primary-subtle/30',
                      )}
                    >
                      {statusFilter === 'PENDING' && canManageFollowUps ? (
                        <TableCell className="text-center align-top">
                          <Checkbox
                            aria-label={`Select follow-up for ${item.contactDisplayName || 'conversation'}`}
                            checked={selected}
                            onCheckedChange={() => toggleSelected(item.id)}
                          />
                        </TableCell>
                      ) : null}
                      <TableCell className="whitespace-nowrap align-top">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5 font-mono text-xs font-semibold tabular-nums">
                            <Clock3
                              className={cn(
                                'size-3.5 shrink-0',
                                isOverdue ? 'text-destructive' : 'text-muted-foreground',
                              )}
                            />
                            <span className={cn(isOverdue && 'text-destructive')}>
                              {formatDateTime(item.dueAt)}
                            </span>
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            {isOverdue ? (
                              <span className="font-medium text-destructive">
                                Overdue {formatDistanceToNowStrict(new Date(item.dueAt))}
                              </span>
                            ) : isPending ? (
                              <span>In {formatDistanceToNowStrict(new Date(item.dueAt))}</span>
                            ) : null}
                          </p>
                        </div>
                      </TableCell>

                      <TableCell className="align-top">
                        <button
                          type="button"
                          onClick={() => {
                            messaging.selectConversation(item.conversationId);
                            onOpenConversation();
                          }}
                          className="max-w-44 text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                        >
                          <FollowUpContactChip item={item} />
                        </button>
                      </TableCell>

                      <TableCell className="align-top">
                        <div className="flex items-center gap-2">
                          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                            <UserRound className="size-3.5" />
                          </span>
                          <span className="max-w-28 truncate text-xs font-medium">
                            {agent?.displayName ??
                              (item.responsibleMembershipId ? 'Assigned staff' : 'Unassigned')}
                          </span>
                        </div>
                      </TableCell>

                      <TableCell className="align-top">
                        {item.source === 'CUSTOMER_FEEDBACK' ? (
                          <Badge variant="outline" className="mb-1 text-[10px]">
                            Customer request
                          </Badge>
                        ) : null}
                        <p className="line-clamp-2 max-w-md whitespace-pre-wrap text-xs leading-relaxed text-foreground">
                          {item.note || (
                            <span className="italic text-muted-foreground">No note attached</span>
                          )}
                        </p>
                      </TableCell>

                      <TableCell className="text-center align-top">
                        {isOverdue ? (
                          <Badge variant="destructive" className="text-[10px] font-semibold">
                            Overdue
                          </Badge>
                        ) : (
                          <StatusBadge status={item.status} />
                        )}
                      </TableCell>

                      <TableCell className="text-right align-top">
                        <div className="flex items-center justify-end gap-1">
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-7 gap-1 px-2 text-xs"
                                  onClick={() => {
                                    messaging.selectConversation(item.conversationId);
                                    onOpenConversation();
                                  }}
                                />
                              }
                            >
                              <MessageCircle className="size-3.5" />
                              <span>Open</span>
                            </TooltipTrigger>
                            <TooltipContent>Open conversation</TooltipContent>
                          </Tooltip>

                          {isPending && canManageFollowUps ? (
                            <>
                              <DropdownMenu>
                                <DropdownMenuTrigger
                                  render={
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      className="size-7 text-muted-foreground hover:text-foreground"
                                      disabled={busy}
                                      aria-label="Snooze follow-up"
                                      title="Snooze follow-up"
                                    />
                                  }
                                >
                                  <AlarmClockPlus className="size-3.5" />
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-44">
                                  <DropdownMenuItem onClick={() => void snoozeItem(item, '1h')}>
                                    <AlarmClockPlus className="size-3.5" />
                                    Snooze +1 hour
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    onClick={() => void snoozeItem(item, 'tomorrow')}
                                  >
                                    <Sun className="size-3.5" />
                                    Tomorrow 10 AM
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem onClick={() => setEditingItem(item)}>
                                    <Edit2 className="size-3.5" />
                                    Custom time…
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>

                              <Tooltip>
                                <TooltipTrigger
                                  render={
                                    <Button
                                      size="sm"
                                      disabled={busy}
                                      className="h-7 gap-1 bg-success px-2 text-xs text-success-foreground hover:bg-success/90"
                                      aria-label="Mark follow-up completed"
                                      onClick={() => void transition(item, 'COMPLETED')}
                                    />
                                  }
                                >
                                  <Check className="size-3.5" />
                                  <span>Done</span>
                                </TooltipTrigger>
                                <TooltipContent>Mark completed</TooltipContent>
                              </Tooltip>

                              <Tooltip>
                                <TooltipTrigger
                                  render={
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      className="size-7"
                                      disabled={busy}
                                      aria-label="Edit or reschedule follow-up"
                                      onClick={() => setEditingItem(item)}
                                    />
                                  }
                                >
                                  <Edit2 className="size-3.5" />
                                </TooltipTrigger>
                                <TooltipContent>Edit or reschedule</TooltipContent>
                              </Tooltip>

                              <Tooltip>
                                <TooltipTrigger
                                  render={
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      className="size-7 text-muted-foreground hover:text-destructive"
                                      disabled={busy}
                                      aria-label="Cancel follow-up"
                                      onClick={() => void transition(item, 'CANCELLED')}
                                    />
                                  }
                                >
                                  <X className="size-3.5" />
                                </TooltipTrigger>
                                <TooltipContent>Cancel reminder</TooltipContent>
                              </Tooltip>
                            </>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        ) : null}

        {/* Mobile Cards */}
        {filteredItems.length ? (
          <div
            className={cn(
              'space-y-2.5 md:hidden',
              refreshing && 'opacity-75 transition-opacity duration-150',
            )}
            role="list"
            aria-label="Follow-up queue"
          >
            {filteredItems.map((item) => {
              const agent = item.responsibleMembershipId
                ? agentById.get(item.responsibleMembershipId)
                : undefined;
              const isPending = item.status === 'PENDING';
              const isOverdue = isPending && item.isOverdue;
              const busy = busyId === item.id || bulkBusy;
              const selected = selectedIds.has(item.id);

              return (
                <article
                  key={item.id}
                  role="listitem"
                  className={cn(
                    'space-y-2.5 rounded-xl border border-border bg-card p-3.5 shadow-2xs transition-colors duration-150',
                    isOverdue && 'border-destructive/40 bg-destructive/5',
                    selected && 'border-primary/45 bg-primary-subtle/30',
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2.5">
                      {isPending && canManageFollowUps ? (
                        <Checkbox
                          className="mt-0.5 shrink-0"
                          aria-label={`Select follow-up for ${item.contactDisplayName || 'conversation'}`}
                          checked={selected}
                          onCheckedChange={() => toggleSelected(item.id)}
                        />
                      ) : null}
                      <div className="min-w-0 space-y-1">
                        <FollowUpContactChip item={item} />
                        <div className="flex items-center gap-1.5 font-mono text-xs font-semibold tabular-nums">
                          <Clock3
                            className={cn(
                              'size-3.5 shrink-0',
                              isOverdue ? 'text-destructive' : 'text-muted-foreground',
                            )}
                          />
                          <span className={cn('truncate', isOverdue && 'text-destructive')}>
                            {formatDateTime(item.dueAt)}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          {isOverdue ? (
                            <span className="font-medium text-destructive">
                              Overdue {formatDistanceToNowStrict(new Date(item.dueAt))}
                            </span>
                          ) : isPending ? (
                            <span>In {formatDistanceToNowStrict(new Date(item.dueAt))}</span>
                          ) : null}
                          {' · '}
                          {agent?.displayName ??
                            (item.responsibleMembershipId ? 'Assigned' : 'Unassigned')}
                        </p>
                      </div>
                    </div>
                    {isOverdue ? (
                      <Badge variant="destructive" className="shrink-0 text-[10px] font-semibold">
                        Overdue
                      </Badge>
                    ) : (
                      <StatusBadge status={item.status} />
                    )}
                  </div>

                  {item.source === 'CUSTOMER_FEEDBACK' ? (
                    <Badge variant="outline" className="text-[10px]">
                      Customer request
                    </Badge>
                  ) : null}

                  {item.note ? (
                    <p className="rounded-lg bg-muted/40 p-2.5 text-[13px] leading-relaxed whitespace-pre-wrap text-foreground">
                      {item.note}
                    </p>
                  ) : null}

                  <div className="flex items-center gap-1.5 border-t border-border/60 pt-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-9 flex-1 gap-1.5 text-xs"
                      onClick={() => {
                        messaging.selectConversation(item.conversationId);
                        onOpenConversation();
                      }}
                    >
                      <MessageCircle className="size-3.5" />
                      <span>Open</span>
                    </Button>

                    {isPending && canManageFollowUps ? (
                      <>
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button
                                variant="outline"
                                size="icon"
                                className="size-9 shrink-0"
                                disabled={busy}
                                aria-label="Snooze follow-up"
                              />
                            }
                          >
                            <AlarmClockPlus className="size-4" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-44">
                            <DropdownMenuItem onClick={() => void snoozeItem(item, '1h')}>
                              <AlarmClockPlus className="size-3.5" />
                              Snooze +1 hour
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => void snoozeItem(item, 'tomorrow')}>
                              <Sun className="size-3.5" />
                              Tomorrow 10 AM
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={() => setEditingItem(item)}>
                              <Edit2 className="size-3.5" />
                              Custom time…
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                        <Button
                          size="icon"
                          className="size-9 shrink-0 bg-success text-success-foreground hover:bg-success/90"
                          disabled={busy}
                          aria-label="Mark follow-up completed"
                          onClick={() => void transition(item, 'COMPLETED')}
                        >
                          <Check className="size-4" />
                        </Button>
                        <Button
                          variant="outline"
                          size="icon"
                          className="size-9 shrink-0"
                          disabled={busy}
                          aria-label="Edit or reschedule follow-up"
                          onClick={() => setEditingItem(item)}
                        >
                          <Edit2 className="size-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-9 shrink-0 text-muted-foreground hover:text-destructive"
                          disabled={busy}
                          aria-label="Cancel follow-up"
                          onClick={() => void transition(item, 'CANCELLED')}
                        >
                          <X className="size-4" />
                        </Button>
                      </>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        ) : null}

        {editingItem ? (
          <FollowUpFormDialog
            mode="edit"
            item={editingItem}
            agents={agents}
            open={Boolean(editingItem)}
            onOpenChange={(open) => {
              if (!open) setEditingItem(null);
            }}
            onSaved={async () => {
              setEditingItem(null);
              reload();
              await messaging.refreshInbox();
            }}
          />
        ) : null}

        {createOpen ? (
          <FollowUpFormDialog
            mode="create"
            open={createOpen}
            onOpenChange={setCreateOpen}
            agents={agents}
            onSaved={async () => {
              setCreateOpen(false);
              reload();
              await messaging.refreshInbox();
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
