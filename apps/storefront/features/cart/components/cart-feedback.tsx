'use client';
import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { hasRecentAnchoredBubble } from '@/components/commerce/fly-to-target';
import { Button } from '@/components/ui/button';
import { AlertCircleIcon, CloseIcon } from '@/components/ui/icons';
import { showStorefrontToast, tryOpenBagDrawer } from '@/components/ui/storefront-toast';
import { cartStore } from '../browser-runtime';
import { isTransientCartIssue } from '../errors';
import type { CartIssue, CartSnapshot } from '../types';
import { CartRecoveryActions } from './cart-recovery-actions';
import { useCartSnapshot } from '../use-cart';

function isBagQuietRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  return (
    pathname.startsWith('/checkout') ||
    pathname.startsWith('/orders/') ||
    pathname === '/orders'
  );
}

function isGuestSessionCode(code: string | undefined): boolean {
  return code === 'SESSION_EXPIRED' || code === 'INVALID_SESSION';
}

function resolveBagMessage(state: CartSnapshot): string | null {
  if (
    isGuestSessionCode(state.issue?.code) &&
    state.owner === 'guest' &&
    state.mode === 'expired'
  ) {
    return 'Your previous bag session expired. You can check again or start a fresh bag.';
  }
  return state.issue?.message ?? state.notice;
}

function buildSrMessage(state: CartSnapshot, drawer = false): string {
  const message = resolveBagMessage(state);
  return (
    message ??
    (state.sync === 'initializing'
      ? 'Opening your bag…'
      : ['pending', 'resetting'].includes(state.sync)
        ? 'Updating your bag…'
        : drawer && (state.mode === 'loading' || state.mode === 'idle')
          ? 'Loading your bag…'
          : drawer && state.sync === 'refreshing' && state.confirmed
            ? 'Checking latest prices and stock…'
            : '')
  );
}

/**
 * Quiet background listener mounted once in RootLayout.
 * Never renders a banner above the navbar, and stays completely silent
 * during checkout and order confirmation so customers are never distracted.
 */
export function GlobalCartFeedback() {
  const state = useCartSnapshot();
  const pathname = usePathname();
  const router = useRouter();
  const handledIssuesRef = useRef<WeakSet<CartIssue>>(new WeakSet());
  const transientIssue = isTransientCartIssue(state.issue);
  const quietRoute = isBagQuietRoute(pathname);
  const onCartPage = pathname === '/cart';

  useEffect(() => {
    if (quietRoute || onCartPage) return;
    if (!state.issue) return;
    if (handledIssuesRef.current.has(state.issue)) return;
    handledIssuesRef.current.add(state.issue);

    if (transientIssue) {
      if (hasRecentAnchoredBubble()) return;
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
      showStorefrontToast({
        message: state.issue.message,
        icon: 'alert',
        tone: 'danger',
        durationMs: 4200,
      });
      return;
    }

    if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
    const isExpiredGuest = isGuestSessionCode(state.issue.code) && state.owner === 'guest';
    showStorefrontToast({
      message: isExpiredGuest
        ? 'Your previous bag session expired'
        : 'Your bag needs a quick check',
      icon: 'bag',
      tone: 'neutral',
      durationMs: 5200,
      action: {
        label: 'View bag',
        onClick: () => {
          if (!tryOpenBagDrawer()) router.push('/cart');
        },
      },
    });
  }, [onCartPage, quietRoute, router, state.issue, state.owner, transientIssue]);

  return (
    <p className="sr-only" role="status" aria-live="polite">
      {quietRoute ? '' : buildSrMessage(state)}
    </p>
  );
}

/**
 * Contextual bag feedback rendered only inside the `/cart` page or the Bag Drawer.
 */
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
  const suppressedDrawerIssuesRef = useRef<WeakSet<CartIssue>>(new WeakSet());
  const transientIssue = isTransientCartIssue(state.issue);
  const hasCriticalRecovery = Boolean(
    (state.issue && !transientIssue) ||
      state.mode === 'ambiguous' ||
      (state.pending && !state.recoveryPersisted) ||
      (state.mode === 'ready' && state.contexts.length > 1),
  );

  useEffect(() => {
    if (!drawer || !state.issue || !transientIssue) return;
    if (hasRecentAnchoredBubble()) {
      suppressedDrawerIssuesRef.current.add(state.issue);
    }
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

  const message = resolveBagMessage(state);
  const showDrawerTransient =
    drawer &&
    transientIssue &&
    state.issue !== null &&
    dismissedDrawerIssue !== state.issue &&
    !suppressedDrawerIssuesRef.current.has(state.issue) &&
    !hasRecentAnchoredBubble();

  return (
    <div
      className={
        drawer
          ? 'min-w-0 scroll-mt-16 break-words'
          : hasCriticalRecovery
            ? 'mb-5 min-w-0 scroll-mt-24 break-words sm:mb-6'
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
        <section
          aria-live="polite"
          role={state.issue ? 'alert' : 'status'}
          className={
            drawer
              ? 'my-3 space-y-3 rounded-2xl border border-border-subtle bg-surface-container-low/80 p-4'
              : 'space-y-3 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 sm:p-5'
          }
        >
          <div className="flex items-start gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-container text-primary">
              <AlertCircleIcon aria-hidden="true" size={18} />
            </div>
            <div className="min-w-0 space-y-1">
              <h2 className="text-label-lg font-semibold text-on-surface">
                {state.mode === 'ambiguous'
                  ? 'Choose a shopping bag'
                  : state.owner === 'guest' && isGuestSessionCode(state.issue?.code)
                    ? 'Previous bag session expired'
                    : 'Your shopping bag needs a quick check'}
              </h2>
              {message ? (
                <p className="text-body-sm leading-relaxed text-on-surface-variant">{message}</p>
              ) : null}
              {drawer && state.issue && state.confirmed ? (
                <p className="text-caption text-on-surface-variant">
                  Showing your last saved bag. Prices or stock may have changed.
                </p>
              ) : null}
              {!state.recoveryPersisted && state.pending ? (
                <p className="text-caption text-on-surface-variant">
                  Keep this tab open until your update finishes.
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:pl-12">
            {state.mode === 'ambiguous' ? (
              state.contexts.length > 0 ? (
                state.contexts.map((context, index) => (
                  <Button
                    key={context}
                    size="sm"
                    className="rounded-full"
                    variant="outline"
                    disabled={acting}
                    onClick={() => void act(() => cartStore.selectContext(context))}
                  >
                    Review bag {index + 1}
                  </Button>
                ))
              ) : (
                <>
                  <Button
                    size="sm"
                    className="rounded-full"
                    variant="primary"
                    disabled={acting}
                    onClick={() => void act(() => cartStore.reconcile())}
                  >
                    Check bag again
                  </Button>
                  {state.owner === 'guest' && (
                    <Button
                      size="sm"
                      className="rounded-full"
                      variant="outline"
                      disabled={acting}
                      onClick={() => void act(() => cartStore.forgetSession())}
                    >
                      Start a fresh bag
                    </Button>
                  )}
                </>
              )
            ) : null}
            {state.mode === 'ready' && state.contexts.length > 1 ? (
              <Button
                size="sm"
                className="rounded-full"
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
            {state.pending && state.issue?.recovery === 'sign-in' ? (
              <Link
                href="/account"
                onClick={() => onNavigate?.()}
                className="inline-flex min-h-9 items-center rounded-full px-3 text-body-sm font-semibold text-primary underline-offset-4 hover:underline"
              >
                Sign in to recover
              </Link>
            ) : null}
            {state.issue &&
            !state.pending &&
            state.mode !== 'ambiguous' &&
            state.issue.recovery !== 'wait' ? (
              <>
                <Button
                  size="sm"
                  className="rounded-full"
                  variant="primary"
                  disabled={acting}
                  onClick={() => void act(() => cartStore.reconcile())}
                >
                  Check bag again
                </Button>
                {state.issue.recovery === 'sign-in' && state.owner !== 'guest' ? (
                  <Link
                    className="inline-flex min-h-9 items-center rounded-full px-3 text-body-sm font-semibold text-primary underline-offset-4 hover:underline"
                    href="/account"
                    onClick={() => onNavigate?.()}
                  >
                    Sign in
                  </Link>
                ) : null}
                {state.owner === 'checking' &&
                [
                  'SESSION_EXPIRED',
                  'INVALID_SESSION',
                  'UNAUTHENTICATED',
                  'SHOPPER_SESSION_REQUIRED',
                ].includes(state.issue.code) ? (
                  <Button
                    size="sm"
                    className="rounded-full"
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
              </>
            ) : null}
          </div>

          {signOutUnconfirmed && state.issue?.recovery === 'sign-in' ? (
            <p className="text-caption text-error sm:pl-12">
              Could not sign you out. Please try again or sign in.
            </p>
          ) : null}
        </section>
      ) : (
        <p className="sr-only" role="status" aria-live="polite">
          {buildSrMessage(state, drawer)}
        </p>
      )}
    </div>
  );
}
