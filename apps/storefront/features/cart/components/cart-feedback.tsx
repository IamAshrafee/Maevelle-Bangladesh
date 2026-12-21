'use client';
import { useId, useRef, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { cartStore } from '../browser-runtime';
import { CartRecoveryActions } from './cart-recovery-actions';
import { useCartSnapshot } from '../use-cart';

export function CartFeedback({
  surface = 'page',
  onNavigate,
  feedbackId: suppliedFeedbackId,
}: {
  surface?: 'page' | 'drawer';
  onNavigate?: () => void;
  feedbackId?: string;
}) {
  const state = useCartSnapshot();
  const id = useId();
  const drawer = surface === 'drawer';
  const feedbackId = suppliedFeedbackId ?? (drawer ? id : 'cart-feedback');
  const status = useRef<HTMLDivElement>(null);
  const [acting, setActing] = useState(false);
  const [signOutUnconfirmed, setSignOutUnconfirmed] = useState(false);
  async function act(task: () => Promise<unknown>) {
    setActing(true);
    try {
      await task();
    } catch {
      /* The controller retains typed recovery state. */
    } finally {
      setActing(false);
      status.current?.focus();
    }
  }
  const message = state.issue?.message ?? state.notice;
  return (
    <div
      className={
        drawer
          ? 'min-w-0 scroll-mt-16 break-words'
          : 'mx-auto w-full min-w-0 max-w-7xl scroll-mt-24 break-words px-4 sm:px-6'
      }
      id={feedbackId}
      ref={status}
      tabIndex={-1}
    >
      {drawer && state.sync === 'refreshing' && state.confirmed && !state.issue && (
        <p role="status" className="py-3 text-sm text-on-surface-variant">
          Checking your bag for the latest prices and availability…
        </p>
      )}
      {message || ['pending', 'initializing', 'resetting'].includes(state.sync) ? (
        <Notice
          className={drawer ? 'my-3' : undefined}
          variant={state.issue ? 'warning' : 'info'}
          role="status"
          aria-live="polite"
          title={state.mode === 'ambiguous' ? 'Choose a shopping bag' : 'Shopping bag'}
        >
          <p>
            {message ??
              (state.sync === 'initializing'
                ? 'Establishing your bag session…'
                : 'Saving your bag action…')}
          </p>
          {drawer && state.issue && state.confirmed && (
            <p className="mt-2">
              Showing the last confirmed bag. Prices and availability may have changed.
            </p>
          )}
          {!drawer && !state.issue && state.notice === 'Added to your bag.' && (
            <Link
              href="/cart"
              className="inline-flex min-h-12 items-center font-semibold text-primary underline"
            >
              Review bag
            </Link>
          )}
          {!state.recoveryPersisted && state.pending ? (
            <p className="mt-2">
              Browser storage is unavailable for this action. Keep this tab open until its result is
              confirmed.
            </p>
          ) : null}
          {state.mode === 'ambiguous' ? (
            <div className="mt-3 flex flex-wrap gap-2" aria-label="Available shopping bags">
              {state.contexts.map((context, index) => (
                <Button
                  key={context}
                  variant="outline"
                  disabled={acting}
                  onClick={() => void act(() => cartStore.selectContext(context))}
                >
                  Review bag {index + 1}
                </Button>
              ))}
            </div>
          ) : null}
          {state.mode === 'ready' && state.contexts.length > 1 ? (
            <Button
              className="mt-3"
              variant="outline"
              disabled={acting || Boolean(state.pending)}
              onClick={() => void act(() => cartStore.reviewContexts())}
            >
              Review other bags
            </Button>
          ) : null}
          <CartRecoveryActions
            state={state}
            acting={acting}
            act={act}
            fallbackFocusId={feedbackId}
            trackRecovery={!drawer}
          />
          {state.pending && state.issue?.recovery === 'sign-in' && (
            <Link
              href="/account"
              onClick={() => onNavigate?.()}
              className="inline-flex min-h-12 items-center text-primary underline"
            >
              Sign in to recover this bag action
            </Link>
          )}
          {state.issue &&
          !state.pending &&
          state.mode !== 'ambiguous' &&
          state.issue.recovery !== 'wait' ? (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <Button
                variant="outline"
                disabled={acting}
                onClick={() => void act(() => cartStore.reconcile())}
              >
                Check bag again
              </Button>
              {state.issue.recovery === 'sign-in' ? (
                <Link
                  className="inline-flex min-h-12 items-center text-primary underline"
                  href="/account"
                  onClick={() => onNavigate?.()}
                >
                  Go to your account
                </Link>
              ) : null}
              {state.owner === 'checking' && state.issue.code === 'SESSION_EXPIRED' ? (
                <Button
                  variant="ghost"
                  disabled={acting}
                  onClick={() =>
                    void act(async () => {
                      setSignOutUnconfirmed(false);
                      try {
                        await cartStore.signOutShopper();
                      } catch {
                        setSignOutUnconfirmed(true);
                      }
                    })
                  }
                >
                  Continue as guest
                </Button>
              ) : null}
              {!drawer && (
                <Link
                  className="inline-flex min-h-12 items-center text-primary underline"
                  href="/cart"
                >
                  Review bag
                </Link>
              )}
            </div>
          ) : null}
          {signOutUnconfirmed && state.issue?.recovery === 'sign-in' && (
            <p className="mt-2">Sign-out could not be confirmed. Try again or sign in.</p>
          )}
        </Notice>
      ) : (
        <div role="status" aria-live="polite">
          {drawer && (state.mode === 'loading' || state.mode === 'idle') ? (
            <p className="py-3 text-sm text-on-surface-variant">Loading your bag…</p>
          ) : null}
        </div>
      )}
    </div>
  );
}
