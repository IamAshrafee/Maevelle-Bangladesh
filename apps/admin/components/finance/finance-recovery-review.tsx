'use client';

import { useEffect, useState } from 'react';
import { useAdminCapability, useAdminContext } from '@/components/admin-capabilities';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/ui/page-shell';
import { fetchApiData } from '@/lib/api';
import { formatFinanceDate } from '@/lib/finance/types';

type ReviewPage = {
  items: { actor_id: string; actor_name: string; operation: string; created_at: string }[];
  hasNext: boolean;
};
const labels: Record<string, string> = {
  'finance.accounts.manage': 'Account management',
  'finance.cash.record_manual': 'Cash adjustment',
  'finance.transfers.create': 'Transfer',
  'finance.cod_settlements.manage': 'Courier remittance',
  'finance.reconciliation.manage': 'Balance check',
  'finance.accounting.post': 'General ledger journal',
};

export function FinanceRecoveryReview() {
  const permitted = useAdminCapability('finance.recovery.review');
  const { organizationId } = useAdminContext();
  return permitted ? <Review key={organizationId} org={organizationId} /> : null;
}

function Review({ org }: { org: string }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const [result, setResult] = useState<ReviewPage>();
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setError('');
    setResult(undefined);
    void fetchApiData<ReviewPage>(
      `/admin/finance/pending-command/review?page=${page}`,
      { signal: controller.signal, headers: { 'x-organization-id': org } },
      { requireData: true },
    )
      .then((data) => {
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error
              ? cause.message
              : 'The finance review queue could not be loaded.',
          );
      });
    return () => controller.abort();
  }, [open, org, page, revision]);

  return (
    <details
      className="rounded-lg border p-3"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer text-sm font-medium">
        Team requests awaiting confirmation
      </summary>
      {open ? (
        <div className="mt-3 grid gap-2 text-sm">
          <p className="text-muted-foreground">
            Review requests pending for at least two minutes. Ask the submitting operator to verify
            or retry the original request.
          </p>
          {error ? (
            <ErrorState message={error} onRetry={() => refresh((value) => value + 1)} />
          ) : null}
          {!error && !result ? <LoadingState message="Loading unresolved requests..." /> : null}
          {result?.items.length === 0 ? <p>No unresolved requests on this page.</p> : null}
          <ul className="divide-y">
            {result?.items.map((item) => (
              <li
                key={item.actor_id}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <span>
                  {item.actor_name} · {labels[item.operation] ?? 'Finance operation'}
                </span>
                <time className="font-mono tabular-nums">
                  {formatFinanceDate(item.created_at, true)}
                </time>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => refresh((value) => value + 1)}>
              Refresh requests
            </Button>
            {page > 1 || result?.hasNext ? (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page === 1}
                  onClick={() => setPage(page - 1)}
                >
                  Previous
                </Button>
                <span className="font-mono tabular-nums">Page {page}</span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!result?.hasNext}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </Button>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </details>
  );
}
