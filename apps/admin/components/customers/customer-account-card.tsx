'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import type { AdminShopperDetail, ShopperAccountAdminAction } from '@maevelle/contracts';
import { useAdminCapability } from '@/components/admin-capabilities';
import { Button } from '@/components/ui/button';
import { PagePanel } from '@/components/ui/page-shell';
import { StatusBadge } from '@/components/status-badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { fetchApiData } from '@/lib/api';
import { ShopperSupportCases } from './shopper-support-cases';
import { shopperDate } from './shopper-account-display';
import { ShopperSecurityHistory } from './shopper-security-history';

export const shopperActionLabels: Record<ShopperAccountAdminAction, string> = {
  SUSPEND: 'Suspend sign-in',
  RESTORE: 'Restore sign-in',
  REVOKE_SESSIONS: 'Sign out all sessions',
  SEND_VERIFICATION: 'Send verification email',
  SEND_RESET: 'Send password reset email',
  CANCEL_EMAIL_CHANGE: 'Cancel pending email change',
  REVOKE_SESSION: 'Sign out this session',
};

export function CustomerAccountCard({
  customerId,
  shopperId,
  isReadOnly = false,
  onUpdated,
}: {
  customerId?: string;
  shopperId?: string;
  isReadOnly?: boolean;
  onUpdated?: () => void;
}) {
  const canView = useAdminCapability('customers.shopper.security.view');
  const canManage = useAdminCapability('customers.shopper.access.manage') && !isReadOnly;
  const canSupport = useAdminCapability('customers.relationship.manage');
  const [data, setData] = useState<AdminShopperDetail>();
  const [error, setError] = useState('');
  const [revision, refresh] = useState(0);
  const [action, setAction] = useState<{ type: ShopperAccountAdminAction; sessionId?: string }>();
  const [reason, setReason] = useState('');
  const [feedback, setFeedback] = useState('');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const path = shopperId
    ? '/admin/shopper-accounts/' + shopperId
    : '/admin/customers/' + customerId + '/shopper-account';

  useEffect(() => {
    if (!canView) return;
    const abort = new AbortController();
    void fetchApiData<AdminShopperDetail>(path, { signal: abort.signal })
      .then((result) => {
        if (!abort.signal.aborted) {
          setData(result);
          setError('');
        }
      })
      .catch((cause: unknown) => {
        if (!abort.signal.aborted)
          setError(cause instanceof Error ? cause.message : 'Account details could not be loaded.');
      });
    return () => abort.abort();
  }, [canView, path, revision]);

  function selectAction(type: ShopperAccountAdminAction, sessionId?: string) {
    setAction({ type, ...(sessionId ? { sessionId } : {}) });
    setReason('');
    setFailure('');
    setFeedback('');
  }
  const account = data?.account;
  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || !account || busy || reason.trim().length < 3) return;
    setBusy(true);
    setFailure('');
    try {
      await fetchApiData('/admin/shopper-accounts/' + account.id + '/actions', {
        method: 'POST',
        body: JSON.stringify({
          action: action.type,
          sessionId: action.sessionId,
          version: account.version,
          reason: reason.trim(),
        }),
      });
      setFeedback(
        action.type === 'SEND_RESET' || action.type === 'SEND_VERIFICATION'
          ? 'Email request accepted. Check Security email for delivery.'
          : 'Shopper account updated.',
      );
      setAction(undefined);
      refresh((value) => value + 1);
      onUpdated?.();
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : 'The action could not be completed.');
      refresh((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  if (!canView) return null;
  return (
    <>
      <PagePanel id="account-security" className="space-y-3 p-4 sm:p-5">
        <h2 className="text-base font-semibold">Account &amp; Security</h2>
        {error && (
          <div role="alert" className="space-y-2">
            <p>{error}</p>
            <Button variant="outline" onClick={() => refresh((value) => value + 1)}>
              Retry
            </Button>
          </div>
        )}
        {!data && !error && <p role="status">Loading shopper account…</p>}
        {data && !account && (
          <p className="text-sm text-muted-foreground">
            No shopper login is linked to this customer. Guest purchases have their own ownership
            history.
          </p>
        )}
        {shopperId && account?.customerId && (
          <Link
            className="text-sm underline"
            href={'/customers/' + account.customerId + '#account-security'}
          >
            Open Customer Details
          </Link>
        )}
        {data && account && (
          <>
            <StatusBadge status={account.status} />
            {data.associationStatus && data.associationStatus !== 'ACTIVE' && (
              <p className="text-sm text-muted-foreground">
                Customer association {data.associationStatus.toLowerCase()}. Review from Shopper
                support.
              </p>
            )}
            <dl className="grid gap-2 break-words text-sm">
              <div>
                <dt className="font-medium">Sign-in email</dt>
                <dd>{account.email}</dd>
              </div>
              <div>
                <dt className="font-medium">Verified</dt>
                <dd className="font-mono tabular-nums">{shopperDate(account.verifiedAt)}</dd>
              </div>
              <div>
                <dt className="font-medium">Last recorded sign-in</dt>
                <dd className="font-mono tabular-nums">{shopperDate(data.lastSignInAt)}</dd>
              </div>
              <div>
                <dt className="font-medium">Account contact mobile</dt>
                <dd>{data.mobile ? data.mobile + ' (unverified)' : '—'}</dd>
              </div>
              {data.pendingEmail && (
                <div>
                  <dt className="font-medium">Pending sign-in email</dt>
                  <dd>{data.pendingEmail.address}</dd>
                  <dd className="font-mono tabular-nums">
                    Expires {shopperDate(data.pendingEmail.expiresAt)}
                  </dd>
                </div>
              )}
            </dl>
            {canManage && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  onClick={() =>
                    selectAction(account.status === 'SUSPENDED' ? 'RESTORE' : 'SUSPEND')
                  }
                >
                  {shopperActionLabels[account.status === 'SUSPENDED' ? 'RESTORE' : 'SUSPEND']}
                </Button>
                {account.status !== 'SUSPENDED' && (
                  <>
                    <Button variant="outline" onClick={() => selectAction('REVOKE_SESSIONS')}>
                      Sign out all sessions
                    </Button>
                    <Button
                      variant="outline"
                      disabled={!data.emailReady}
                      onClick={() =>
                        selectAction(
                          account.status === 'VERIFIED' ? 'SEND_RESET' : 'SEND_VERIFICATION',
                        )
                      }
                    >
                      {
                        shopperActionLabels[
                          account.status === 'VERIFIED' ? 'SEND_RESET' : 'SEND_VERIFICATION'
                        ]
                      }
                    </Button>
                  </>
                )}
                {data.pendingEmail && (
                  <Button variant="outline" onClick={() => selectAction('CANCEL_EMAIL_CHANGE')}>
                    Cancel pending email change
                  </Button>
                )}
              </div>
            )}
            {!data.emailReady && (
              <p className="text-sm text-muted-foreground">Hosted account email is unavailable.</p>
            )}
            <h3 className="text-sm font-semibold">Active sessions</h3>
            {data.sessions === null ? (
              <p role="status">Session details are unavailable.</p>
            ) : data.sessions.length === 0 ? (
              <p className="text-sm text-muted-foreground">No active sessions found.</p>
            ) : (
              <ul className="divide-y">
                {data.sessions.map((session) => (
                  <li
                    key={session.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                  >
                    <div>
                      <p>{session.label}</p>
                      <p className="font-mono text-xs text-muted-foreground tabular-nums">
                        Expires {shopperDate(session.expiresAt)}
                      </p>
                    </div>
                    {canManage && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => selectAction('REVOKE_SESSION', session.id)}
                      >
                        Sign out session
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {feedback && (
              <p role="status" className="text-sm">
                {feedback}
              </p>
            )}
          </>
        )}
        <Dialog
          open={Boolean(action)}
          onOpenChange={(open) => {
            if (!open && !busy) setAction(undefined);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {action ? shopperActionLabels[action.type] : 'Manage shopper'}
              </DialogTitle>
              <DialogDescription>
                {action?.type === 'SUSPEND'
                  ? 'Existing sessions and pending recovery are invalidated. The shopper cannot sign in until access is restored.'
                  : action?.type === 'RESTORE'
                    ? 'The shopper can sign in again once their verification requirements are met.'
                    : action?.type === 'REVOKE_SESSIONS'
                      ? 'All shopper sessions are signed out and any pending email change is cancelled.'
                      : action?.type === 'CANCEL_EMAIL_CHANGE'
                        ? 'The existing sign-in email remains in use and the confirmation link expires.'
                        : action?.type === 'REVOKE_SESSION'
                          ? 'The selected device must sign in again.'
                          : 'A fresh request goes to the current sign-in address, subject to delivery limits.'}
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={(event) => void apply(event)} className="space-y-3">
              <Label htmlFor="shopper-control-reason">Reason</Label>
              <Textarea
                id="shopper-control-reason"
                required
                minLength={3}
                maxLength={500}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
              {failure && (
                <p role="alert" className="text-sm text-destructive">
                  {failure}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={busy || reason.trim().length < 3}>
                  Confirm
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setAction(undefined)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </PagePanel>
      {account && <ShopperSecurityHistory shopperId={account.id} revision={revision} showEvents />}
      {account && canSupport && (
        <ShopperSupportCases
          shopperId={account.id}
          customerId={account.customerId ?? undefined}
          isReadOnly={isReadOnly}
          associationStatus={data?.associationStatus ?? null}
          onUpdated={() => {
            refresh((value) => value + 1);
            onUpdated?.();
          }}
        />
      )}
    </>
  );
}
