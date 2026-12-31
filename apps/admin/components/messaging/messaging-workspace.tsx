'use client';

import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { WorkspaceTabs, type WorkspaceTabItem } from '@/components/ui/workspace-tabs';
import { ImmersiveWorkspace } from '@/components/workspaces/immersive-workspace';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AvailabilityControl } from './availability-control';
import { CollaborationPanel } from './collaboration-panel';
import { ConversationPane } from './conversation-pane';
import { FollowUpsView } from './follow-ups-view';
import { InboxPane } from './inbox-pane';
import { MessagingProvider, useMessaging } from './messaging-provider';
import type { WorkspaceView } from './types';

const ReportsView = dynamic(() => import('./reports-view').then((module) => module.ReportsView), {
  loading: () => <WorkspaceLoader label="Loading reports…" />,
});
const SettingsView = dynamic(
  () => import('./settings-view').then((module) => module.SettingsView),
  { loading: () => <WorkspaceLoader label="Loading settings…" /> },
);

export function MessagingWorkspace() {
  return (
    <TooltipProvider delay={200}>
      <MessagingProvider>
        <MessagingWorkspaceContent />
      </MessagingProvider>
    </TooltipProvider>
  );
}

function resolveInitialView(searchParams: URLSearchParams): WorkspaceView {
  if (searchParams.has('facebook') || searchParams.has('instagram')) return 'settings';
  const raw = searchParams.get('view');
  if (raw === 'follow-ups' || raw === 'reports' || raw === 'settings' || raw === 'inbox') {
    return raw;
  }
  return 'inbox';
}

function MessagingWorkspaceContent() {
  const messaging = useMessaging();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [view, setViewState] = useState<WorkspaceView>(() => resolveInitialView(searchParams));
  // Cache visited views so switching tabs restores instantaneously with zero skeleton flash.
  const [mountedViews, setMountedViews] = useState<ReadonlySet<WorkspaceView>>(
    () => new Set([resolveInitialView(searchParams)]),
  );
  const [contextOpen, setContextOpen] = useState(false);

  const setView = useCallback(
    (nextView: WorkspaceView) => {
      setViewState(nextView);
      setMountedViews((current) => {
        if (current.has(nextView)) return current;
        const next = new Set(current);
        next.add(nextView);
        return next;
      });
      const params = new URLSearchParams(searchParams.toString());
      if (nextView === 'inbox') params.delete('view');
      else params.set('view', nextView);
      const query = params.toString();
      router.replace(query ? `/messaging?${query}` : '/messaging', { scroll: false });
    },
    [router, searchParams],
  );

  useEffect(() => {
    if (searchParams.has('facebook') || searchParams.has('instagram')) {
      setViewState('settings');
      setMountedViews((current) => (current.has('settings') ? current : new Set(current).add('settings')));
    }
  }, [searchParams]);

  const requestedConversationId = searchParams.get('conversationId');
  useEffect(() => {
    if (requestedConversationId && messaging.selectedConversationId !== requestedConversationId) {
      setViewState('inbox');
      setMountedViews((current) => (current.has('inbox') ? current : new Set(current).add('inbox')));
      messaging.selectConversation(requestedConversationId);
    }
  }, [requestedConversationId]);

  const visibleTabs: WorkspaceTabItem<WorkspaceView>[] = [
    {
      value: 'inbox',
      label: 'Inbox',
      icon: 'inbox',
      ...(messaging.counts?.unread ? { count: messaging.counts.unread } : {}),
    },
    ...(messaging.capabilities.includes('messaging.follow_ups.manage')
      ? [
          {
            value: 'follow-ups' as const,
            label: 'Follow-ups',
            icon: 'activity' as const,
            ...(messaging.counts?.overdueFollowUps
              ? { count: messaging.counts.overdueFollowUps }
              : {}),
          },
        ]
      : []),
    ...(messaging.capabilities.includes('messaging.reports.view')
      ? [{ value: 'reports' as const, label: 'Reports', icon: 'bar-chart' as const }]
      : []),
    ...(messaging.capabilities.includes('messaging.settings.manage')
      ? [{ value: 'settings' as const, label: 'Settings', icon: 'settings' as const }]
      : []),
  ];

  const inactivePaneClass =
    'pointer-events-none absolute inset-0 [content-visibility:hidden] supports-[not(content-visibility:hidden)]:hidden';

  return (
    <ImmersiveWorkspace>
      <header
        className={cn(
          'flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-3 py-1.5 sm:flex-nowrap sm:px-4',
          view === 'inbox' && messaging.selectedConversationId && 'hidden lg:flex',
        )}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <h1 className="truncate text-base font-bold tracking-tight sm:text-lg">Messaging</h1>
          <p className="hidden truncate text-xs text-muted-foreground 2xl:block">
            Conversations, follow-ups, and channels
          </p>
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <WorkspaceTabs
            items={visibleTabs}
            value={view}
            onValueChange={setView}
            maxVisible={5}
            variant="pill"
            ariaLabel="Messaging sections"
            className="min-w-0 flex-1"
          />
          <AvailabilityControl />
        </div>
      </header>
      <div className="relative min-h-0 w-full min-w-0 flex-1 overflow-x-hidden">
        {mountedViews.has('inbox') ? (
          <div
            aria-hidden={view !== 'inbox'}
            inert={view !== 'inbox'}
            className={cn(
              'grid h-full min-h-0 w-full min-w-0 grid-cols-1 overflow-x-hidden lg:grid-cols-[minmax(17rem,20.5rem)_minmax(0,1fr)] xl:grid-cols-[minmax(18rem,21rem)_minmax(26rem,1fr)_minmax(17.5rem,20rem)]',
              view !== 'inbox' && inactivePaneClass,
            )}
          >
            <div className={cn('min-h-0 min-w-0 overflow-x-hidden', messaging.selectedConversationId && 'hidden lg:block')}>
              <InboxPane />
            </div>
            <div
              className={cn('min-h-0 min-w-0 overflow-x-hidden', !messaging.selectedConversationId && 'hidden lg:block')}
            >
              <ConversationPane onOpenContext={() => setContextOpen(true)} />
            </div>
            <div className="hidden min-h-0 min-w-0 border-l border-border xl:block">
              <CollaborationPanel />
            </div>
          </div>
        ) : null}
        {mountedViews.has('follow-ups') ? (
          <div
            aria-hidden={view !== 'follow-ups'}
            inert={view !== 'follow-ups'}
            className={cn('h-full min-h-0', view !== 'follow-ups' && inactivePaneClass)}
          >
            <FollowUpsView onOpenConversation={() => setView('inbox')} />
          </div>
        ) : null}
        {mountedViews.has('reports') ? (
          <div
            aria-hidden={view !== 'reports'}
            inert={view !== 'reports'}
            className={cn('h-full min-h-0', view !== 'reports' && inactivePaneClass)}
          >
            <ReportsView
              onDrillDownInbox={(partial) => {
                messaging.setFilters({
                  scope: partial.scope ?? 'all',
                  sort: partial.sort ?? 'newest',
                  ...partial,
                });
                messaging.selectConversation(null);
                setView('inbox');
              }}
              onOpenFollowUps={() => setView('follow-ups')}
            />
          </div>
        ) : null}
        {mountedViews.has('settings') ? (
          <div
            aria-hidden={view !== 'settings'}
            inert={view !== 'settings'}
            className={cn('h-full min-h-0', view !== 'settings' && inactivePaneClass)}
          >
            <SettingsView />
          </div>
        ) : null}
      </div>
      <Sheet open={contextOpen} onOpenChange={setContextOpen}>
        <SheetContent side="right" className="w-full p-0 sm:max-w-md">
          <SheetHeader className="sr-only">
            <SheetTitle>Customer context</SheetTitle>
            <SheetDescription>
              Customer commerce history and internal collaboration.
            </SheetDescription>
          </SheetHeader>
          <CollaborationPanel />
        </SheetContent>
      </Sheet>
    </ImmersiveWorkspace>
  );
}

function WorkspaceLoader({ label }: { label: string }) {
  return (
    <div className="h-full overflow-y-auto bg-background p-4 sm:p-6" aria-label={label}>
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="space-y-2 border-b border-border/80 pb-4">
          <Skeleton className="h-6 w-44" />
          <Skeleton className="h-3.5 w-72 max-w-full" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    </div>
  );
}
