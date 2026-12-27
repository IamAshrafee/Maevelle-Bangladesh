'use client';

import {
  CalendarClock,
  Check,
  Clock3,
  Edit2,
  MessageCircle,
  Plus,
  RefreshCw,
  UserRound,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { formatDistanceToNowStrict } from 'date-fns';

import type {
  AgentAvailabilityView,
  ConversationSummary,
  FollowUpView,
} from '@maevelle/contracts/messaging';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { EmptyState, ErrorState } from '@/components/ui/page-shell';
import { SearchInput } from '@/components/ui/search-input';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusBadge } from '@/components/status-badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import * as api from './api';
import { formatDateTime, formatLocalDateTime, getFollowUpPresets } from './format';
import { useMessaging } from './messaging-provider';

type FollowUpStatusFilter = 'PENDING' | 'COMPLETED' | 'CANCELLED';

export function FollowUpsView({ onOpenConversation }: { onOpenConversation: () => void }) {
  const messaging = useMessaging();
  const [items, setItems] = useState<readonly FollowUpView[]>([]);
  const [statusFilter, setStatusFilter] = useState<FollowUpStatusFilter>('PENDING');
  const [mineOnly, setMineOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [editingItem, setEditingItem] = useState<FollowUpView | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [agents, setAgents] = useState<readonly AgentAvailabilityView[]>([]);
  const [reloadKey, setReloadKey] = useState(0);

  const canManageFollowUps = messaging.capabilities.includes('messaging.follow_ups.manage');
  const canViewAgents = messaging.capabilities.includes('messaging.availability.view');
  const pendingCount = messaging.counts?.pendingFollowUps;
  const overdueCount = mineOnly
    ? (messaging.counts?.myOverdueFollowUps ?? 0)
    : (messaging.counts?.overdueFollowUps ?? 0);

  const reload = () => setReloadKey((key) => key + 1);

  function changeScope(status: FollowUpStatusFilter, mine: boolean) {
    if (status === statusFilter && mine === mineOnly) return;
    setStatusFilter(status);
    setMineOnly(mine);
    setItems([]);
    setState('loading');
  }

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setState('loading');
    void Promise.all([
      api.listFollowUps({ status: statusFilter, mine: mineOnly, limit: 200 }, signal),
      (canViewAgents ? api.listEligibleAgents(signal) : api.getOwnAvailability(signal)
        .then((agent) => agent ? [agent] : [])).catch(() => []),
    ]).then(([nextItems, eligibleAgents]) => {
      if (signal.aborted) return;
      setItems(nextItems);
      setAgents(eligibleAgents);
      setState('ready');
    }).catch(() => {
      if (!signal.aborted) setState('error');
    });
    return () => controller.abort();
  }, [statusFilter, mineOnly, canViewAgents, pendingCount, reloadKey]);

  async function transition(item: FollowUpView, status: 'COMPLETED' | 'CANCELLED') {
    try {
      await api.transitionFollowUp(item.id, item.version, status);
      toast.add({
        title: status === 'COMPLETED' ? 'Follow-up completed' : 'Follow-up cancelled',
        type: 'success',
      });
      reload();
      await messaging.refreshInbox();
    } catch (error) {
      toast.add({
        title: 'Follow-up was not updated',
        description: error instanceof Error ? error.message : 'Try again.',
        type: 'error',
      });
    }
  }

  const filteredItems = useMemo(() => {
    if (!searchQuery.trim()) return items;
    const q = searchQuery.toLowerCase().trim();
    return items.filter((item) => {
      const noteMatch = item.note?.toLowerCase().includes(q);
      const agentMatch = agents
        .find((a) => a.membershipId === item.responsibleMembershipId)
        ?.displayName.toLowerCase()
        .includes(q);
      return Boolean(noteMatch || agentMatch);
    });
  }, [items, searchQuery, agents]);

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6 bg-background">
      <div className="mx-auto max-w-6xl space-y-4">
        {/* Workspace Page Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-border/80 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold tracking-tight">Follow-up Queue</h2>
              {overdueCount > 0 && statusFilter === 'PENDING' ? (
                <Badge variant="destructive" className="min-w-[2ch] font-mono text-[11px] tabular-nums">
                  {overdueCount} overdue
                </Badge>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Scheduled operational reminders and tasks linked to customer conversations.
            </p>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <Button
              variant="outline"
              size="icon"
              onClick={reload}
              disabled={state === 'loading'}
              aria-label="Refresh follow-ups"
              title="Refresh follow-ups"
            >
              <RefreshCw className={cn('size-4', state === 'loading' && 'animate-spin')} />
            </Button>
            {canManageFollowUps ? (
              <Button onClick={() => setCreateOpen(true)} className="gap-1.5">
                <Plus className="size-4" />
                Schedule follow-up
              </Button>
            ) : null}
          </div>
        </div>

        {/* Filter bar */}
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between shadow-2xs">
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="no-scrollbar flex max-w-full items-center overflow-x-auto rounded-lg border border-border bg-muted/30 p-0.5"
              aria-label="Status filter"
            >
              {(['PENDING', 'COMPLETED', 'CANCELLED'] as const).map((status) => (
                <Button
                  key={status}
                  variant={statusFilter === status ? 'secondary' : 'ghost'}
                  size="sm"
                  onClick={() => changeScope(status, mineOnly)}
                  className="capitalize h-8 shrink-0 text-xs font-medium"
                >
                  {status.toLowerCase()}
                  {status === 'PENDING' && overdueCount > 0 ? (
                    <Badge
                      variant="destructive"
                      className="ml-1 min-w-[2ch] px-1 py-0 text-[10px] tabular-nums font-mono"
                    >
                      {overdueCount}
                      <span className="sr-only"> overdue</span>
                    </Badge>
                  ) : null}
                </Button>
              ))}
            </div>

            <div
              className="no-scrollbar flex max-w-full items-center overflow-x-auto rounded-lg border border-border bg-muted/30 p-0.5"
              aria-label="Scope filter"
            >
              <Button
                variant={mineOnly ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => changeScope(statusFilter, true)}
                className="h-8 shrink-0 text-xs font-medium"
              >
                My follow-ups
              </Button>
              <Button
                variant={!mineOnly ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => changeScope(statusFilter, false)}
                className="h-8 shrink-0 text-xs font-medium"
              >
                All team
              </Button>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-64">
            <SearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Filter by note or agent…"
              className="h-8 text-xs"
            />
          </div>
        </div>

        {/* Loading skeleton */}
        {state === 'loading' && !items.length ? (
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="rounded-xl border border-border bg-card p-4 space-y-3">
                <div className="flex items-start justify-between">
                  <div className="space-y-1.5 flex-1">
                    <Skeleton className="h-4 w-36" />
                    <Skeleton className="h-3 w-48" />
                  </div>
                  <Skeleton className="h-5 w-20 rounded-full" />
                </div>
                <Skeleton className="h-3.5 w-64" />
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
            className="m-4"
          />
        ) : null}

        {/* Empty state */}
        {state === 'ready' && !filteredItems.length ? (
          <EmptyState
            icon={CalendarClock}
            title={
              searchQuery
                ? 'No matching follow-ups'
                : statusFilter === 'PENDING'
                  ? mineOnly
                    ? 'You are all caught up'
                    : 'No pending team follow-ups'
                  : `No ${statusFilter.toLowerCase()} follow-ups`
            }
            description={
              searchQuery
                ? 'Try a different search term or clear the filter.'
                : statusFilter === 'PENDING'
                  ? 'Follow-up reminders scheduled from customer conversations will appear here.'
                  : 'Items with this status will show here once processed.'
            }
            className="m-4 border-0"
          />
        ) : null}

        {/* Desktop & Tablet Table View */}
        {filteredItems.length ? (
          <div className="hidden md:block">
            <Table
              density="comfortable"
              stickyHeader
              containerClassName="border border-border shadow-2xs"
            >
              <TableHeader sticky>
                <TableRow>
                  <TableHead className="w-52">Due Date & Time</TableHead>
                  <TableHead className="w-48">Responsible Staff</TableHead>
                  <TableHead>Reminder Note</TableHead>
                  <TableHead className="w-28 text-center">Status</TableHead>
                  <TableHead className="w-44 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredItems.map((item) => {
                  const agent = agents.find((a) => a.membershipId === item.responsibleMembershipId);
                  const isPending = item.status === 'PENDING';
                  const isOverdue = isPending && item.isOverdue;

                  return (
                    <TableRow
                      key={item.id}
                      className={cn(
                        'transition-colors duration-150',
                        isOverdue && 'bg-destructive/5 hover:bg-destructive/10',
                      )}
                    >
                      {/* Due Time */}
                      <TableCell className="align-top whitespace-nowrap">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5 font-mono text-xs font-semibold tabular-nums">
                            <Clock3
                              className={cn(
                                'size-3.5',
                                isOverdue ? 'text-destructive' : 'text-muted-foreground',
                              )}
                            />
                            <span className={cn(isOverdue && 'text-destructive font-bold')}>
                              {formatDateTime(item.dueAt)}
                            </span>
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {isOverdue ? (
                              <span className="text-destructive font-medium">
                                Overdue by {formatDistanceToNowStrict(new Date(item.dueAt))}
                              </span>
                            ) : isPending ? (
                              <span>Due in {formatDistanceToNowStrict(new Date(item.dueAt))}</span>
                            ) : (
                              <span>Scheduled date</span>
                            )}
                          </div>
                        </div>
                      </TableCell>

                      {/* Responsible Staff */}
                      <TableCell className="align-top">
                        <div className="flex items-center gap-2">
                          <div className="grid size-6 place-items-center rounded-full bg-muted text-muted-foreground shrink-0">
                            <UserRound className="size-3.5" />
                          </div>
                          <span className="text-xs font-medium truncate max-w-36">
                            {agent?.displayName ?? (item.responsibleMembershipId ? 'Assigned staff' : 'Unassigned')}
                          </span>
                        </div>
                      </TableCell>

                      {/* Reminder Note */}
                      <TableCell className="align-top">
                        {item.source === 'CUSTOMER_FEEDBACK' ? (
                          <p className="mb-1 text-xs font-medium text-muted-foreground">Customer request</p>
                        ) : null}
                        <p className="text-xs text-foreground leading-relaxed whitespace-pre-wrap max-w-md line-clamp-3">
                          {item.note || (
                            <span className="text-muted-foreground italic">No note attached</span>
                          )}
                        </p>
                      </TableCell>

                      {/* Status */}
                      <TableCell className="align-top text-center">
                        {isOverdue ? (
                          <Badge variant="destructive" className="text-[10px] font-semibold">
                            Overdue
                          </Badge>
                        ) : (
                          <StatusBadge status={item.status} />
                        )}
                      </TableCell>

                      {/* Actions */}
                      <TableCell className="align-top text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-7 px-2 text-xs gap-1"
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
                            <TooltipContent>Open conversation in inbox</TooltipContent>
                          </Tooltip>

                          {isPending && canManageFollowUps ? (
                            <>
                              <Tooltip>
                                <TooltipTrigger
                                  render={
                                    <Button
                                      size="sm"
                                      className="h-7 px-2 text-xs gap-1 bg-success hover:bg-success/90 text-success-foreground"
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
                                      onClick={() => setEditingItem(item)}
                                    />
                                  }
                                >
                                  <Edit2 className="size-3.5" />
                                </TooltipTrigger>
                                <TooltipContent>Reschedule or edit note</TooltipContent>
                              </Tooltip>

                              <Tooltip>
                                <TooltipTrigger
                                  render={
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      className="size-7 text-muted-foreground hover:text-destructive"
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

        {/* Mobile Card List View */}
        {filteredItems.length ? (
          <div className="space-y-3 md:hidden" role="list" aria-label="Follow-up queue">
            {filteredItems.map((item) => {
              const agent = agents.find((a) => a.membershipId === item.responsibleMembershipId);
              const isPending = item.status === 'PENDING';
              const isOverdue = isPending && item.isOverdue;

              return (
                <article
                  key={item.id}
                  role="listitem"
                  className={cn(
                    'rounded-xl border border-border bg-card p-4 transition-colors duration-150 shadow-2xs space-y-3',
                    isOverdue && 'border-destructive/40 bg-destructive/5',
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 font-mono text-xs font-semibold tabular-nums">
                        <Clock3
                          className={cn(
                            'size-3.5',
                            isOverdue ? 'text-destructive' : 'text-muted-foreground',
                          )}
                        />
                        <span className={cn(isOverdue && 'text-destructive font-bold')}>
                          {formatDateTime(item.dueAt)}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {isOverdue ? (
                          <span className="text-destructive font-medium">
                            Overdue by {formatDistanceToNowStrict(new Date(item.dueAt))}
                          </span>
                        ) : isPending ? (
                          <span>Due in {formatDistanceToNowStrict(new Date(item.dueAt))}</span>
                        ) : null}
                      </p>
                    </div>
                    {isOverdue ? (
                      <Badge variant="destructive" className="text-[10px] font-semibold">
                        Overdue
                      </Badge>
                    ) : (
                      <StatusBadge status={item.status} />
                    )}
                  </div>

                  {agent || !item.responsibleMembershipId ? (
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <UserRound className="size-3.5" />
                      <span>{agent?.displayName ?? 'Unassigned'}</span>
                    </div>
                  ) : null}

                  {item.source === 'CUSTOMER_FEEDBACK' ? (
                    <p className="text-xs font-medium text-muted-foreground">Customer request</p>
                  ) : null}
                  {item.note ? (
                    <p className="text-xs text-foreground bg-muted/40 rounded-lg p-2.5 leading-relaxed whitespace-pre-wrap">
                      {item.note}
                    </p>
                  ) : null}

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/60">
                    <Button
                      variant="outline"
                      size="sm"
                      className="min-h-10 flex-1 text-xs gap-1.5"
                      onClick={() => {
                        messaging.selectConversation(item.conversationId);
                        onOpenConversation();
                      }}
                    >
                      <MessageCircle className="size-3.5" />
                      Open conversation
                    </Button>

                    {isPending && canManageFollowUps ? (
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          className="min-h-10 text-xs bg-success hover:bg-success/90 text-success-foreground px-3"
                          aria-label="Mark follow-up completed"
                          onClick={() => void transition(item, 'COMPLETED')}
                        >
                          <Check className="size-3.5" />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="min-h-10 px-3 text-xs"
                          aria-label="Reschedule or edit follow-up"
                          onClick={() => setEditingItem(item)}
                        >
                          <Edit2 className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="min-h-10 px-3 text-xs text-muted-foreground hover:text-destructive"
                          aria-label="Cancel follow-up"
                          onClick={() => void transition(item, 'CANCELLED')}
                        >
                          <X className="size-3.5" />
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        ) : null}

        {/* Edit / Reschedule Modal Dialog */}
        {editingItem ? (
          <RescheduleDialog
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

        {/* Schedule New Follow-up Dialog */}
        {createOpen ? (
          <ScheduleFollowUpDialog
            open={createOpen}
            onOpenChange={setCreateOpen}
            agents={agents}
            onCreated={async () => {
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

function ScheduleFollowUpDialog({
  open,
  onOpenChange,
  agents,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agents: readonly AgentAvailabilityView[];
  onCreated: () => Promise<void>;
}) {
  const [conversations, setConversations] = useState<readonly ConversationSummary[]>([]);
  const [conversationSearch, setConversationSearch] = useState('');
  const [conversationState, setConversationState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retry, setRetry] = useState(0);
  const [conversationId, setConversationId] = useState('');
  const [responsibleId, setResponsibleId] = useState(agents[0]?.membershipId ?? '');
  const [dueAt, setDueAt] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const presets = useMemo(() => getFollowUpPresets(), []);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setConversationState('loading');
    const timer = setTimeout(() => {
      const search = conversationSearch.trim();
      void api.listConversations({ sort: 'newest', ...(search ? { search } : {}) }, undefined, controller.signal)
        .then((page) => {
          if (controller.signal.aborted) return;
          setConversations(page.data);
          setConversationState('ready');
        })
        .catch(() => {
          if (!controller.signal.aborted) setConversationState('error');
        });
    }, conversationSearch ? 250 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, conversationSearch, retry]);

  useEffect(() => {
    if (!open) return;
    if (!dueAt && presets[1]) setDueAt(presets[1].value);
  }, [open, presets]);

  useEffect(() => {
    if (open && !responsibleId && agents[0]) {
      setResponsibleId(agents[0].membershipId);
    }
  }, [open, responsibleId, agents]);

  async function submit() {
    if (!conversationId || !responsibleId || !dueAt) return;
    setBusy(true);
    try {
      await api.createFollowUp(conversationId, {
        responsibleMembershipId: responsibleId,
        dueAt: new Date(dueAt).toISOString(),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      toast.add({ title: 'Follow-up reminder scheduled', type: 'success' });
      await onCreated();
    } catch (error) {
      toast.add({
        title: 'Could not schedule follow-up',
        description: error instanceof Error ? error.message : 'Try again.',
        type: 'error',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Schedule Follow-up Reminder</DialogTitle>
          <DialogDescription>
            Assign an actionable reminder to a customer conversation with clear team ownership.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Conversation select */}
          <div className="space-y-1.5 text-sm">
            <label htmlFor="follow-up-conversation" className="font-medium">Linked conversation</label>
            <SearchInput
              aria-label="Search conversations"
              placeholder="Search by customer, order, or message"
              value={conversationSearch}
              onChange={(value) => {
                setConversationId('');
                setConversationSearch(value);
              }}
            />
            <NativeSelect
              id="follow-up-conversation"
              value={conversationId}
              disabled={conversationState !== 'ready' || !conversations.length}
              onChange={(e) => setConversationId(e.target.value)}
            >
              <NativeSelectOption value="">
                {conversationState === 'loading' ? 'Loading conversations…' :
                  conversations.length ? 'Choose a conversation' : 'No matching conversations'}
              </NativeSelectOption>
              {conversations.map((c) => (
                <NativeSelectOption key={c.id} value={c.id}>
                  {c.contact.displayName ?? c.channel.name} ({c.channel.kind.toLowerCase()})
                </NativeSelectOption>
              ))}
            </NativeSelect>
            {conversationState === 'error' ? (
              <Button type="button" variant="outline" size="sm" onClick={() => setRetry((value) => value + 1)}>
                Retry loading conversations
              </Button>
            ) : null}
          </div>

          {/* Responsible agent */}
          {agents.length ? (
            <label className="block space-y-1.5 text-sm font-medium">
              <span>Responsible staff member</span>
              <NativeSelect
                value={responsibleId}
                onChange={(e) => setResponsibleId(e.target.value)}
              >
                {agents.map((agent) => (
                  <NativeSelectOption key={agent.membershipId} value={agent.membershipId}>
                    {agent.displayName} ({agent.effectiveStatus.toLowerCase()})
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
          ) : null}

          {/* Quick presets */}
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              Due timestamp presets:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {presets.map((preset) => (
                <Button
                  key={preset.label}
                  type="button"
                  variant={dueAt === preset.value ? 'secondary' : 'outline'}
                  size="xs"
                  onClick={() => setDueAt(preset.value)}
                  className="text-xs"
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          </div>

          {/* Due date picker */}
          <label className="block space-y-1.5 text-sm font-medium">
            <span>Custom date and time</span>
            <Input
              type="datetime-local"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
              className="font-mono text-xs"
            />
          </label>

          {/* Note */}
          <label className="block space-y-1.5 text-sm font-medium">
            <span>Reminder note</span>
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Call customer back about courier delivery update…"
              rows={3}
            />
          </label>
        </div>

        <DialogFooter className="sm:flex-row sm:justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!conversationId || !responsibleId || !dueAt || busy}
            onClick={() => void submit()}
          >
            <CalendarClock className="size-4" />
            Schedule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RescheduleDialog({
  item,
  agents,
  open,
  onOpenChange,
  onSaved,
}: {
  item: FollowUpView;
  agents: readonly AgentAvailabilityView[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => Promise<void>;
}) {
  const [responsibleId, setResponsibleId] = useState(item.responsibleMembershipId ?? '');
  const [dueAt, setDueAt] = useState(item.dueAt ? formatLocalDateTime(new Date(item.dueAt)) : '');
  const [note, setNote] = useState(item.note ?? '');
  const [busy, setBusy] = useState(false);
  const presets = useMemo(() => getFollowUpPresets(), []);

  async function submit() {
    if (!responsibleId || !dueAt) return;
    setBusy(true);
    try {
      await api.updateFollowUp(item.id, item.version, {
        responsibleMembershipId: responsibleId,
        dueAt: new Date(dueAt).toISOString(),
        note: note.trim() || null,
      });
      toast.add({ title: 'Follow-up updated successfully', type: 'success' });
      await onSaved();
    } catch (error) {
      toast.add({
        title: 'Could not update follow-up',
        description: error instanceof Error ? error.message : 'Try again.',
        type: 'error',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit & Reschedule Follow-up</DialogTitle>
          <DialogDescription>
            Update the responsible agent, due timestamp, or operational notes.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {agents.length ? (
            <label className="block space-y-1.5 text-sm font-medium">
              <span>Responsible staff member</span>
              <NativeSelect
                value={responsibleId}
                onChange={(event) => setResponsibleId(event.target.value)}
              >
                {agents.map((agent) => (
                  <NativeSelectOption key={agent.membershipId} value={agent.membershipId}>
                    {agent.displayName} ({agent.effectiveStatus.toLowerCase()})
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
          ) : null}

          {/* Quick presets */}
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">Quick due presets:</span>
            <div className="flex flex-wrap gap-1.5">
              {presets.map((preset) => (
                <Button
                  key={preset.label}
                  type="button"
                  variant={dueAt === preset.value ? 'secondary' : 'outline'}
                  size="xs"
                  onClick={() => setDueAt(preset.value)}
                  className="text-xs"
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          </div>

          <label className="block space-y-1.5 text-sm font-medium">
            <span>Due date and time</span>
            <Input
              type="datetime-local"
              value={dueAt}
              onChange={(event) => setDueAt(event.target.value)}
              className="font-mono text-xs"
            />
          </label>

          <label className="block space-y-1.5 text-sm font-medium">
            <span>Operational note</span>
            <Textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Operational reminder note…"
              rows={3}
            />
          </label>
        </div>

        <DialogFooter className="sm:flex-row sm:justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button disabled={!responsibleId || !dueAt || busy} onClick={() => void submit()}>
            Save changes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
