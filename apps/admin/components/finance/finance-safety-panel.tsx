'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { FinanceSafetyStatusDto } from '@maevelle/contracts';
import { useAdminCapability, useAdminContext } from '@/components/admin-capabilities';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { fetchApiData } from '@/lib/api';
import { formatFinanceDate } from '@/lib/finance/types';
import { FinanceRecoveryNotice } from './finance-recovery-notice';
import { FinanceRecoveryReview } from './finance-recovery-review';
import { TreasuryReceipts } from './treasury-receipts';

export function FinanceSafetyPanel() {
  const owner = useAdminContext();
  const canRun = useAdminCapability('admin.integrity.run');
  const canReview = useAdminCapability('admin.integrity.view');
  const [assessment, setAssessment] = useState<{
    organizationId: string;
    value: FinanceSafetyStatusDto;
  }>();
  const status = assessment?.organizationId === owner.organizationId ? assessment.value : undefined;
  const activeOrganization = useRef(owner.organizationId);
  activeOrganization.current = owner.organizationId;
  const requestSequence = useRef(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      const sequence = ++requestSequence.current;
      try {
        const result = await fetchApiData<FinanceSafetyStatusDto>(
          '/admin/finance/safety',
          { ...(signal ? { signal } : {}), headers: { 'x-organization-id': owner.organizationId } },
          { requireData: true },
        );
        if (
          signal?.aborted ||
          sequence !== requestSequence.current ||
          activeOrganization.current !== owner.organizationId
        )
          return;
        if (
          typeof result.databaseGuards?.enforced !== 'boolean' ||
          !['SUCCEEDED', 'FAILED', 'RUNNING', 'QUEUED', 'NOT_RUN'].includes(
            result.lastCheck?.status,
          ) ||
          typeof result.lastCheck?.stale !== 'boolean' ||
          !Number.isSafeInteger(result.unresolvedCriticalFindings) ||
          result.unresolvedCriticalFindings < 0 ||
          (result.lastCheck.completedAt !== null &&
            !Number.isFinite(Date.parse(result.lastCheck.completedAt)))
        )
          throw new Error(
            'The server returned an invalid safety result. Refresh status; do not assume the check passed.',
          );
        setAssessment({ organizationId: owner.organizationId, value: result });
        setError('');
      } catch (error) {
        if (
          !signal?.aborted &&
          sequence === requestSequence.current &&
          activeOrganization.current === owner.organizationId
        )
          setError(
            error instanceof Error ? error.message : 'Financial safety status is unavailable.',
          );
      }
    },
    [owner.organizationId],
  );
  useEffect(() => {
    const controller = new AbortController();
    setAssessment(undefined);
    setError('');
    setBusy(false);
    void refresh(controller.signal);
    const timer = setInterval(() => {
      void refresh(controller.signal);
    }, 60_000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [refresh]);

  async function run() {
    const organizationId = owner.organizationId;
    setBusy(true);
    setError('');
    try {
      await fetchApiData(
        '/admin/integrity/runs',
        {
          method: 'POST',
          headers: { 'x-organization-id': owner.organizationId },
          body: JSON.stringify({ checkIds: ['finance.core'], executeInline: false }),
        },
        { requireData: true },
      );
      if (activeOrganization.current === organizationId) await refresh();
    } catch (error) {
      if (activeOrganization.current === organizationId)
        setError(error instanceof Error ? error.message : 'The check could not be queued.');
    } finally {
      if (activeOrganization.current === organizationId) setBusy(false);
    }
  }

  const latest = status?.lastCheck;
  const attention = Boolean(
    error ||
    (status &&
      (!status.databaseGuards.enforced ||
        status.unresolvedCriticalFindings > 0 ||
        latest?.stale ||
        latest?.status === 'FAILED')),
  );
  const pending = latest?.status === 'QUEUED' || latest?.status === 'RUNNING';
  const message = !status
    ? 'Loading financial safety status…'
    : !status.databaseGuards.enforced
      ? 'Database protections are missing or disabled. Contact the operator before recording money.'
      : status.unresolvedCriticalFindings > 0
        ? `${status.unresolvedCriticalFindings} unresolved critical finding(s) need review.`
        : pending
          ? 'A financial check is queued or running. Worker processing is required; no result has been confirmed yet.'
          : latest?.status === 'FAILED'
            ? 'The latest financial check failed. Its result is unknown; review System Integrity.'
            : latest?.status === 'NOT_RUN'
              ? 'This version of the financial check has not run yet.'
              : latest?.stale
                ? 'The last financial check is older than two hours. Run a fresh check.'
                : 'No discrepancies were reported by the latest financial check.';

  return (
    <Card className={attention ? 'border-warning/50' : 'border-border'}>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Financial safety</CardTitle>
        <CardDescription>
          Database write protections and independent checks of recorded money.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <FinanceRecoveryNotice />
        <TreasuryReceipts />
        <FinanceRecoveryReview />
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            Unable to confirm safety status. {error}
          </p>
        ) : (
          <p role="status" className="text-sm">
            {message}
          </p>
        )}
        {status && !error ? (
          <p className="text-xs text-muted-foreground">
            Database guards: {status.databaseGuards.enforced ? 'enforced' : 'needs attention'}. Last
            completed check:{' '}
            <span className="font-mono tabular-nums">
              {latest?.completedAt ? formatFinanceDate(latest.completedAt, true) : 'none'}
            </span>
            . Checks detect discrepancies; they do not alter balances.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => void refresh()} disabled={busy}>
            Refresh status
          </Button>
          {canRun ? (
            <Button size="sm" onClick={() => void run()} disabled={busy || pending}>
              {busy ? 'Queueing…' : 'Run financial check'}
            </Button>
          ) : null}
          {canReview ? (
            <Button size="sm" variant="ghost" render={<Link href="/integrity" />}>
              Review findings & runs
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
