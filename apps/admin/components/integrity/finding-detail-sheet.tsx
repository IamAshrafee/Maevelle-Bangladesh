'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { StatusBadge } from '@/components/status-badge';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { ErrorState, LoadingState, PagePanel } from '@/components/ui/page-shell';
import { useAdminCapability } from '@/components/admin-capabilities';
import { ApiRequestError } from '@/lib/api';
import { fetchIntegrityFinding, updateFindingStatus } from '@/lib/integrity/api';
import type { IntegrityFindingDetailDto } from '@/lib/integrity/types';
import { FindingInvestigation } from './finding-investigation';
import { RepairOutcome } from './repair-outcome';

interface FindingDetailSheetProps {
  findingId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRefreshList: () => void;
  onStartRepair: (finding: IntegrityFindingDetailDto) => void;
}

export function FindingDetailSheet({
  findingId,
  open,
  onOpenChange,
  ...actions
}: FindingDetailSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="h-full w-full gap-0 overflow-y-auto p-0 sm:max-w-xl">
        {open && findingId ? (
          <FindingDetail key={findingId} findingId={findingId} {...actions} />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

const activityTime = new Intl.DateTimeFormat('en-BD', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Dhaka',
});

type InvestigationStatus = 'OPEN' | 'INVESTIGATING' | 'ACCEPTED';

function FindingDetail({
  findingId,
  onRefreshList,
  onStartRepair,
}: Pick<FindingDetailSheetProps, 'onRefreshList' | 'onStartRepair'> & { findingId: string }) {
  const [detail, setDetail] = React.useState<IntegrityFindingDetailDto | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [reload, reloadFinding] = React.useReducer((value: number) => value + 1, 0);
  const [status, setStatus] = React.useState<InvestigationStatus>('OPEN');
  const [reason, setReason] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [statusError, setStatusError] = React.useState<string | null>(null);
  const [statusSaved, setStatusSaved] = React.useState(false);
  const statusId = React.useId();
  const reasonId = React.useId();
  const canRepair = useAdminCapability('admin.integrity.repair');
  const canViewCosting = useAdminCapability('costing.view');

  React.useEffect(() => {
    let active = true;
    setLoadError(null);
    fetchIntegrityFinding(findingId)
      .then((fresh) => {
        if (!active) return;
        setDetail(fresh);
        setStatus(
          fresh.status === 'INVESTIGATING' || fresh.status === 'ACCEPTED' ? fresh.status : 'OPEN',
        );
      })
      .catch((error: unknown) => {
        if (active)
          setLoadError(error instanceof Error ? error.message : 'Could not load this finding.');
      });
    return () => {
      active = false;
    };
  }, [findingId, reload]);

  async function saveStatus(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || saving || status === detail.status) return;
    setSaving(true);
    setStatusSaved(false);
    setStatusError(null);
    try {
      const receipt = await updateFindingStatus(findingId, {
        version: Number(detail.version),
        status,
        ...(status === 'ACCEPTED' ? { reason: reason.trim() } : {}),
      });
      setDetail({ ...detail, status, version: String(receipt.version) });
      setReason('');
      setStatusSaved(true);
      onRefreshList();
      reloadFinding();
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : 'Could not update the finding.');
      if (
        error instanceof ApiRequestError &&
        (error.code === 'STALE_VERSION' || error.code === 'CONFLICT')
      )
        reloadFinding();
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <header className="space-y-2 border-b border-border bg-card p-4 pr-12 sm:p-6 sm:pr-12">
        <SheetTitle>{detail?.summary ?? 'Integrity finding'}</SheetTitle>
        <SheetDescription className="break-words">
          {detail ? (
            <>
              {detail.domain} · <code className="font-mono">{detail.check_id}</code> ·{' '}
              <code className="font-mono">{detail.code}</code>
            </>
          ) : (
            'Review the affected record, evidence, and next action.'
          )}
        </SheetDescription>
        {detail ? (
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={detail.severity} />
            <StatusBadge status={detail.status} />
            <span className="min-w-[12ch] font-mono text-xs tabular-nums text-muted-foreground">
              {detail.occurrence_count} occurrences
            </span>
          </div>
        ) : null}
      </header>
      <div className="space-y-4 p-4 sm:p-6">
        {loadError ? (
          <ErrorState
            title="Could not load the finding"
            message={loadError}
            onRetry={reloadFinding}
          />
        ) : null}
        {!detail && !loadError ? <LoadingState message="Loading finding…" /> : null}
        {detail ? (
          <>
            <FindingInvestigation
              finding={detail}
              canRepair={canRepair}
              canViewCosting={canViewCosting}
              onPreviewRepair={() => onStartRepair(detail)}
            />
            {detail.repairs.length ? (
              <PagePanel className="space-y-3 p-4">
                <h3 className="text-sm font-semibold">Recovery history</h3>
                <ul className="divide-y divide-border">
                  {detail.repairs.map((repair) => (
                    <li key={repair.id} className="space-y-2 py-3">
                      <p className="font-mono text-xs tabular-nums text-muted-foreground">
                        {activityTime.format(new Date(repair.created_at))}
                      </p>
                      <RepairOutcome
                        receipt={{
                          id: repair.id,
                          status: repair.status,
                          verificationRunId: repair.verification_run_id,
                          verificationOutcome: repair.result.verificationOutcome ?? null,
                        }}
                      />
                    </li>
                  ))}
                </ul>
              </PagePanel>
            ) : null}
            {detail.status !== 'REPAIRING' ? (
              <PagePanel className="space-y-3 p-4">
                <h3 className="text-sm font-semibold">Investigation status</h3>
                <form className="space-y-3" onSubmit={saveStatus}>
                  <div className="space-y-1">
                    <label className="block text-sm" htmlFor={statusId}>
                      Change status
                    </label>
                    <NativeSelect
                      id={statusId}
                      value={status}
                      onChange={(event) => {
                        setStatus(event.target.value as InvestigationStatus);
                        setStatusSaved(false);
                      }}
                    >
                      <option value="OPEN">Open</option>
                      <option value="INVESTIGATING">Investigating</option>
                      <option value="ACCEPTED">Accept as tolerated</option>
                    </NativeSelect>
                  </div>
                  {status === 'ACCEPTED' && detail.status !== 'ACCEPTED' ? (
                    <div className="space-y-1">
                      <label className="block text-sm" htmlFor={reasonId}>
                        Reason for accepting the discrepancy
                      </label>
                      <Textarea
                        id={reasonId}
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        minLength={8}
                        maxLength={1000}
                        required
                        className="min-h-20"
                      />
                    </div>
                  ) : null}
                  {statusError ? (
                    <p role="alert" className="text-sm text-destructive">
                      {statusError}
                    </p>
                  ) : null}
                  {statusSaved ? (
                    <p role="status" className="text-sm text-success">
                      Status updated.
                    </p>
                  ) : null}
                  <Button
                    type="submit"
                    variant="outline"
                    disabled={
                      saving ||
                      status === detail.status ||
                      (status === 'ACCEPTED' && reason.trim().length < 8)
                    }
                  >
                    {saving ? 'Saving…' : 'Save status'}
                  </Button>
                </form>
              </PagePanel>
            ) : null}
            {detail.events.length ? (
              <PagePanel className="space-y-2 p-4">
                <h3 className="text-sm font-semibold">Activity</h3>
                <ol className="divide-y divide-border">
                  {detail.events
                    .slice()
                    .reverse()
                    .map((event, index) => (
                      <li
                        key={event.id ?? index}
                        className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2 text-sm"
                      >
                        <span className="capitalize">
                          {event.event_type.replaceAll('_', ' ').toLowerCase()}
                        </span>
                        {event.to_status ? <StatusBadge status={event.to_status} /> : null}
                        <time
                          className="font-mono text-xs tabular-nums text-muted-foreground"
                          dateTime={event.created_at}
                        >
                          {activityTime.format(new Date(event.created_at))}
                        </time>
                      </li>
                    ))}
                </ol>
              </PagePanel>
            ) : null}
          </>
        ) : null}
      </div>
    </>
  );
}
