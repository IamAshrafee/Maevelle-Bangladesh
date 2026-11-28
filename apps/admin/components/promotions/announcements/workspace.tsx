'use client';

import { useEffect, useMemo, useReducer, useState } from 'react';
import { Plus } from 'lucide-react';
import { announcementStatuses, type AdminAnnouncementsDto } from '@maevelle/contracts';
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
import { AnnouncementActionDialog, type AnnouncementAction } from './action';
import { announcementApi, announcementError, type AnnouncementFilter } from './api';
import { AnnouncementEditor, type AnnouncementEditorMode } from './editor';
import { AnnouncementDate, AnnouncementList } from './list';
import { StatusBadge } from '@/components/status-badge';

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
  const [filter, setFilter] = useState<AnnouncementFilter>('ALL');
  const [page, setPage] = useState(1);
  const [refresh, reload] = useReducer((value: number) => value + 1, 0);
  const [result, setResult] = useState<{ key: string; result: Result }>();
  const [editor, setEditor] = useState<AnnouncementEditorMode | null>(null);
  const [action, setAction] = useState<AnnouncementAction | null>(null);
  const [notice, setNotice] = useState('');
  const key = `${page}:${filter}:${refresh}`;
  const current = result?.key === key ? result.result : null;
  const data = current?.kind === 'ready' ? current.data : null;

  useEffect(() => {
    const controller = new AbortController();
    void api
      .list(page, filter, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, result: { kind: 'ready', data } });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setResult({
            key,
            result: {
              kind: 'error',
              message: announcementError(error, 'Could not load announcements.'),
            },
          });
        }
      });
    return () => controller.abort();
  }, [api, page, filter, key]);

  useEffect(() => {
    if (!data || editor || action) return;
    const now = Date.now();
    const boundary = Math.min(
      ...[data.nextStartAt, ...data.visible.map(({ endsAt }) => endsAt)].flatMap((value) =>
        value && Date.parse(value) > now ? [Date.parse(value)] : [],
      ),
    );
    if (!Number.isFinite(boundary)) return;
    const timer = setTimeout(reload, Math.min(boundary - now + 100, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [data, editor, action, reload]);

  function finish(message: string, fromEditor = false) {
    setEditor(null);
    setAction(null);
    setNotice(message);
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
            <RefreshButton onRefresh={reload} loading={!current} tooltip="Refresh announcements" />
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
        {!current && <LoadingState message="Loading announcements…" />}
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
            onEditor={setEditor}
            onAction={setAction}
            onPage={setPage}
          />
        )}
      </section>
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
          className="space-y-1 border-l-2 border-primary/35 pl-3"
          aria-label="Current Storefront rotation"
        >
          {data.visible.map((item) => (
            <li key={item.id} dir="auto" className="text-sm [overflow-wrap:anywhere]">
              {item.text}
            </li>
          ))}
        </ol>
      )}
      {data.nextStartAt && (
        <p className="text-xs text-muted-foreground">
          Next scheduled start <AnnouncementDate value={data.nextStartAt} /> (Bangladesh time)
        </p>
      )}
    </PagePanel>
  );
}
