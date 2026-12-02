'use client';

import { useEffect, useState } from 'react';
import type { ShopperActiveSession } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { profileDate, profileRequest } from './profile-api';

export function ProfileSessions({ partition }: { partition: string }) {
  const [sessions, setSessions] = useState<ShopperActiveSession[]>();
  const [target, setTarget] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error: boolean }>();
  useEffect(() => {
    const abort = new AbortController();
    void profileRequest<ShopperActiveSession[]>(partition, '/sessions', { signal: abort.signal })
      .then((data) => {
        if (!abort.signal.aborted) setSessions(data);
      })
      .catch((error: unknown) => {
        if (abort.signal.aborted) return;
        setFeedback({
          message: error instanceof Error ? error.message : 'Sessions could not be loaded.',
          error: true,
        });
      });
    return () => abort.abort();
  }, [partition, attempt]);

  async function revoke() {
    if (!target) return;
    setBusy(true);
    try {
      await profileRequest(partition, '/sessions/' + encodeURIComponent(target), {
        method: 'DELETE',
      });
      setSessions((current) =>
        current?.filter(({ id, current: own }) => (target === 'others' ? own : id !== target)),
      );
      setFeedback({
        message: target === 'others' ? 'Other sessions signed out.' : 'Session signed out.',
        error: false,
      });
    } catch (error) {
      setFeedback({
        message: error instanceof Error ? error.message : 'This session could not be signed out.',
        error: true,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="min-w-0 rounded-2xl border border-border bg-surface-container-lowest p-5 sm:p-6"
      aria-labelledby="shopper-sessions-heading"
    >
      <h2
        id="shopper-sessions-heading"
        tabIndex={-1}
        className="mb-3 font-serif text-2xl font-semibold"
      >
        Active sessions
      </h2>
      {!sessions && !feedback && <p role="status">Loading sessions…</p>}
      {feedback && (
        <p
          role={feedback.error ? 'alert' : 'status'}
          className={feedback.error ? 'mb-3 text-error' : 'mb-3'}
        >
          {feedback.message}
        </p>
      )}
      {feedback?.error && (
        <Button
          className="mb-3"
          variant="outline"
          onClick={() => {
            setFeedback(undefined);
            setAttempt((value) => value + 1);
          }}
        >
          Refresh sessions
        </Button>
      )}
      {!!sessions?.length && (
        <ul className="divide-y divide-border">
          {sessions.map((session) => (
            <li className="flex flex-wrap items-center justify-between gap-3 py-3" key={session.id}>
              <div className="min-w-0">
                <p className="font-semibold">
                  {session.current ? 'This session · ' : ''}
                  {session.label}
                </p>
                <p className="text-sm text-on-surface-variant">
                  {session.lastActiveAt
                    ? 'Last active ' + profileDate(session.lastActiveAt)
                    : 'Expires ' + profileDate(session.expiresAt)}
                </p>
              </div>
              {!session.current && (
                <Button variant="outline" disabled={busy} onClick={() => setTarget(session.id)}>
                  Sign out this session
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {sessions && !sessions.some(({ current }) => !current) && (
        <p className="text-sm text-on-surface-variant">No other active sessions.</p>
      )}
      {sessions?.some(({ current }) => !current) && (
        <Button
          className="mt-3"
          variant="outline"
          disabled={busy}
          onClick={() => setTarget('others')}
        >
          Sign out other sessions
        </Button>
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
    </section>
  );
}
