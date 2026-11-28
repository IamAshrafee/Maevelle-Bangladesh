'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAdminContext } from '@/components/admin-capabilities';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/ui/page-shell';
import { fetchApiData } from '@/lib/api';
import { formatFinanceDate } from '@/lib/finance/types';

interface Receipts {
  items: readonly {
    id: string;
    operation: string;
    reference: string | null;
    account_id: string | null;
    completed_at: string;
  }[];
  hasNext: boolean;
}

const labels: Record<string, string> = {
  'finance.account.create': 'Create account',
  'finance.account.set_opening_balance': 'Set opening balance',
  'finance.transfer.create': 'Transfer funds',
  'finance.transfer.reverse': 'Reverse transfer',
  'finance.cash.adjust': 'Record cash adjustment',
  'finance.cash.adjust.reverse': 'Reverse cash adjustment',
  'finance.cod-settlement.create': 'Record courier remittance',
};

export function TreasuryReceipts() {
  const { actorId, organizationId } = useAdminContext();
  return <ReceiptList key={`${organizationId}/${actorId}`} organizationId={organizationId} />;
}

function ReceiptList({ organizationId }: { organizationId: string }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const [receipts, setReceipts] = useState<Receipts>();
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setReceipts(undefined);
    setError('');
    void fetchApiData<Receipts>(
      `/admin/finance/treasury-receipts?page=${page}`,
      {
        signal: controller.signal,
        headers: { 'x-organization-id': organizationId },
        cache: 'no-store',
      },
      { requireData: true },
    )
      .then((result) => {
        if (!controller.signal.aborted) setReceipts(result);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error ? cause.message : 'Treasury receipts could not be loaded.',
          );
      });
    return () => controller.abort();
  }, [open, organizationId, page, revision]);

  return (
    <details
      className="rounded-lg border p-3"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer text-sm font-medium">
        My confirmed treasury requests
      </summary>
      {open ? (
        <div className="mt-3 grid gap-2 text-sm">
          <p className="text-muted-foreground">
            These receipts confirm successful postings. If a request is missing, review account
            activity before submitting again.
          </p>
          {error ? (
            <ErrorState message={error} onRetry={() => refresh((value) => value + 1)} />
          ) : null}
          {!error && !receipts ? <LoadingState message="Loading receipts..." /> : null}
          {receipts && !receipts.items.length ? <p>No confirmed requests on this page.</p> : null}
          {receipts?.items.length ? (
            <ul className="divide-y">
              {receipts.items.map((receipt) => (
                <li
                  key={receipt.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <span>{labels[receipt.operation] ?? receipt.operation}</span>
                  {receipt.account_id ? (
                    <Link
                      className="font-mono tabular-nums underline"
                      href={`/finance/accounts/${receipt.account_id}`}
                    >
                      {receipt.reference}
                    </Link>
                  ) : receipt.reference ? (
                    <span className="font-mono tabular-nums">{receipt.reference}</span>
                  ) : null}
                  <time className="font-mono tabular-nums" dateTime={receipt.completed_at}>
                    {formatFinanceDate(receipt.completed_at, true)}
                  </time>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => refresh((value) => value + 1)}>
              Refresh receipts
            </Button>
            {page > 1 || receipts?.hasNext ? (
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
                  disabled={!receipts?.hasNext}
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
