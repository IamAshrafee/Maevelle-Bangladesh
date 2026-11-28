'use client';

import { useEffect, useMemo, useReducer, useState } from 'react';
import { Plus } from 'lucide-react';
import {
  announcementLimits,
  announcementStatuses,
  type AdminAnnouncementDto,
  type AdminAnnouncementsDto,
  type AnnouncementMoveInput,
} from '@maevelle/contracts';
import { useAdminContext } from '@/components/admin-capabilities';
import { PromotionsNav } from '@/components/promotions/promotions-nav';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import {
  AdminPage,
  ErrorState,
  LoadingState,
  PageActions,
  PageHeader,
  PagePanel,
} from '@/components/ui/page-shell';
import { RefreshButton } from '@/components/ui/refresh-button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AnnouncementActionDialog, type AnnouncementAction } from './action';
import { announcementApi, announcementError, type AnnouncementFilter } from './api';
import { AnnouncementEditor, type AnnouncementEditorMode } from './editor';
import { AnnouncementDate, AnnouncementList } from './list';
import { StatusBadge } from '@/components/status-badge';
import { AnnouncementVersions, type AnnouncementVersionsTarget } from './versions';
import { AnnouncementSchedule } from './schedule-view';

export function AnnouncementsWorkspace() {
  const { organizationId, membershipId, isOwner, capabilities } = useAdminContext();
  const has = (capability: string) =>
    isOwner || capabilities.includes(`promotions.announcements.${capability}`);
  if (!organizationId || !has('view')) {
    return (
      <AdminPage>
        <ErrorState
          title="Access denied"
          message="You need permission to view Storefront announcements."
        />
      </AdminPage>
    );
  }
  return (
    <Workspace
      key={`${organizationId}:${membershipId}`}
      organizationId={organizationId}
      canEdit={has('edit')}
      canPublish={has('publish')}
    />
  );
}

type Result = { kind: 'ready'; data: AdminAnnouncementsDto } | { kind: 'error'; message: string };

function Workspace({
  organizationId,
  canEdit,
  canPublish,
}: {
  organizationId: string;
  canEdit: boolean;
  canPublish: boolean;
}) {
  const api = useMemo(() => announcementApi(organizationId), [organizationId]);
  const [activeTab, setActiveTab] = useState<'list' | 'schedule'>('list');
  const [filter, setFilter] = useState<AnnouncementFilter>('ALL');
  const [page, setPage] = useState(1);
  const [refresh, reload] = useReducer((value: number) => value + 1, 0);
  const [result, setResult] = useState<{ view: string; key: string; result: Result }>();
  const [editor, setEditor] = useState<AnnouncementEditorMode | null>(null);
  const [action, setAction] = useState<AnnouncementAction | null>(null);
  const [notice, setNotice] = useState('');
  const [moveError, setMoveError] = useState('');
  const [moving, setMoving] = useState(false);
  const [comparison, setComparison] = useState<AnnouncementVersionsTarget | null>(null);
  const view = `${page}:${filter}`;
  const key = `${view}:${refresh}`;
  const current = result?.key === key ? result.result : null;
  const data = result?.view === view && result.result.kind === 'ready' ? result.result.data : null;

  useEffect(() => {
    const controller = new AbortController();
    void api
      .list(page, filter, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResult({ view, key, result: { kind: 'ready', data } });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setResult({
            key,
            view,
            result: {
              kind: 'error',
              message: announcementError(error, 'Could not load announcements.'),
            },
          });
        }
      });
    return () => controller.abort();
  }, [api, page, filter, key, view]);

  useEffect(() => {
    if (activeTab !== 'list' || !data || !current || editor || action || comparison) return;
    const now = Date.now();
    const boundary = Math.min(
      ...[data.nextStartAt, ...data.visible.map(({ endsAt }) => endsAt)].flatMap((value) =>
        value && Date.parse(value) > now ? [Date.parse(value)] : [],
      ),
    );
    if (!Number.isFinite(boundary)) return;
    const timer = setTimeout(reload, Math.min(boundary - now + 100, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [activeTab, data, current, editor, action, comparison, reload]);

  async function move(item: AdminAnnouncementDto, direction: AnnouncementMoveInput['direction']) {
    if (moving || !current) return;
    setMoving(true);
    setMoveError('');
    setNotice('');
    try {
      await api.move(item.id, {
        version: item.version,
        direction,
        ...(filter === 'ALL' ? {} : { status: filter }),
      });
      setNotice('Display order updated.');
    } catch (error) {
      setMoveError(announcementError(error, 'Could not move the announcement.'));
    } finally {
      reload();
      setMoving(false);
    }
  }

  function finish(message: string, fromEditor = false) {
    setEditor(null);
    setAction(null);
    setNotice(message);
    setMoveError('');
    if (fromEditor) {
      setFilter('ALL');
      setPage(1);
    }
    reload();
  }

  return (
    <AdminPage variant="wide">
      <PageHeader
        title="Announcements"
        description="Publish and schedule messages above the Storefront navbar."
        actions={
          <PageActions>
            {activeTab === 'list' && (
              <RefreshButton
                onRefresh={reload}
                loading={!current}
                tooltip="Refresh announcements"
              />
            )}
            {canEdit && (
              <Button onClick={() => setEditor({ kind: 'create' })}>
                <Plus data-icon="inline-start" />
                New announcement
              </Button>
            )}
          </PageActions>
        }
      />
      <PromotionsNav />
      {notice && (
        <Alert role="status" className="border-success/35">
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}
      {moveError && (
        <ErrorState
          title="Announcement order could not be changed"
          message={moveError}
          onRetry={reload}
        />
      )}
      <Tabs
        value={activeTab}
        onValueChange={(value) => setActiveTab(value === 'schedule' ? 'schedule' : 'list')}
        className="gap-4"
      >
        <TabsList aria-label="Announcement views" variant="line">
          <TabsTrigger value="list">All announcements</TabsTrigger>
          <TabsTrigger value="schedule">Schedule</TabsTrigger>
        </TabsList>
        <TabsContent value="list" className="min-w-0">
          <div className="space-y-5">
            {data && (
              <StorefrontStatus
                data={data}
                onVisibility={
                  canPublish
                    ? () => setAction({ kind: 'visibility', settings: data.settings })
                    : undefined
                }
              />
            )}
            <section aria-label="Announcement worklist" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-semibold">All announcements</h2>
                <NativeSelect
                  aria-label="Filter by status"
                  value={filter}
                  onChange={(event) => {
                    setFilter(event.target.value as AnnouncementFilter);
                    setPage(1);
                  }}
                >
                  <NativeSelectOption value="ALL">All statuses</NativeSelectOption>
                  {announcementStatuses.map((status) => (
                    <NativeSelectOption key={status} value={status}>
                      {status[0]}
                      {status.slice(1).toLowerCase()}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
              {canPublish && (
                <p className="text-xs text-muted-foreground">
                  Moves follow the current filter. Select Live to reorder messages eligible for the
                  Storefront.
                </p>
              )}
              {!current && !data && <LoadingState message="Loading announcements…" />}
              {current?.kind === 'error' && (
                <ErrorState
                  title="Announcements unavailable"
                  message={current.message}
                  onRetry={reload}
                />
              )}
              {data && (
                <AnnouncementList
                  data={data}
                  canEdit={canEdit}
                  canPublish={canPublish}
                  movePending={moving || !current}
                  onEditor={setEditor}
                  onAction={setAction}
                  onMove={(item, direction) => void move(item, direction)}
                  onCompare={setComparison}
                  onPage={setPage}
                />
              )}
            </section>
          </div>
        </TabsContent>
        <TabsContent value="schedule" className="min-w-0">
          {activeTab === 'schedule' && <AnnouncementSchedule api={api} revision={refresh} />}
        </TabsContent>
      </Tabs>
      {editor && (
        <AnnouncementEditor
          mode={editor}
          api={api}
          canEdit={canEdit}
          canPublish={canPublish}
          onClose={() => setEditor(null)}
          onSaved={(message) => finish(message, true)}
          onPartialSave={reload}
        />
      )}
      {action && (
        <AnnouncementActionDialog
          action={action}
          api={api}
          onClose={() => setAction(null)}
          onSaved={finish}
        />
      )}
      {comparison && (
        <AnnouncementVersions target={comparison} onClose={() => setComparison(null)} />
      )}
    </AdminPage>
  );
}

function StorefrontStatus({
  data,
  onVisibility,
}: {
  data: AdminAnnouncementsDto;
  onVisibility: (() => void) | undefined;
}) {
  return (
    <PagePanel className="space-y-3 bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">Storefront bar</h2>
          {data.settings.hidden ? (
            <StatusBadge status="Hidden" />
          ) : data.visible.length > 0 ? (
            <StatusBadge status="Visible" />
          ) : (
            <StatusBadge status="No live messages" />
          )}
        </div>
        {onVisibility && (
          <Button variant="outline" onClick={onVisibility}>
            {data.settings.hidden ? 'Show announcement bar' : 'Hide announcement bar'}
          </Button>
        )}
      </div>
      {data.visible.length > 0 && (
        <ol
          className="list-decimal space-y-1 border-l-2 border-primary/35 pl-7 marker:font-mono"
          aria-label="Current Storefront rotation"
        >
          {data.visible.map((item) => (
            <li key={item.id} dir="auto" className="text-sm [overflow-wrap:anywhere]">
              {item.text}
            </li>
          ))}
        </ol>
      )}
      <p className="text-xs text-muted-foreground">
        The first {announcementLimits.visible} eligible messages appear in this rotation.
      </p>
      {data.nextStartAt && (
        <p className="text-xs text-muted-foreground">
          Next scheduled start <AnnouncementDate value={data.nextStartAt} /> (Bangladesh time)
        </p>
      )}
    </PagePanel>
  );
}
