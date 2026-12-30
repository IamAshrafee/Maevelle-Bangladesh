'use client';

import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ADMIN_EASE } from '@/components/motion/motion-primitives';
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
  const [contextOpen, setContextOpen] = useState(false);

  const setView = useCallback(
    (nextView: WorkspaceView) => {
      setViewState(nextView);
      const params = new URLSearchParams(searchParams.toString());
      if (nextView === 'inbox') params.delete('view');
      else params.set('view', nextView);
      const query = params.toString();
      router.replace(query ? `/messaging?${query}` : '/messaging', { scroll: false });
    },
    [router, searchParams],
  );

  useEffect(() => {
    if (searchParams.has('facebook') || searchParams.has('instagram')) setViewState('settings');
  }, [searchParams]);

  const requestedConversationId = searchParams.get('conversationId');
  useEffect(() => {
    if (requestedConversationId && messaging.selectedConversationId !== requestedConversationId) {
      setViewState('inbox');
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

  return (
    <ImmersiveWorkspace>
      <header
        className={cn(
          'flex min-h-16 shrink-0 flex-col justify-center gap-2 border-b border-border bg-card px-3 py-2 sm:px-4 xl:flex-row xl:items-center xl:justify-between',
          view === 'inbox' && messaging.selectedConversationId && 'hidden lg:flex',
        )}
      >
        <div className="min-w-0">
          <h1 className="text-lg font-bold tracking-tight sm:text-xl">Messaging</h1>
          <p className="hidden text-xs text-muted-foreground sm:block">
            Customer conversations, collaboration, follow-ups, and operational controls.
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
      <div className="min-h-0 flex-1">
        <AnimatePresence initial={false} mode="wait">
          {view === 'inbox' ? (
            <motion.div
              key="workspace-inbox"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.12, ease: ADMIN_EASE }}
              className="grid h-full min-h-0 lg:grid-cols-[minmax(18rem,22rem)_minmax(0,1fr)] xl:grid-cols-[minmax(19rem,23rem)_minmax(28rem,1fr)_minmax(18rem,21rem)]"
            >
              <div className={cn('min-h-0', messaging.selectedConversationId && 'hidden lg:block')}>
                <InboxPane />
              </div>
              <div
                className={cn('min-h-0', !messaging.selectedConversationId && 'hidden lg:block')}
              >
                <ConversationPane onOpenContext={() => setContextOpen(true)} />
              </div>
              <div className="hidden min-h-0 border-l border-border xl:block">
                <CollaborationPanel key={messaging.selectedConversationId} />
              </div>
            </motion.div>
          ) : view === 'follow-ups' ? (
            <motion.div
              key="workspace-follow-ups"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14, ease: ADMIN_EASE }}
              className="h-full min-h-0"
            >
              <FollowUpsView onOpenConversation={() => setView('inbox')} />
            </motion.div>
          ) : view === 'reports' ? (
            <motion.div
              key="workspace-reports"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14, ease: ADMIN_EASE }}
              className="h-full min-h-0"
            >
              <ReportsView />
            </motion.div>
          ) : (
            <motion.div
              key="workspace-settings"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14, ease: ADMIN_EASE }}
              className="h-full min-h-0"
            >
              <SettingsView />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <Sheet open={contextOpen} onOpenChange={setContextOpen}>
        <SheetContent side="right" className="w-full p-0 sm:max-w-md">
          <SheetHeader className="sr-only">
            <SheetTitle>Customer context</SheetTitle>
            <SheetDescription>
              Customer commerce history and internal collaboration.
            </SheetDescription>
          </SheetHeader>
          <CollaborationPanel key={messaging.selectedConversationId} />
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
