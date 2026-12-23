'use client';
import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { hasRecentAnchoredBubble } from '@/components/commerce/fly-to-target';
import { Button } from '@/components/ui/button';
import { AlertCircleIcon, CloseIcon } from '@/components/ui/icons';
import { Notice } from '@/components/ui/notice';
import { showStorefrontToast } from '@/components/ui/storefront-toast';
import { cartStore } from '../browser-runtime';
import { isTransientCartIssue } from '../errors';
import type { CartIssue } from '../types';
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
  const [dismissedDrawerIssue, setDismissedDrawerIssue] = useState<CartIssue | null>(null);
  const handledIssuesRef = useRef<WeakSet<CartIssue>>(new WeakSet());
  const suppressedDrawerIssuesRef = useRef<WeakSet<CartIssue>>(new WeakSet());
  const transientIssue = isTransientCartIssue(state.issue);

  useEffect(() => {
    if (!state.issue || !transientIssue) return;
    if (handledIssuesRef.current.has(state.issue)) return;
    handledIssuesRef.current.add(state.issue);

    // If an interactive button already owns this transient error via a bubble popover
    // (or a guard scope is active), permanently suppress fallback toast/pill for this issue object.
    if (hasRecentAnchoredBubble()) {
      suppressedDrawerIssuesRef.current.add(state.issue);
      return;
    }

    if (drawer) return;
    // Open native <dialog> drawers or modal sheets sit above the page and render their own
    // compact dismissible alert pill, so skip queuing a toast behind them.
    if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
    showStorefrontToast({
      message: state.issue.message,
      icon: 'alert',
      tone: 'danger',
      durationMs: 4200,
    });
  }, [drawer, state.issue, transientIssue]);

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
  const hasCriticalRecovery = Boolean(
    (state.issue && !transientIssue) ||
      state.mode === 'ambiguous' ||
      (state.pending && !state.recoveryPersisted) ||
      (state.mode === 'ready' && state.contexts.length > 1),
  );
  const showDrawerTransient =
    drawer &&
    transientIssue &&
    state.issue !== null &&
    dismissedDrawerIssue !== state.issue &&
    !suppressedDrawerIssuesRef.current.has(state.issue) &&
    !hasRecentAnchoredBubble();
  const srMessage =
    message ??
    (state.sync === 'initializing'
      ? 'Opening your bag…'
      : ['pending', 'resetting'].includes(state.sync)
        ? 'Updating your bag…'
        : drawer && (state.mode === 'loading' || state.mode === 'idle')
          ? 'Loading your bag…'
          : drawer && state.sync === 'refreshing' && state.confirmed
            ? 'Checking latest prices and stock…'
            : '');
  return (
    <div
      className={
        drawer
          ? 'min-w-0 scroll-mt-16 break-words'
          : hasCriticalRecovery
            ? 'mx-auto my-3 w-full min-w-0 max-w-storefront scroll-mt-24 break-words px-gutter sm:px-gutter-desktop'
            : 'sr-only'
      }
      id={feedbackId}
      ref={status}
      tabIndex={-1}
    >
      {showDrawerTransient && state.issue ? (
        <div
          className="my-3 flex items-start justify-between gap-2 rounded-xl border border-danger/25 bg-error-container px-3 py-2.5 text-xs font-medium text-on-error-container"
          role="alert"
        >
          <span className="flex min-w-0 items-start gap-2">
            <AlertCircleIcon aria-hidden="true" className="mt-0.5 shrink-0" size={14} />
            <span className="min-w-0">{state.issue.message}</span>
          </span>
          <button
            aria-label="Dismiss message"
            className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-on-error-container/75 transition-colors hover:bg-on-error-container/10 hover:text-on-error-container"
            onClick={() => setDismissedDrawerIssue(state.issue)}
            type="button"
          >
            <CloseIcon size={12} />
          </button>
        </div>
      ) : null}
      {hasCriticalRecovery ? (
        <Notice
          className={drawer ? 'my-3' : undefined}
          variant={state.issue ? 'warning' : 'info'}
          role={state.issue ? 'alert' : 'status'}
          aria-live="polite"
          title={state.mode === 'ambiguous' ? 'Choose a shopping bag' : 'Shopping bag'}
        >
          {message ? <p>{message}</p> : null}
          {drawer && state.issue && state.confirmed && (
            <p className="mt-2">
              Showing your last saved bag. Prices or stock may have changed.
            </p>
          )}
          {!state.recoveryPersisted && state.pending ? (
            <p className="mt-2">Please keep this tab open until your update finishes.</p>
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
            <p className="mt-2">Could not sign you out. Please try again or sign in.</p>
          )}
        </Notice>
      ) : (
        <p className="sr-only" role="status" aria-live="polite">
          {srMessage}
        </p>
      )}
    </div>
  );
}
