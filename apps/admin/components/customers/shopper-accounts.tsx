'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  shopperQueues,
  type ShopperAccountAdminPage,
  type ShopperQueue,
} from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  AdminPage,
  PageHeader,
  PageTitle,
  PageDescription,
  PagePanel,
  EmptyState,
  LoadingState,
  ErrorState,
} from '@/components/ui/page-shell';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { StatusBadge } from '@/components/status-badge';
import { useAdminCapability } from '@/components/admin-capabilities';
import { fetchApiData } from '@/lib/api';
import { shopperDate } from './shopper-account-display';
import { ShopperAuthFunnel } from './shopper-auth-funnel';

const names: Record<ShopperQueue, string> = {
  UNVERIFIED: 'Pending verification',
  UNLINKED: 'Awaiting customer link',
  SUSPENDED: 'Suspended',
  EMAIL_FAILURE: 'Recent email failure',
  OPEN_CASE: 'Open support case',
};

export function ShopperAccounts() {
  const canSecurity = useAdminCapability('customers.shopper.security.view');
  const canAnalytics = useAdminCapability('analytics.view');
  const canSupport = useAdminCapability('customers.relationship.manage');
  const sensitive = useAdminCapability('customers.sensitive.view');
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [queue, setQueue] = useState<ShopperQueue>();
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<ShopperAccountAdminPage>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const abort = new AbortController();
    const params = new URLSearchParams({ page: String(page) });
    if (search) params.set('search', search);
    if (queue) params.set('queue', queue);
    setLoading(true);
    setError('');
    void fetchApiData<ShopperAccountAdminPage>('/admin/shopper-accounts?' + params, {
      signal: abort.signal,
    })
      .then((data) => {
        if (!abort.signal.aborted) setResult(data);
      })
      .catch((cause: unknown) => {
        if (!abort.signal.aborted)
          setError(
            cause instanceof Error ? cause.message : 'Shopper accounts could not be loaded.',
          );
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false);
      });
    return () => abort.abort();
  }, [page, queue, revision, search]);
  function submit(event: FormEvent) {
    event.preventDefault();
    setPage(1);
    setSearch(draft.trim());
  }
  function filter(value?: ShopperQueue) {
    setPage(1);
    setQueue(value);
  }
  const queues = shopperQueues.filter(
    (value) => (value !== 'EMAIL_FAILURE' || canSecurity) && (value !== 'OPEN_CASE' || canSupport),
  );

  return (
    <AdminPage variant="wide">
      <PageHeader>
        <PageTitle>Shopper accounts</PageTitle>
        <PageDescription>Review shopper access and follow up on account issues.</PageDescription>
      </PageHeader>
      {(canSecurity || canAnalytics) && <ShopperAuthFunnel />}
      <PagePanel className="space-y-4 p-4">
        <div className="flex flex-wrap gap-2" aria-label="Shopper account queues">
          <Button
            type="button"
            variant={queue ? 'outline' : 'default'}
            aria-pressed={!queue}
            onClick={() => filter()}
          >
            All shoppers
          </Button>
          {queues.map((value) => (
            <Button
              key={value}
              type="button"
              variant={queue === value ? 'default' : 'outline'}
              aria-pressed={queue === value}
              onClick={() => filter(value)}
            >
              {names[value]}
              {result?.queues && (
                <span className="ml-1 font-mono tabular-nums">{result.queues[value]}</span>
              )}
            </Button>
          ))}
        </div>
        <form className="flex flex-wrap gap-2" onSubmit={submit}>
          <Input
            aria-label="Search shopper accounts"
            placeholder={sensitive ? 'Search name or email' : 'Search by name'}
            maxLength={254}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            className="w-full sm:max-w-sm"
          />
          <Button type="submit">Search</Button>
        </form>
        {loading ? (
          <LoadingState />
        ) : error ? (
          <ErrorState
            title="Shopper accounts unavailable"
            message={error}
            onRetry={() => setRevision((value) => value + 1)}
          />
        ) : !result?.items.length ? (
          <EmptyState title="No matching shopper accounts" />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Shopper</TableHead>
                  <TableHead>Sign-in</TableHead>
                  <TableHead>Registered</TableHead>
                  <TableHead>{queue === 'OPEN_CASE' ? 'Assigned case' : 'Last sign-in'}</TableHead>
                  <TableHead>Customer record</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.items.map((row) => {
                  const href = row.customerId
                    ? '/customers/' +
                      row.customerId +
                      (queue === 'OPEN_CASE' ? '#shopper-support' : '#account-security')
                    : '/customers/shopper-accounts/' + row.id;
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="max-w-64 break-words">
                        <strong>{row.name}</strong>
                        <div className="text-muted-foreground">{row.email}</div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col items-start gap-1">
                          <StatusBadge status={row.status} />
                          {row.latestEmailIssue && (
                            <span
                              title={
                                row.latestEmailIssue.failureCode
                                  ? row.latestEmailIssue.failureCode.toLowerCase().replaceAll('_', ' ')
                                  : undefined
                              }
                            >
                              <StatusBadge status={row.latestEmailIssue.status} />
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-mono tabular-nums">
                        {shopperDate(row.createdAt)}
                      </TableCell>
                      <TableCell>
                        {queue === 'OPEN_CASE' ? (
                          <>
                            <p>{row.caseAssignee ?? 'Unassigned'}</p>
                            <p className="whitespace-nowrap font-mono text-xs tabular-nums">
                              Due {shopperDate(row.caseDueAt ?? null)}
                            </p>
                          </>
                        ) : (
                          <time className="whitespace-nowrap font-mono tabular-nums">
                            {shopperDate(row.lastSignInAt ?? null)}
                          </time>
                        )}
                      </TableCell>
                      <TableCell>
                        {row.customerId || canSecurity ? (
                          <Link href={href} className="underline">
                            {row.customerId ? 'Open Customer Details' : 'Review shopper'}
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">No linked customer</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
        {!!result?.totalItems && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs tabular-nums">
              Page {page} · {result.totalItems} accounts
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={loading || page === 1}
              onClick={() => setPage((value) => value - 1)}
            >
              Previous
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={loading || page * result.pageSize >= result.totalItems}
              onClick={() => setPage((value) => value + 1)}
            >
              Next
            </Button>
          </div>
        )}
      </PagePanel>
    </AdminPage>
  );
}
