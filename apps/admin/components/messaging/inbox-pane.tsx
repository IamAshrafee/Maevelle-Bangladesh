'use client';

import {
  BadgeCheck,
  Bell,
  BellOff,
  CheckSquare2,
  ChevronsUp,
  Facebook,
  Filter,
  Instagram,
  MessageCircle,
  Search,
  Star,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';

import {
  MAX_MESSAGING_BULK_ITEMS,
  type ConversationPriority,
  type ConversationStatus,
} from '@maevelle/contracts/messaging';

import { StatusBadge } from '@/components/status-badge';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { EmptyState, ErrorState } from '@/components/ui/page-shell';
import { Skeleton } from '@/components/ui/skeleton';
import { SearchInput } from '@/components/ui/search-input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { toast } from '@/components/ui/toast';
import {
  readAdminSoundEnabled,
  readNotificationPermission,
  requestAdminNotificationPermission,
  saveAdminSoundEnabled,
} from './admin-notifications';
import * as api from './api';
import { formatCompactAge } from './format';
import { useMessaging } from './messaging-provider';
import type { ConversationScope, InboxFilters, InboxSort } from './types';
import type { InboxCounts } from '@maevelle/contracts/messaging';

const scopeOptions: readonly {
  value: ConversationScope;
  label: string;
  countKey: keyof InboxCounts;
}[] = [
  { value: 'mine', label: 'Mine', countKey: 'mine' },
  { value: 'unassigned', label: 'Unassigned', countKey: 'unassigned' },
  { value: 'all', label: 'All', countKey: 'all' },
];

const statuses: readonly ConversationStatus[] = ['NEW', 'OPEN', 'PENDING', 'RESOLVED', 'CLOSED'];
const priorities: readonly ConversationPriority[] = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];

function getInitials(name: string | null | undefined): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}

export function InboxPane() {
  const messaging = useMessaging();
  const [query, setQuery] = useState(messaging.filters.search ?? '');
  const deferredQuery = useDeferredValue(query.trim());
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draft, setDraft] = useState<InboxFilters>(messaging.filters);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(
    'unsupported',
  );
  useEffect(() => {
    setSoundEnabled(readAdminSoundEnabled());
    setNotifPermission(readNotificationPermission());
  }, []);
  const canViewAll = messaging.capabilities.includes('messaging.inbox.view_all');
  const canBulkStatus = messaging.capabilities.includes('messaging.status.manage');
  const canBulkPriority = messaging.capabilities.includes('messaging.priority.manage');
  const selectedVisibleCount = messaging.conversations.filter((item) => selected.has(item.id)).length;
  const bulkSelectionSize = Math.min(messaging.conversations.length, MAX_MESSAGING_BULK_ITEMS);

  useEffect(() => setSelected(new Set()), [messaging.filters]);

  useEffect(() => {
    if (messaging.filters.search === (deferredQuery || undefined)) return;
    const next = { ...messaging.filters };
    if (deferredQuery) next.search = deferredQuery;
    else delete next.search;
    messaging.setFilters(next);
  }, [deferredQuery]);

  const activeFilterCount = useMemo(
    () =>
      [
        messaging.filters.status,
        messaging.filters.channelKind,
        messaging.filters.customerType,
        messaging.filters.priority,
        messaging.filters.unread,
        messaging.filters.starred,
        messaging.filters.needsReply,
        messaging.filters.followUp,
        messaging.filters.tagId,
        messaging.filters.assignedMembershipId,
      ].filter(Boolean).length,
    [messaging.filters],
  );

  function setScope(scope: ConversationScope) {
    if (scope === messaging.filters.scope) return;
    messaging.setFilters({ ...messaging.filters, scope });
  }

  function toggleSelection(id: string) {
    if (!selected.has(id) && selectedVisibleCount >= MAX_MESSAGING_BULK_ITEMS) {
      toast.add({ title: `Select up to ${MAX_MESSAGING_BULK_ITEMS} conversations at a time`, type: 'warning' });
      return;
    }
    setSelected((current) => {
      const next = new Set(messaging.conversations.filter((item) => current.has(item.id)).map((item) => item.id));
      if (next.has(id)) next.delete(id);
      else if (next.size < MAX_MESSAGING_BULK_ITEMS) next.add(id);
      return next;
    });
  }

  async function bulk(action: Readonly<Record<string, unknown>>) {
    const items = messaging.conversations
      .filter((conversation) => selected.has(conversation.id))
      .map((conversation) => ({
        conversationId: conversation.id,
        version: conversation.version,
      }));
    if (!items.length) return;
    setBulkBusy(true);
    try {
      const outcomes = await api.bulkUpdateConversations(items, action);
      const failed = outcomes.filter((outcome) => !outcome.ok);
      toast.add({
        title: failed.length ? 'Bulk action partially completed' : 'Bulk action completed',
        description: failed.length
          ? `${outcomes.length - failed.length} updated; ${failed.length} need review.`
          : `${outcomes.length} conversations updated.`,
        type: failed.length ? 'warning' : 'success',
      });
      setSelected(new Set());
      await messaging.refreshInbox();
    } catch (error) {
      toast.add({
        title: 'Bulk action failed',
        description: error instanceof Error ? error.message : 'Try again.',
        type: 'error',
      });
    } finally {
      setBulkBusy(false);
    }
  }

  return (
    <section
      className="flex h-full min-h-0 flex-col border-r border-border bg-card"
      aria-label="Conversation inbox"
    >
      <div className="shrink-0 space-y-2 border-b border-border/80 px-3 pb-2.5 pt-3">
        <div className="flex items-center gap-2">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Search chats…"
            aria-label="Search conversations"
            className="h-9 flex-1 text-sm sm:h-8 sm:text-xs"
          />
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant={activeFilterCount ? 'secondary' : 'outline'}
                  size="icon"
                  onClick={() => {
                    setDraft(messaging.filters);
                    setFiltersOpen(true);
                  }}
                  aria-label="Open inbox filters"
                  className="relative size-9 shrink-0 sm:size-8"
                />
              }
            >
              <Filter className="size-4" />
              {activeFilterCount ? (
                <span className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-primary font-mono text-[10px] font-bold text-primary-foreground">
                  {activeFilterCount}
                </span>
              ) : null}
            </TooltipTrigger>
            <TooltipContent>Filter conversations</TooltipContent>
          </Tooltip>
        </div>

        {/* Segmented scope switcher */}
        <div
          className="grid grid-flow-col auto-cols-fr gap-0.5 rounded-xl bg-muted/70 p-0.5"
          aria-label="Inbox scope"
        >
          {scopeOptions.map((option) => {
            if (option.value === 'all' && !canViewAll) return null;
            const count = messaging.counts?.[option.countKey];
            const isActive = messaging.filters.scope === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={isActive}
                onClick={() => setScope(option.value)}
                className={cn(
                  'flex h-8 min-w-0 items-center justify-center gap-1 rounded-[10px] px-2 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  isActive
                    ? 'bg-card text-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <span className="truncate">{option.label}</span>
                {typeof count === 'number' ? (
                  <span
                    className={cn(
                      'min-w-[2ch] rounded-full px-1 font-mono text-[10px] tabular-nums',
                      isActive ? 'bg-muted text-foreground' : 'text-muted-foreground',
                    )}
                  >
                    {count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Quick channel pills + utility controls */}
        <div className="flex items-center justify-between gap-2">
          <div
            className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            role="group"
            aria-label="Filter by channel"
          >
            {(
              [
                { value: undefined, label: 'All' },
                { value: 'WEBSITE', label: 'Web', icon: MessageCircle },
                { value: 'FACEBOOK', label: 'FB', icon: Facebook },
                { value: 'INSTAGRAM', label: 'IG', icon: Instagram },
              ] as const
            ).map((option) => {
              const isActive = (messaging.filters.channelKind ?? undefined) === option.value;
              const Icon = 'icon' in option ? option.icon : null;
              return (
                <button
                  key={option.label}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() =>
                    messaging.setFilters(
                      optionalFilter(messaging.filters, 'channelKind', option.value),
                    )
                  }
                  className={cn(
                    'flex h-7 shrink-0 items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    isActive
                      ? 'border-primary/35 bg-primary-subtle text-primary'
                      : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  {Icon ? <Icon className="size-3" aria-hidden="true" /> : null}
                  {option.label}
                </button>
              );
            })}
          </div>
          <div className="flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground">
            <span
              className={cn(
                'mr-1 size-1.5 rounded-full',
                messaging.realtimeState === 'connected' ? 'bg-success' : 'bg-warning',
              )}
              title={
                messaging.realtimeState === 'connected'
                  ? 'Live updates connected'
                  : messaging.realtimeState === 'offline'
                    ? 'Offline'
                    : 'Reconnecting…'
              }
            />
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="size-7"
                    aria-label={soundEnabled ? 'Mute message sound' : 'Enable message sound'}
                    aria-pressed={soundEnabled}
                    onClick={() => {
                      const next = !soundEnabled;
                      setSoundEnabled(next);
                      saveAdminSoundEnabled(next);
                    }}
                  />
                }
              >
                {soundEnabled ? (
                  <Volume2 className="size-3.5 text-primary" />
                ) : (
                  <VolumeX className="size-3.5" />
                )}
              </TooltipTrigger>
              <TooltipContent>
                {soundEnabled ? 'New message sound on' : 'New message sound muted'}
              </TooltipContent>
            </Tooltip>
            {notifPermission !== 'unsupported' ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="size-7"
                      aria-label="Enable browser alerts"
                      aria-pressed={notifPermission === 'granted'}
                      onClick={() => {
                        if (notifPermission === 'granted') {
                          toast.add({
                            title: 'Browser alerts enabled',
                            description: 'Manage notification permissions in your browser settings.',
                            type: 'info',
                          });
                          return;
                        }
                        void requestAdminNotificationPermission().then((result) => {
                          setNotifPermission(result);
                          if (result === 'granted') {
                            toast.add({ title: 'Browser alerts enabled', type: 'success' });
                          }
                        });
                      }}
                    />
                  }
                >
                  {notifPermission === 'granted' ? (
                    <Bell className="size-3.5 text-primary" />
                  ) : (
                    <BellOff className="size-3.5" />
                  )}
                </TooltipTrigger>
                <TooltipContent>
                  {notifPermission === 'granted'
                    ? 'Desktop alerts enabled'
                    : notifPermission === 'denied'
                      ? 'Desktop alerts blocked in browser'
                      : 'Enable desktop alerts'}
                </TooltipContent>
              </Tooltip>
            ) : null}
            <Button
              variant={selectedVisibleCount ? 'secondary' : 'ghost'}
              size="icon-sm"
              className="size-7"
              aria-label={
                selectedVisibleCount === bulkSelectionSize
                  ? 'Clear selection'
                  : 'Select conversations'
              }
              title={
                messaging.conversations.length > bulkSelectionSize
                  ? `Select first ${bulkSelectionSize}`
                  : 'Select all visible'
              }
              onClick={() =>
                setSelected(
                  selectedVisibleCount === bulkSelectionSize
                    ? new Set()
                    : new Set(messaging.conversations.slice(0, bulkSelectionSize).map((item) => item.id)),
                )
              }
            >
              <CheckSquare2 className="size-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {selectedVisibleCount ? (
        <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-border bg-primary-subtle p-2">
          <span className="min-w-[10ch] px-1 text-xs font-medium tabular-nums">
            {selectedVisibleCount} selected
          </span>
          {canBulkStatus ? (
            <Button
              size="sm"
              variant="outline"
              disabled={bulkBusy}
              onClick={() => void bulk({ type: 'STATUS', status: 'RESOLVED' })}
            >
              Resolve
            </Button>
          ) : null}
          {canBulkPriority ? (
            <Button
              size="sm"
              variant="outline"
              disabled={bulkBusy}
              onClick={() => void bulk({ type: 'PRIORITY', priority: 'HIGH' })}
            >
              High priority
            </Button>
          ) : null}
          <Button variant="ghost" size="icon-sm" onClick={() => setSelected(new Set())}>
            <X className="size-4" />
            <span className="sr-only">Clear selection</span>
          </Button>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin] [scrollbar-color:color-mix(in_srgb,var(--muted-foreground)_40%,transparent)_transparent]">
        {messaging.inboxState === 'loading' && !messaging.conversations.length ? (
          <div className="divide-y divide-border/60">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="flex items-start gap-3 p-3.5">
                <Skeleton className="size-10 rounded-full shrink-0" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-3 w-12" />
                  </div>
                  <Skeleton className="h-3.5 w-3/4" />
                  <div className="flex gap-1.5 pt-1">
                    <Skeleton className="h-4 w-14 rounded-full" />
                    <Skeleton className="h-4 w-16 rounded-full" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : null}
        {messaging.inboxState === 'error' ? (
          <ErrorState
            title="Inbox unavailable"
            message={messaging.inboxError}
            onRetry={() => void messaging.refreshInbox()}
            className="m-3"
          />
        ) : null}
        {messaging.inboxState === 'ready' && !messaging.conversations.length ? (
          <EmptyState
            icon={Search}
            title={query || activeFilterCount ? 'No matching conversations' : 'No conversations here'}
            description={
              query || activeFilterCount
                ? 'Clear the search or adjust the active filters.'
                : 'New customer conversations will appear here automatically.'
            }
            action={
              query || activeFilterCount ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setQuery('');
                    messaging.setFilters({ scope: messaging.filters.scope, sort: 'newest' });
                  }}
                >
                  Reset filters
                </Button>
              ) : undefined
            }
            className="m-3 border-0"
          />
        ) : null}
        <div
          role="list"
          aria-label="Conversations"
          className={
            messaging.inboxState === 'loading' ? 'opacity-60 transition-opacity' : undefined
          }
        >
          {messaging.conversations.map((item, index) => {
            const active = item.id === messaging.selectedConversationId;
            const isSelected = selected.has(item.id);
            const isBelowFold = index >= 10;
            return (
              <div
                key={item.id}
                className={cn(
                  'group relative flex border-b border-border/60 transition-colors duration-150 before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-r-full before:transition-colors before:duration-150',
                  // Defer layout/paint strictly for rows below the initial fold.
                  isBelowFold && '[content-visibility:auto] [contain-intrinsic-size:auto_84px]',
                  active
                    ? 'bg-primary-subtle/80 before:bg-primary'
                    : item.unreadCount
                      ? 'bg-primary-subtle/25 before:bg-primary/60 hover:bg-muted/60'
                      : 'before:bg-transparent hover:bg-muted/60',
                )}
                role="listitem"
              >
                {selectedVisibleCount ? (
                  <div className="flex items-center pl-3">
                    <Checkbox
                      checked={isSelected}
                      onCheckedChange={() => toggleSelection(item.id)}
                      aria-label={`Select ${item.contact.displayName ?? 'conversation'}`}
                    />
                  </div>
                ) : null}
                <button
                  type="button"
                  onClick={() => messaging.selectConversation(item.id)}
                  className="min-w-0 flex-1 px-3 py-3 text-left transition-colors duration-100 active:bg-muted/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:py-2.5"
                  aria-current={active ? 'true' : undefined}
                >
                  <div className="flex items-center gap-3">
                    <div className="relative shrink-0">
                      <Avatar size="default" className="size-10 sm:size-9">
                        <AvatarFallback
                          className={cn(
                            'text-xs font-semibold',
                            item.contact.customerId
                              ? 'bg-primary-subtle text-primary ring-1 ring-primary/20'
                              : 'bg-muted text-muted-foreground',
                          )}
                        >
                          {getInitials(item.contact.displayName)}
                        </AvatarFallback>
                      </Avatar>
                      <span className="absolute -bottom-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full border border-border bg-card shadow-2xs">
                        {item.channel.kind === 'FACEBOOK' ? (
                          <Facebook className="size-2.5 text-info" />
                        ) : item.channel.kind === 'INSTAGRAM' ? (
                          <Instagram className="size-2.5 text-primary" />
                        ) : (
                          <MessageCircle className="size-2.5 text-primary" />
                        )}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1">
                          <span
                            className={cn(
                              'truncate text-[15px] leading-snug sm:text-[13.5px]',
                              item.unreadCount
                                ? 'font-semibold text-foreground'
                                : 'font-medium text-foreground',
                            )}
                          >
                            {item.contact.displayName ??
                              (item.channel.kind === 'FACEBOOK'
                                ? 'Facebook user'
                                : item.channel.kind === 'INSTAGRAM'
                                  ? 'Instagram user'
                                  : 'Website visitor')}
                          </span>
                          {item.contact.customerId ? (
                            <BadgeCheck
                              className="size-3.5 shrink-0 text-primary"
                              aria-label="Verified customer"
                            />
                          ) : null}
                          {item.isStarred ? (
                            <Star className="size-3 shrink-0 fill-warning text-warning" />
                          ) : null}
                        </div>
                        <time
                          className={cn(
                            'shrink-0 font-mono text-[11px] tabular-nums',
                            item.unreadCount
                              ? 'font-medium text-primary'
                              : 'text-muted-foreground',
                          )}
                        >
                          {item.lastMessage ? formatCompactAge(item.lastMessage.createdAt) : ''}
                        </time>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <p
                          className={cn(
                            'min-w-0 flex-1 truncate text-[13px] leading-snug sm:text-xs',
                            item.unreadCount
                              ? 'font-medium text-foreground/90'
                              : 'text-muted-foreground',
                          )}
                        >
                          {item.lastMessage?.direction === 'OUTBOUND' ? (
                            <span className="font-normal text-muted-foreground">You: </span>
                          ) : null}
                          {item.lastMessage?.preview || 'Conversation started'}
                        </p>
                        {item.unreadCount ? (
                          <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 font-mono text-[10px] font-semibold tabular-nums text-primary-foreground">
                            {item.unreadCount > 99 ? '99+' : item.unreadCount}
                          </span>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <StatusBadge status={item.status} />
                        {item.priority !== 'NORMAL' ? (
                          <Badge variant="outline" className="h-4 gap-0.5 px-1.5 text-[9px]">
                            <ChevronsUp className="size-2.5" /> {item.priority.toLowerCase()}
                          </Badge>
                        ) : null}
                        {item.followUp ? (
                          <Badge
                            variant="outline"
                            className={cn(
                              'h-4 px-1.5 text-[9px]',
                              item.followUp.isOverdue && 'border-destructive text-destructive',
                            )}
                          >
                            {item.followUp.isOverdue ? 'Overdue' : 'Follow-up'}
                          </Badge>
                        ) : null}
                        {item.tags?.slice(0, 1).map((tag) => (
                          <Badge
                            key={tag.id}
                            variant="outline"
                            className="h-4 max-w-20 truncate px-1.5 text-[9px]"
                          >
                            {tag.label}
                          </Badge>
                        ))}
                        {item.needsReply ? (
                          <span className="ml-auto inline-flex items-center gap-1 text-[10px] font-medium text-warning">
                            <span className="size-1.5 rounded-full bg-warning" />
                            Reply
                          </span>
                        ) : item.assignee?.displayName ? (
                          <span className="ml-auto truncate text-[10px] text-muted-foreground">
                            {item.assignee.displayName}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </button>
              </div>
            );
          })}
        </div>
        {messaging.hasMoreConversations ? (
          <div className="p-3">
            <Button
              variant="outline"
              className="w-full"
              onClick={() => void messaging.loadMoreConversations()}
            >
              Load more conversations
            </Button>
          </div>
        ) : null}
      </div>

      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
        <SheetContent
          side="bottom"
          className="max-h-[92dvh] rounded-t-2xl sm:inset-y-0 sm:left-auto sm:right-0 sm:h-full sm:max-h-none sm:w-96 sm:rounded-none sm:border-l"
        >
          <SheetHeader>
            <SheetTitle>Filter conversations</SheetTitle>
            <SheetDescription>
              Filters are applied to the authoritative inbox query.
            </SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4">
            <FilterSelect
              label="Status"
              value={draft.status ?? ''}
              onChange={(value) =>
                setDraft(
                  optionalFilter(
                    draft,
                    'status',
                    (value || undefined) as ConversationStatus | undefined,
                  ),
                )
              }
              options={statuses.map((value) => ({ value, label: value.toLowerCase() }))}
            />
            <FilterSelect
              label="Priority"
              value={draft.priority ?? ''}
              onChange={(value) =>
                setDraft(
                  optionalFilter(
                    draft,
                    'priority',
                    (value || undefined) as ConversationPriority | undefined,
                  ),
                )
              }
              options={priorities.map((value) => ({ value, label: value.toLowerCase() }))}
            />
            <FilterSelect
              label="Channel"
              value={draft.channelKind ?? ''}
              onChange={(value) =>
                setDraft(
                  optionalFilter(
                    draft,
                    'channelKind',
                    (value || undefined) as InboxFilters['channelKind'],
                  ),
                )
              }
              options={[
                { value: 'WEBSITE', label: 'Website' },
                { value: 'FACEBOOK', label: 'Facebook Messenger' },
                { value: 'INSTAGRAM', label: 'Instagram Direct' },
              ]}
            />
            <FilterSelect
              label="Visitor type"
              value={draft.customerType ?? ''}
              onChange={(value) =>
                setDraft(
                  optionalFilter(
                    draft,
                    'customerType',
                    (value || undefined) as InboxFilters['customerType'],
                  ),
                )
              }
              options={[
                { value: 'CUSTOMER', label: 'Verified customer' },
                { value: 'GUEST', label: 'Guest' },
              ]}
            />
            <FilterSelect
              label="Follow-up"
              value={draft.followUp ?? ''}
              onChange={(value) =>
                setDraft(
                  optionalFilter(
                    draft,
                    'followUp',
                    (value || undefined) as InboxFilters['followUp'],
                  ),
                )
              }
              options={[
                { value: 'pending', label: 'Pending' },
                { value: 'overdue', label: 'Overdue' },
                { value: 'none', label: 'None' },
              ]}
            />
            <FilterSelect
              label="Sort"
              value={draft.sort}
              onChange={(value) => setDraft({ ...draft, sort: value as InboxSort })}
              options={[
                { value: 'newest', label: 'Latest activity' },
                { value: 'oldest', label: 'Oldest waiting' },
                { value: 'priority', label: 'Priority' },
                { value: 'follow_up', label: 'Follow-up due' },
                { value: 'created_newest', label: 'Newest created' },
                { value: 'created_oldest', label: 'Oldest created' },
              ]}
              includeAny={false}
            />
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['unread', 'Unread'],
                  ['starred', 'Starred'],
                  ['needsReply', 'Needs reply'],
                ] as const
              ).map(([key, label]) => (
                <Button
                  key={key}
                  variant={draft[key as keyof InboxFilters] ? 'secondary' : 'outline'}
                  onClick={() =>
                    setDraft(optionalFilter(draft, key, draft[key] ? undefined : true))
                  }
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 border-t border-border p-4">
            <Button
              variant="outline"
              onClick={() => setDraft({ scope: draft.scope, sort: 'newest' })}
            >
              Reset
            </Button>
            <Button
              onClick={() => {
                const next = { ...draft };
                if (deferredQuery) next.search = deferredQuery;
                else delete next.search;
                messaging.setFilters(next);
                setFiltersOpen(false);
              }}
            >
              Apply filters
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </section>
  );
}

function optionalFilter<K extends keyof InboxFilters>(
  filters: InboxFilters,
  key: K,
  value: InboxFilters[K] | undefined,
): InboxFilters {
  const next = { ...filters };
  if (value === undefined) delete next[key];
  else next[key] = value;
  return next;
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  includeAny = true,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
  includeAny?: boolean;
}) {
  return (
    <label className="space-y-1.5 text-sm font-medium">
      <span>{label}</span>
      <NativeSelect value={value} onChange={(event) => onChange(event.target.value)}>
        {includeAny ? <NativeSelectOption value="">Any</NativeSelectOption> : null}
        {options.map((option) => (
          <NativeSelectOption key={option.value} value={option.value}>
            {option.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </label>
  );
}
