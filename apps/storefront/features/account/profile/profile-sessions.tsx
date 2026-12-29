'use client';

import { useEffect, useState } from 'react';
import type { ShopperActiveSession } from '@maevelle/contracts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { LockIcon, PhoneIcon, ShieldCheckIcon } from '@/components/ui/icons';
import { Notice } from '@/components/ui/notice';
import { showStorefrontToast } from '@/components/ui/storefront-toast';
import { ProfileSessionsSkeleton } from '../account-loading';
import { accountReadCache } from '../account-read-cache';
import { profileDate, profileRequest } from './profile-api';

const sessionsCacheKey = 'profile:sessions';

function isMobileDeviceLabel(label: string): boolean {
  return /iphone|ipad|android|mobile/i.test(label);
}

export function ProfileSessions({ partition }: { partition: string }) {
  const [sessions, setSessions] = useState<ShopperActiveSession[] | undefined>(() =>
    accountReadCache().read<ShopperActiveSession[]>(partition, sessionsCacheKey),
  );
  const [target, setTarget] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    const abort = new AbortController();
    const ticket = accountReadCache().ticket();
    void profileRequest<ShopperActiveSession[]>(partition, '/sessions', { signal: abort.signal })
      .then((data) => {
        if (!abort.signal.aborted) {
          accountReadCache().write(partition, sessionsCacheKey, data, ticket);
          setSessions(data);
        }
      })
      .catch((error: unknown) => {
        if (abort.signal.aborted) return;
        setErrorMessage(
          error instanceof Error ? error.message : 'Sessions could not be loaded.',
        );
      });
    return () => abort.abort();
  }, [partition, attempt]);

  async function revoke() {
    if (!target) return;
    setBusy(true);
    setErrorMessage('');
    try {
      await profileRequest(partition, '/sessions/' + encodeURIComponent(target), {
        method: 'DELETE',
      });
      accountReadCache().invalidateKey(sessionsCacheKey);
      const ticket = accountReadCache().ticket();
      setSessions((current) => {
        const next = current?.filter(({ id, current: own }) =>
          target === 'others' ? own : id !== target,
        );
        if (next) accountReadCache().write(partition, sessionsCacheKey, next, ticket);
        return next;
      });
      showStorefrontToast({
        message: target === 'others' ? 'Other sessions signed out.' : 'Session signed out.',
        icon: 'check',
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'This session could not be signed out.';
      setErrorMessage(msg);
      showStorefrontToast({ message: msg, icon: 'alert', tone: 'danger' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="grid gap-4 lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:gap-8"
      aria-labelledby="shopper-sessions-heading"
    >
      <div className="pt-1">
        <h2
          id="shopper-sessions-heading"
          tabIndex={-1}
          className="font-serif text-headline-md font-semibold text-on-surface"
        >
          Active sessions
        </h2>
        <p className="mt-1 text-body-sm text-on-surface-variant">
          Devices currently signed into your Maevelle account.
        </p>
      </div>
      <div className="min-w-0 rounded-2xl border border-border-subtle bg-surface-container-lowest p-5 sm:p-6">
        {!sessions && !errorMessage && <ProfileSessionsSkeleton label="Loading active sessions…" />}
        {errorMessage && (
          <Notice
            className="mb-3"
            variant="danger"
            action={
              <Button
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => {
                  setErrorMessage('');
                  setAttempt((value) => value + 1);
                }}
              >
                Refresh sessions
              </Button>
            }
          >
            {errorMessage}
          </Notice>
        )}
        {!!sessions?.length && (
          <ul className="divide-y divide-border-subtle">
            {sessions.map((session) => {
              const Icon = isMobileDeviceLabel(session.label) ? PhoneIcon : session.current ? ShieldCheckIcon : LockIcon;
              return (
                <li
                  className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  key={session.id}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      aria-hidden="true"
                      className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-on-surface-variant"
                    >
                      <Icon size={17} />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-body-sm font-semibold text-on-surface">{session.label}</p>
                        {session.current && <Badge variant="brand">Current session</Badge>}
                      </div>
                      <p className="text-caption tabular-nums text-on-surface-variant">
                        {session.lastActiveAt
                          ? `Last active ${profileDate(session.lastActiveAt)}`
                          : `Expires ${profileDate(session.expiresAt)}`}
                      </p>
                    </div>
                  </div>
                  {!session.current && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="rounded-full"
                      disabled={busy}
                      onClick={() => setTarget(session.id)}
                    >
                      Sign out
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {sessions && !sessions.some(({ current }) => !current) && (
          <p className="mt-3 border-t border-border-subtle pt-3 text-caption text-on-surface-variant">
            No other active sessions.
          </p>
        )}
        {sessions?.some(({ current }) => !current) && (
          <div className="mt-4 border-t border-border-subtle pt-3">
            <Button
              variant="outline"
              size="sm"
              className="rounded-full"
              disabled={busy}
              onClick={() => setTarget('others')}
            >
              Sign out other sessions
            </Button>
          </div>
        )}
        <ConfirmDialog
          open={Boolean(target)}
          title={target === 'others' ? 'Sign out other sessions?' : 'Sign out this session?'}
          confirmLabel="Sign out"
          confirmDisabled={busy}
          fallbackFocusId="shopper-sessions-heading"
          onClose={() => setTarget(undefined)}
          onConfirm={revoke}
        >
          {target === 'others'
            ? 'You will stay signed in on this browser.'
            : 'The other browser will need to sign in again.'}
        </ConfirmDialog>
      </div>
    </section>
  );
}
