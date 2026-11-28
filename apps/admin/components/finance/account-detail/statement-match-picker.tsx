'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/ui/page-shell';
import { SearchInput } from '@/components/ui/search-input';
import { fetchApiData } from '@/lib/api';

type Matches = {
  items: {
    transaction_number: string;
    description: string;
    business_date: string;
    amount: string;
  }[];
  hasNext: boolean;
};

export function StatementMatchPicker({
  path,
  org,
  disabled,
  onMatch,
}: {
  path: string;
  org: string;
  disabled: boolean;
  onMatch: (transaction: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [retry, setRetry] = useState(0);
  const [matches, setMatches] = useState<Matches>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setMatches(undefined);
    setError('');
    const timer = setTimeout(() => {
      const search = new URLSearchParams({ page: String(page), q: query });
      void fetchApiData<Matches>(
        `${path}?${search}`,
        {
          signal: controller.signal,
          headers: { 'x-organization-id': org },
        },
        { requireData: true },
      )
        .then((result) => {
          if (!controller.signal.aborted) setMatches(result);
        })
        .catch((cause: unknown) => {
          if (!controller.signal.aborted)
            setError(
              cause instanceof Error ? cause.message : 'Eligible movements could not be loaded.',
            );
        });
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, org, path, page, query, retry]);
  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="rounded-lg border p-2"
    >
      <summary className="cursor-pointer text-sm font-medium">
        Find eligible ledger movements
      </summary>
      {open ? (
        <div className="mt-3 grid gap-2">
          <SearchInput
            label="Search eligible movements"
            maxLength={120}
            value={query}
            onChange={(value) => {
              setPage(1);
              setQuery(value);
            }}
          />
          {error ? (
            <ErrorState message={error} onRetry={() => setRetry((value) => value + 1)} />
          ) : null}
          {!matches && !error ? <LoadingState message="Loading eligible movements..." /> : null}
          {matches?.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No eligible ledger movements on this page.
            </p>
          ) : null}
          <ul className="divide-y">
            {matches?.items.map((item) => (
              <li
                key={item.transaction_number}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
              >
                <span>{item.description}</span>
                <span className="font-mono tabular-nums">
                  {item.transaction_number} · {item.business_date} · {item.amount}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={disabled}
                  onClick={() => onMatch(item.transaction_number)}
                >
                  Match
                </Button>
              </li>
            ))}
          </ul>
          {page > 1 || matches?.hasNext ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!matches?.hasNext}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </details>
  );
}
