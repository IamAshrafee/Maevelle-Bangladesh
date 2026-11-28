'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useAdminContext } from '@/components/admin-capabilities';
import { Button } from '@/components/ui/button';
import { ActionDialog } from '@/components/ui/action-dialog';
import { createFinanceCommand } from '@/lib/finance/command';
import { fetchApiData } from '@/lib/api';
import {
  clearPendingFinanceCommand,
  financeOwnerKey,
  financePendingEvent,
  readPendingFinanceCommand,
  savePendingFinanceCommand,
  type PendingFinanceCommand,
} from '@/lib/finance/pending-command';

export function FinanceRecoveryNotice() {
  const owner = useAdminContext();
  const currentOwner = useRef(financeOwnerKey(owner));
  currentOwner.current = financeOwnerKey(owner);
  const [pending, setPending] = useState<PendingFinanceCommand>();
  const [serverSaved, setServerSaved] = useState(false);
  const readVersion = useRef(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState(false);
  const [send] = useState(createFinanceCommand);
  const read = useCallback(() => {
    if (!owner.organizationId || !owner.actorId) return;
    const version = ++readVersion.current;
    const ownerKey = financeOwnerKey(owner);
    const current = () => currentOwner.current === ownerKey && version === readVersion.current;
    try {
      setError('');
      const local = readPendingFinanceCommand(owner);
      if (local) {
        setServerSaved(false);
        setPending(local);
        return;
      }
      setPending(undefined);
      setServerSaved(false);
      void fetchApiData<{
        pending: { route: string; request_body: Record<string, unknown> } | null;
      }>(
        '/admin/finance/pending-command',
        { headers: { 'x-organization-id': owner.organizationId } },
        { requireData: true },
      )
        .then(({ pending: saved }) => {
          if (!current() || !saved) return;
          const { idempotencyKey, ...details } = saved.request_body;
          if (typeof idempotencyKey !== 'string' || !idempotencyKey)
            throw new Error('The server could not confirm the saved request key.');
          setServerSaved(true);
          setPending({
            path: saved.route,
            payload: JSON.stringify(details),
            body: JSON.stringify({ ...details, idempotencyKey }),
            owner: ownerKey,
            idempotent: true,
          });
        })
        .catch((error: unknown) => {
          if (current())
            setError(error instanceof Error ? error.message : 'Server recovery is unavailable.');
        });
    } catch (error) {
      setPending(undefined);
      setServerSaved(false);
      setError(error instanceof Error ? error.message : 'Recovery details are unavailable.');
    }
  }, [owner.organizationId, owner.actorId]);
  useEffect(() => {
    setNotice('');
    setBusy(false);
    read();
    window.addEventListener(financePendingEvent, read);
    return () => {
      readVersion.current += 1;
      window.removeEventListener(financePendingEvent, read);
    };
  }, [read]);

  async function retry() {
    if (!pending || !pending.idempotent || pending.owner !== currentOwner.current) return;
    const submittedOwner = currentOwner.current;
    setBusy(true);
    setError('');
    try {
      if (serverSaved) savePendingFinanceCommand(owner, pending);
      await send(pending.path, JSON.parse(pending.payload) as Record<string, unknown>, owner, true);
      if (currentOwner.current !== submittedOwner) return;
      read();
      setNotice(
        'The saved request was confirmed. Refresh the workspace to load current balances and records.',
      );
    } catch (error) {
      if (currentOwner.current === submittedOwner)
        setError(error instanceof Error ? error.message : 'Recovery could not be confirmed.');
    } finally {
      setBusy(false);
    }
  }

  if (!pending && !error && !notice) return null;
  const details =
    pending?.owner === currentOwner.current
      ? (JSON.parse(pending.payload) as Record<string, unknown>)
      : {};
  const amount = details.amount ?? details.openingBalance;
  const operation = pending?.path.endsWith('/transfers')
    ? 'Transfer between accounts'
    : pending?.path.endsWith('/opening-balance')
      ? 'Opening balance'
      : pending?.path.endsWith('/cod-settlements')
        ? 'Courier remittance'
        : pending?.path === '/admin/finance/accounts'
          ? 'Create account'
          : 'Financial operation';
  return (
    <section
      aria-label="Financial request recovery"
      className="rounded-lg border border-warning/50 bg-warning/5 p-4 space-y-3"
    >
      <strong className="block text-sm">
        {notice ? 'Financial request recovered' : 'Financial request awaiting confirmation'}
      </strong>
      {pending ? (
        <p className="text-sm">
          {serverSaved
            ? 'The server saved this pending request. Retrying uses its original details and key.'
            : 'This browser saved a request without a confirmed outcome. Review activity or retry with its original details and key.'}
        </p>
      ) : null}
      {pending ? <p className="text-sm font-medium">{operation}</p> : null}
      {amount ? (
        <p className="text-sm">
          Submitted amount: <span className="font-mono tabular-nums">{String(amount)}</span>
        </p>
      ) : null}
      {typeof details.name === 'string' ? <p className="text-sm">Account: {details.name}</p> : null}
      {typeof details.reference === 'string' ? (
        <p className="text-sm break-words">Reference: {details.reference}</p>
      ) : null}
      {typeof details.remittanceReference === 'string' ? (
        <p className="text-sm break-words">Remittance: {details.remittanceReference}</p>
      ) : null}
      {Array.isArray(details.allocations) ? (
        <p className="text-sm">Payments included: {details.allocations.length}</p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="text-sm">
          {notice}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {typeof details.sourceAccountId === 'string' ? (
          <Button
            size="sm"
            variant="outline"
            render={
              <Link href={`/finance/accounts/${encodeURIComponent(details.sourceAccountId)}`} />
            }
          >
            View sending account
          </Button>
        ) : null}
        {typeof details.destinationAccountId === 'string' ? (
          <Button
            size="sm"
            variant="outline"
            render={
              <Link
                href={`/finance/accounts/${encodeURIComponent(details.destinationAccountId)}`}
              />
            }
          >
            View receiving account
          </Button>
        ) : null}
        {pending?.idempotent ? (
          <Button size="sm" onClick={() => void retry()} disabled={busy}>
            {busy ? 'Recovering…' : 'Retry saved request'}
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="outline"
          onClick={() => window.location.reload()}
          disabled={busy}
        >
          Refresh workspace
        </Button>
        {!serverSaved && (pending || error) ? (
          <Button size="sm" variant="outline" onClick={() => setReview(true)} disabled={busy}>
            I reviewed the account activity
          </Button>
        ) : null}
      </div>
      <ActionDialog
        open={review}
        onOpenChange={setReview}
        title="Confirm financial activity review"
        description="Confirm that you checked whether the previous operation was recorded. Clearing recovery details permits a new operation; it does not cancel or reverse money already recorded."
        error={error || null}
        submitLabel="Clear recovery after review"
        onSubmit={(event) => {
          event.preventDefault();
          try {
            clearPendingFinanceCommand(owner);
            setPending(undefined);
            setError('');
            setReview(false);
            read();
          } catch (error) {
            setError(
              error instanceof Error ? error.message : 'Recovery details could not be cleared.',
            );
          }
        }}
      >
        <p className="text-sm">
          For a confirmed operation, retain the existing record. For an unconfirmed or missing
          operation, investigate it before submitting another request.
        </p>
      </ActionDialog>
    </section>
  );
}
