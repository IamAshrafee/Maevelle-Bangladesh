'use client';

import { useEffect, useState } from 'react';
import type { SecurityRow, SecuritySummary, SecurityView } from '@maevelle/contracts';
import { useAdminContext } from '@/components/admin-capabilities';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import {
  AdminPage,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  PagePanel,
} from '@/components/ui/page-shell';
import { fetchApiData } from '@/lib/api';
import { ContainmentDialog, type ContainmentAction } from './containment-dialog';
import {
  SecurityEvents,
  securityClassifications,
  securityCount,
  securityDate,
} from './security-events';

const views: { value: SecurityView; label: string }[] = [
  { value: 'paths', label: 'Targeted paths' },
  { value: 'sources', label: 'Sources' },
  { value: 'activity', label: 'Abuse feed' },
  { value: 'blocks', label: 'Active blocks' },
  { value: 'audit', label: 'Audit history' },
];
export function SecurityCenter() {
  const { organizationId } = useAdminContext();
  return <SecurityWorkspace key={organizationId} organizationId={organizationId} />;
}

function SecurityWorkspace({ organizationId }: { organizationId: string }) {
  const [hours, setHours] = useState('24');
  const [view, setView] = useState<SecurityView>('paths');
  const [classification, setClassification] = useState('');
  const [draftSearch, setDraftSearch] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const [summary, setSummary] = useState<SecuritySummary>();
  const [events, setEvents] = useState<{ items: SecurityRow[]; hasNext: boolean }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [action, setAction] = useState<ContainmentAction>();
  const [notice, setNotice] = useState('');
  const probes = view === 'paths' || view === 'sources';

  useEffect(() => {
    if (!organizationId) return;
    const controller = new AbortController();
    const init = { signal: controller.signal, headers: { 'x-organization-id': organizationId } };
    const params = new URLSearchParams({ hours, view, search, classification, page: String(page) });
    void Promise.all([
      fetchApiData<SecuritySummary>('/admin/security-center/summary?hours=' + hours, init, {
        requireData: true,
      }),
      fetchApiData<{ items: SecurityRow[]; hasNext: boolean }>(
        '/admin/security-center/events?' + params.toString(),
        init,
        { requireData: true },
      ),
    ])
      .then(([nextSummary, nextEvents]) => {
        if (controller.signal.aborted) return;
        setSummary(nextSummary);
        setEvents(nextEvents);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setError(error instanceof Error ? error.message : 'Could not load security activity.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [organizationId, hours, view, search, classification, page, revision]);

  const reload = () => {
    setBusy(true);
    setError('');
    refresh((value) => value + 1);
  };
  function changeView(next: SecurityView) {
    setView(next);
    setClassification('');
    setPage(1);
    setDraftSearch('');
    setSearch('');
    setEvents(undefined);
    reload();
  }
  const metrics =
    summary &&
    ([
      ['Blocked or limited', summary.blocked],
      ['Probe spikes', summary.spikes],
      ['Honeypot trips', summary.honeypots],
      ['Failed authentication', summary.auth],
      ['Active blocks', summary.activeBlocks],
    ] as const);

  return (
    <AdminPage variant="wide">
      <PageHeader
        title="Security Center"
        description="Investigate traffic anomalies and manage containment."
        actions={
          <Button variant="outline" onClick={reload} disabled={busy}>
            Refresh
          </Button>
        }
      />
      {summary?.lockdownUntil && (
        <div
          className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm"
          role="status"
        >
          Emergency lockdown is active until{' '}
          <span className="font-mono tabular-nums">{securityDate(summary.lockdownUntil)}</span>{' '}
          Dhaka time.
        </div>
      )}
      {summary && summary.dropped > 0 && (
        <p className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm" role="status">
          Collection limits omitted{' '}
          <span className="font-mono tabular-nums">{securityCount.format(summary.dropped)}</span>{' '}
          observations in this period.
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {(
          metrics ?? [
            ['Blocked or limited'],
            ['Probe spikes'],
            ['Honeypot trips'],
            ['Failed authentication'],
            ['Active blocks'],
          ]
        ).map(([label, value]) => (
          <div
            key={label}
            className="min-w-0 rounded-lg border border-border bg-card p-3 shadow-2xs"
          >
            <div className="text-sm text-muted-foreground">{label}</div>
            <div className="min-w-[5ch] font-mono text-xl font-semibold tabular-nums">
              {value === undefined ? '—' : securityCount.format(value)}
            </div>
          </div>
        ))}
      </div>
      <PagePanel>
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            {views.map(({ value, label }) => (
              <Button
                key={value}
                variant={view === value ? 'secondary' : 'ghost'}
                aria-pressed={view === value}
                onClick={() => changeView(value)}
              >
                {label}
              </Button>
            ))}
          </div>
          {summary?.canManage && (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={() =>
                  setAction({
                    action: 'probe_policy',
                    value: String(summary.probeThreshold),
                    seconds: summary.probeBlockSeconds,
                  })
                }
              >
                Probe policy
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  setAction({ action: 'lockdown', enabled: !summary.lockdownUntil, value: '' })
                }
              >
                {summary.lockdownUntil ? 'End lockdown' : 'Emergency lockdown'}
              </Button>
              <Button onClick={() => setAction({ action: 'block', value: '' })}>
                Block source
              </Button>
            </div>
          )}
        </div>
        <form
          className="flex flex-wrap items-end gap-3 border-y border-border p-4"
          onSubmit={(event) => {
            event.preventDefault();
            setSearch(draftSearch);
            setPage(1);
            reload();
          }}
        >
          <label className="grid gap-1 text-sm">
            Period
            <NativeSelect
              value={hours}
              onChange={(event) => {
                setHours(event.target.value);
                setPage(1);
                reload();
              }}
            >
              <option value="24">24 hours</option>
              <option value="168">7 days</option>
              <option value="720">30 days</option>
            </NativeSelect>
          </label>
          {probes && (
            <label className="grid gap-1 text-sm">
              Classification
              <NativeSelect
                value={classification}
                onChange={(event) => {
                  setClassification(event.target.value);
                  setPage(1);
                  reload();
                }}
              >
                <option value="">All classifications</option>
                {Object.entries(securityClassifications).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </NativeSelect>
            </label>
          )}
          <label className="grid min-w-36 flex-1 gap-1 text-sm">
            Search
            <Input
              type="search"
              maxLength={240}
              value={draftSearch}
              onChange={(event) => setDraftSearch(event.target.value)}
              placeholder={
                view === 'audit'
                  ? 'Action or reason'
                  : view === 'blocks'
                    ? 'IP or network'
                    : 'Path or IP address'
              }
            />
          </label>
          <Button type="submit" variant="outline">
            Apply
          </Button>
        </form>
        {error ? (
          <ErrorState title="Could not load security activity" message={error} onRetry={reload} />
        ) : !events ? (
          <LoadingState />
        ) : !events.items.length ? (
          <EmptyState
            title="No matching security activity"
            description="Try a different period or clear the filters."
          />
        ) : (
          <div aria-busy={busy}>
            <SecurityEvents
              items={events.items}
              view={view}
              canManage={summary?.canManage ?? false}
              currentIp={summary?.currentIp ?? null}
              onAction={setAction}
            />
            <div className="flex items-center justify-end gap-3 p-4">
              <Button
                size="sm"
                variant="outline"
                disabled={page === 1 || busy}
                onClick={() => {
                  setPage(page - 1);
                  reload();
                }}
              >
                Previous
              </Button>
              <span className="min-w-[5ch] text-center font-mono text-sm tabular-nums">{page}</span>
              <Button
                size="sm"
                variant="outline"
                disabled={!events.hasNext || busy}
                onClick={() => {
                  setPage(page + 1);
                  reload();
                }}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </PagePanel>
      {summary && (
        <p className="text-sm text-muted-foreground">
          Last recorded anomaly{' '}
          <span className="font-mono tabular-nums">{securityDate(summary.lastObserved)}</span> ·
          Asia/Dhaka
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-success">
          {notice}
        </p>
      )}
      {action && (
        <ContainmentDialog
          action={action}
          organizationId={organizationId}
          currentIp={summary?.currentIp ?? null}
          onClose={() => setAction(undefined)}
          onSaved={() => {
            setNotice('Security action saved.');
            setAction(undefined);
            reload();
          }}
        />
      )}
    </AdminPage>
  );
}
