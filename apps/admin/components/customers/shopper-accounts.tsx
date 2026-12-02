'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import type {
  ShopperAccountActivityAction,
  ShopperAccountAdminAction,
  ShopperAccountAdminEvent,
  ShopperAccountAdminPage,
} from '@maevelle/contracts';
import { fetchApiData } from '@/lib/api';
import { useAdminCapability } from '@/components/admin-capabilities';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/status-badge';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import {
  AdminPage,
  PageHeader,
  PageTitle,
  PageDescription,
  PagePanel,
  EmptyState,
  ErrorState,
  LoadingState,
} from '@/components/ui/page-shell';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type Shopper = ShopperAccountAdminPage['items'][number];
const statusLabels = {
  PENDING_VERIFICATION: 'Pending verification',
  VERIFIED: 'Verified',
  SUSPENDED: 'Suspended',
};
const labels: Record<ShopperAccountActivityAction, string> = {
  SUSPEND: 'Suspend access',
  RESTORE: 'Restore access',
  REVOKE_SESSIONS: 'Sign out all sessions',
  PROFILE_UPDATED: 'Updated profile details',
  PASSWORD_CHANGED: 'Changed password',
  EMAIL_CHANGE_REQUESTED: 'Requested email change',
  EMAIL_CHANGE_CANCELLED: 'Cancelled email change',
  EMAIL_CHANGED: 'Verified new sign-in email',
  SESSION_REVOKED: 'Signed out a session',
  OTHER_SESSIONS_REVOKED: 'Signed out other sessions',
  SEND_VERIFICATION: 'Send verification email',
  SEND_RESET: 'Send password reset email',
};

export function ShopperAccounts() {
  const allowed = useAdminCapability('customers.identity.manage');
  const [result, setResult] = useState<ShopperAccountAdminPage>();
  const [draftSearch, setDraftSearch] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [target, setTarget] = useState<Shopper>();
  const [action, setAction] = useState<ShopperAccountAdminAction>('REVOKE_SESSIONS');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [history, setHistory] = useState<readonly ShopperAccountAdminEvent[]>();
  const [historyError, setHistoryError] = useState(false);
  const targetId = target?.id;

  useEffect(() => {
    if (!targetId) return;
    const controller = new AbortController();
    setHistory(undefined);
    setHistoryError(false);
    void fetchApiData<readonly ShopperAccountAdminEvent[]>(
      `/admin/shopper-accounts/${targetId}/activity`,
      { signal: controller.signal },
    )
      .then((events) => {
        if (!controller.signal.aborted) setHistory(events);
      })
      .catch(() => {
        if (!controller.signal.aborted) setHistoryError(true);
      });
    return () => controller.abort();
  }, [targetId]);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page) });
    if (search) params.set('search', search);
    if (status) params.set('status', status);
    setLoading(true);
    setError('');
    void fetchApiData<ShopperAccountAdminPage>(`/admin/shopper-accounts?${params}`, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted)
          setError(failure instanceof Error ? failure.message : 'Accounts could not be loaded.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [page, search, status, revision]);

  function open(row: Shopper) {
    setTarget(row);
    setAction(row.status === 'SUSPENDED' ? 'RESTORE' : 'REVOKE_SESSIONS');
    setReason('');
    setActionError('');
    setNotice('');
  }

  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target || busy || reason.trim().length < 3) return;
    setBusy(true);
    setActionError('');
    try {
      await fetchApiData(`/admin/shopper-accounts/${target.id}/actions`, {
        method: 'POST',
        body: JSON.stringify({ action, version: target.version, reason: reason.trim() }),
      });
      setNotice(
        action === 'SEND_RESET' || action === 'SEND_VERIFICATION'
          ? 'Email request accepted. Follow delivery in Email Operations.'
          : 'Shopper access updated.',
      );
      setTarget(undefined);
      setRevision((value) => value + 1);
    } catch (failure) {
      setActionError(
        failure instanceof Error ? failure.message : 'The action could not be completed.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminPage>
      <PageHeader>
        <div>
          <PageTitle>Shopper accounts</PageTitle>
          <PageDescription>
            Review verification and manage access to the Storefront.
          </PageDescription>
        </div>
      </PageHeader>
      <PagePanel>
        <form
          className="flex flex-wrap items-end gap-3 p-4"
          onSubmit={(event) => {
            event.preventDefault();
            setPage(1);
            setSearch(draftSearch.trim());
          }}
        >
          <label className="grid gap-1 text-sm">
            Name or email
            <Input
              value={draftSearch}
              maxLength={254}
              onChange={(event) => setDraftSearch(event.target.value)}
            />
          </label>
          <label className="grid gap-1 text-sm">
            Status
            <NativeSelect
              value={status}
              onChange={(event) => {
                setPage(1);
                setStatus(event.target.value);
              }}
            >
              <NativeSelectOption value="">All statuses</NativeSelectOption>
              {Object.entries(statusLabels).map(([key, value]) => (
                <NativeSelectOption key={key} value={key}>
                  {value}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <Button variant="secondary" type="submit">
            Search
          </Button>
        </form>
        {notice && (
          <p role="status" className="px-4 py-2 text-sm text-success">
            {notice}
          </p>
        )}
        {loading ? (
          <LoadingState message="Loading shopper accounts" />
        ) : error ? (
          <ErrorState
            title="Shopper accounts could not be loaded"
            message={error}
            onRetry={() => setRevision((value) => value + 1)}
          />
        ) : !result?.items.length ? (
          <EmptyState title="No matching shopper accounts" />
        ) : (
          <Table density="comfortable">
            <TableHeader>
              <TableRow>
                <TableHead>Shopper</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Registered</TableHead>
                <TableHead>Verified</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.items.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <div className="font-medium">{row.name}</div>
                    <div className="text-muted-foreground">{row.email}</div>
                  </TableCell>
                  <TableCell>
                    <StatusBadge
                      status={statusLabels[row.status]}
                      tone={
                        row.status === 'SUSPENDED'
                          ? 'danger'
                          : row.status === 'VERIFIED'
                            ? 'success'
                            : 'warning'
                      }
                    />
                  </TableCell>
                  <TableCell className="font-mono tabular-nums">
                    {new Date(row.createdAt).toLocaleDateString('en-GB', {
                      timeZone: 'Asia/Dhaka',
                    })}
                  </TableCell>
                  <TableCell className="font-mono tabular-nums">
                    {row.verifiedAt
                      ? new Date(row.verifiedAt).toLocaleDateString('en-GB', {
                          timeZone: 'Asia/Dhaka',
                        })
                      : '—'}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-2">
                      {row.customerId && (
                        <Link
                          className="px-2 py-2 text-primary underline"
                          href={`/customers/${row.customerId}`}
                        >
                          Customer
                        </Link>
                      )}
                      <Link
                        className="px-2 py-2 text-primary underline"
                        href={`/email?tab=activity&sourceId=${row.id}`}
                      >
                        Email activity
                      </Link>
                      {allowed && (
                        <Button variant="outline" size="sm" onClick={() => open(row)}>
                          Manage
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {result && !error && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t p-4">
            <span className="font-mono text-sm tabular-nums">
              Page {page} · {result.totalItems} accounts
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                disabled={loading || page === 1}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                disabled={loading || page * result.pageSize >= result.totalItems}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </PagePanel>
      <Dialog
        open={Boolean(target)}
        onOpenChange={(open) => {
          if (!open && !busy) setTarget(undefined);
        }}
      >
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Manage shopper access</DialogTitle>
            <DialogDescription>{target?.email}</DialogDescription>
          </DialogHeader>
          <form className="grid gap-4" onSubmit={(event) => void apply(event)}>
            <label className="grid gap-1 text-sm">
              Action
              <NativeSelect
                value={action}
                disabled={busy}
                onChange={(event) => setAction(event.target.value as ShopperAccountAdminAction)}
              >
                {(target?.status === 'SUSPENDED'
                  ? (['RESTORE'] as const)
                  : ([
                      'REVOKE_SESSIONS',
                      'SUSPEND',
                      target?.status === 'VERIFIED' ? 'SEND_RESET' : 'SEND_VERIFICATION',
                    ] as const)
                ).map((key) => (
                  <NativeSelectOption key={key} value={key}>
                    {labels[key]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            <label className="grid gap-1 text-sm">
              Reason
              <Textarea
                required
                minLength={3}
                maxLength={500}
                value={reason}
                disabled={busy}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            {actionError && (
              <p role="alert" className="text-sm text-destructive">
                {actionError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                type="button"
                disabled={busy}
                onClick={() => setTarget(undefined)}
              >
                Cancel
              </Button>
              <Button
                variant={
                  action === 'SUSPEND' || action === 'REVOKE_SESSIONS' ? 'destructive' : 'default'
                }
                disabled={busy || reason.trim().length < 3}
                type="submit"
              >
                {busy ? 'Working…' : labels[action]}
              </Button>
            </div>
          </form>
          <section aria-labelledby="shopper-action-history" className="border-t pt-4">
            <h3 id="shopper-action-history" className="font-medium">
              Recent account activity
            </h3>
            {historyError ? (
              <p role="alert" className="text-sm text-destructive">
                Account activity could not be loaded.
              </p>
            ) : !history ? (
              <p role="status" className="text-sm text-muted-foreground">
                Loading account activity…
              </p>
            ) : !history.length ? (
              <p className="text-sm text-muted-foreground">No account activity recorded.</p>
            ) : (
              <ul className="divide-y">
                {history.map((event) => (
                  <li key={event.id} className="space-y-1 py-2 text-sm">
                    <p>
                      {labels[event.action]}
                      {event.actorName ? ` · ${event.actorName}` : ''}
                    </p>
                    {event.reason && (
                      <p className="break-words text-muted-foreground">{event.reason}</p>
                    )}
                    <time
                      dateTime={event.createdAt}
                      className="font-mono text-xs text-muted-foreground tabular-nums"
                    >
                      {new Date(event.createdAt).toLocaleString('en-GB', {
                        timeZone: 'Asia/Dhaka',
                      })}
                    </time>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </DialogContent>
      </Dialog>
    </AdminPage>
  );
}
