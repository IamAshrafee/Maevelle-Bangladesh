'use client';

import { clearAllCheckoutDeliveryDrafts } from '@/features/checkout/delivery-draft';
import { announceShopperTransition } from '@/lib/auth/shopper-transitions';
import { shopperAuthRequest } from '@/lib/auth/shopper-auth-request';
import { storefrontCrossTabSync } from '@/lib/browser/cross-tab-sync';

import { emitCartObservation } from '@/lib/analytics/cart-telemetry';
import { measureCartAddition } from '@/lib/analytics/confirmed-commerce';
import {
  ACTION_TOAST_DURATION_MS,
  showStorefrontToast,
} from '@/components/ui/storefront-toast';
import { hasRecentAnchoredBubble } from '@/components/commerce/fly-to-target';
import { cartApi, createCartApi } from './api';
import { createCartController, type CartController } from './controller';
import { createCartJournal } from './pending-journal';
import { resolveCartShopper } from './shopper-authority';
import { invalidateShopperSessionCache } from '@/lib/auth/shopper-session';
import { subscribeReturnRevalidation } from '@/lib/browser/return-revalidation';
import { cartIssue } from './errors';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import { EMPTY_CART_SNAPSHOT } from './types';

const CHANNEL = 'maevelle:cart-coordination:v1';
const CART_SIGNAL = 'maevelle_cart_hint_v1';
const RESET_SIGNAL = 'maevelle_cart_session_signal_v1';
const SIGNAL = 'maevelle_cart_identity_v1';
const WISHLIST_AUTH_SIGNAL = 'maevelle_shopper_auth_signal';
const uuid = /^[0-9a-f-]{36}$/i;
let runtime: ReturnType<typeof createRuntime> | null = null;
function createRuntime() {
  let channel: BroadcastChannel | null = null;
  let clients = 0;
  let activeSurfaces = 0;
  let cleanup: (() => void) | null = null;
  let started = false,
    authHold = false,
    lastHint = 0;
  const isHighStakesSurface = () =>
    activeSurfaces > 0 ||
    (typeof window !== 'undefined' &&
      /^\/(?:cart|checkout)(?:\/|$)/.test(window.location.pathname));
  let hintTimer: ReturnType<typeof setTimeout> | undefined;
  let deferredRemoteRefresh = false;
  let deferredCheckTimer: ReturnType<typeof setTimeout> | undefined;
  const seen = new Set<string>();
  const storage = {
    getItem: (key: string) => {
      try {
        return window.sessionStorage.getItem(key);
      } catch {
        return null;
      }
    },
    setItem: (key: string, value: string) => {
      // Do NOT swallow write errors here; journal.save() needs to catch them
      // so recoveryPersisted accurately warns shoppers in restricted WebViews.
      window.sessionStorage.setItem(key, value);
    },
    removeItem: (key: string) => {
      try {
        window.sessionStorage.removeItem(key);
      } catch {
        /* Storage is optional in restricted WebViews. */
      }
    },
  };
  const guestJournal = createCartJournal(storage);
  const accountMarker = 'maevelle_cart_account_seen_v1';
  let accountExpected = false;
  try {
    accountExpected = storage.getItem(accountMarker) === '1';
  } catch {
    /* Storage is optional. */
  }
  let authorityCheck: Promise<unknown> | null = null;
  let authorityAbort: AbortController | null = null;
  let authorityResolved = false;
  let partition: string | null = null;
  let allowGuest = false;

  function checkOwner(force = false, silent = false) {
    if (authHold) return Promise.resolve();
    if (authorityCheck && !force) return authorityCheck;
    authorityAbort?.abort();
    const abort = new AbortController();
    authorityAbort = abort;
    const preserveCurrent = silent && authorityResolved;
    if (!preserveCurrent) {
      authorityResolved = false;
      controller.ownerTransition(true);
    }
    const task = (async () => {
      let next: string | null;
      try {
        next = await resolveCartShopper(abort.signal);
        if (abort.signal.aborted) return;
        if (!next && accountExpected && !allowGuest)
          throw new StorefrontClientApiError(
            401,
            'SESSION_EXPIRED',
            'Sign in to check your account bag.',
          );
      } catch (error) {
        if (abort.signal.aborted) return;
        const expired = error instanceof StorefrontClientApiError && error.status === 401;
        controller.authorityUnavailable(
          {
            ...cartIssue(error, Date.now()),
            message: expired
              ? 'Sign in again to access your account bag.'
              : 'We could not check your shopper session. Check your bag again.',
          },
          expired,
        );
        return;
      }
      const ownerChanged = next !== partition;
      accountExpected = Boolean(next);
      allowGuest = false;
      try {
        if (next) storage.setItem(accountMarker, '1');
        else storage.removeItem(accountMarker);
      } catch {
        /* The active tab still holds the ownership fence. */
      }
      if (preserveCurrent && !ownerChanged) {
        const snapshot = controller.getSnapshot();
        // Avoid re-hitting 404 carts/current for an already-confirmed empty guest bag on plain focus.
        if (!next && snapshot.mode === 'empty' && !snapshot.confirmed) return;
        return controller.refresh();
      }
      if (preserveCurrent && ownerChanged) {
        controller.ownerTransition(true);
      }
      partition = next;
      authorityResolved = true;
      return controller.settleOwner({
        partition: next,
        api: next ? createCartApi(next) : cartApi,
        journal: next ? createCartJournal(storage, Date.now, next) : guestJournal,
      });
    })().finally(() => {
      if (authorityCheck === task) authorityCheck = null;
    });
    authorityCheck = task;
    return task;
  }
  function post(message: Record<string, unknown>) {
    try {
      const hint = { ...message, nonce: crypto.randomUUID() };
      channel?.postMessage(hint);
      if (message.kind === 'cart') {
        storefrontCrossTabSync.recordLocalRevision('cart');
        try {
          localStorage.setItem(CART_SIGNAL, JSON.stringify(hint));
        } catch {
          /* Focus/poll fallback. */
        }
      }
    } catch {
      /* Hints are optional. */
    }
  }
  const controller = createCartController({
    api: cartApi,
    journal: guestJournal,
    coordinate: async (task) => {
      if (typeof navigator.locks?.request !== 'function') return task();
      let entered = false;
      const waiting = new AbortController();
      const timer = setTimeout(() => waiting.abort(), 20000);
      try {
        return await navigator.locks.request(
          'maevelle:cart-bootstrap',
          { signal: waiting.signal },
          () => {
            entered = true;
            return task();
          },
        );
      } catch (error) {
        // Cookie/storage policy can deny Web Locks before the callback runs.
        // Optional coordination must not bypass the server's cookie round-trip barrier.
        if (
          !entered &&
          error instanceof DOMException &&
          ['SecurityError', 'NotSupportedError'].includes(error.name)
        )
          return task();
        throw error;
      } finally {
        clearTimeout(timer);
      }
    },
    surface: () => window.location.pathname,
    observe: (interaction) => {
      void emitCartObservation(interaction);
    },
    observeCommittedAdd: measureCartAddition,
    onOptimisticRejection: (event) => {
      if (hasRecentAnchoredBubble()) return;
      showStorefrontToast({
        message: event.issue.message,
        icon: 'alert',
        tone: 'danger',
        durationMs: ACTION_TOAST_DURATION_MS,
        ...(event.retry
          ? {
              action: {
                label: 'Retry',
                ariaLabel: 'Retry updating your bag',
                onClick: event.retry,
              },
            }
          : {}),
      });
    },
    sessionSignal: (phase) => {
      post({ kind: 'session', phase });
      storefrontCrossTabSync.recordLocalRevision('cart');
      try {
        localStorage.setItem(RESET_SIGNAL, JSON.stringify({ phase, nonce: crypto.randomUUID() }));
      } catch {
        /* Optional hint only. */
      }
    },
    wishlistChanged: (owner) => {
      void import('../wishlist/wishlist-store')
        .then(({ wishlistStore }) => wishlistStore.reconcileCartTransfer(owner))
        .catch(() => {
          /* Wishlist can reconcile independently on focus or next visit. */
        });
    },
    notify: (context, revision) => post({ kind: 'cart', context, revision }),
  });
  function refresh() {
    if (document.visibilityState === 'visible' && !authHold)
      void (authorityResolved ? controller.refresh() : checkOwner()).catch(() => undefined);
  }
  function scheduleDeferredRemoteRefresh() {
    if (deferredCheckTimer) return;
    deferredCheckTimer = setTimeout(() => {
      deferredCheckTimer = undefined;
      if (!deferredRemoteRefresh || authHold || !authorityResolved) return;
      if (controller.hasPendingOptimistic()) {
        scheduleDeferredRemoteRefresh();
        return;
      }
      deferredRemoteRefresh = false;
      if (document.visibilityState === 'visible') {
        void controller.refresh(true).catch(() => undefined);
      }
    }, 600);
  }
  function receiveCart(hint: Record<string, unknown>) {
    const snapshot = controller.getSnapshot();
    const current = snapshot.confirmed;
    if (
      !authorityResolved ||
      snapshot.owner === 'checking' ||
      typeof hint.context !== 'string' ||
      !uuid.test(hint.context) ||
      !Number.isSafeInteger(hint.revision) ||
      Number(hint.revision) < 1 ||
      (current
        ? current.ownerContext !== hint.context || Number(hint.revision) <= current.version
        : snapshot.mode !== 'empty' && snapshot.mode !== 'loading')
    )
      return;
    // Conflict safety: do not clobber active in-flight optimistic intent in this tab.
    if (controller.hasPendingOptimistic()) {
      deferredRemoteRefresh = true;
      scheduleDeferredRemoteRefresh();
      return;
    }
    if (hintTimer) return;
    hintTimer = setTimeout(
      () => {
        hintTimer = undefined;
        lastHint = Date.now();
        if (document.visibilityState !== 'visible' || authHold || !authorityResolved) return;
        if (controller.hasPendingOptimistic()) {
          deferredRemoteRefresh = true;
          scheduleDeferredRemoteRefresh();
          return;
        }
        storefrontCrossTabSync.acknowledgeRevision('cart');
        void controller.refresh(true).catch(() => undefined);
      },
      Math.max(0, 500 - (Date.now() - lastHint)),
    );
  }
  let localAuthHold = false;
  let remoteHoldTimer: ReturnType<typeof setTimeout> | undefined;
  let lastSessionPhase: string | null = null;
  let resetHoldTimer: ReturnType<typeof setTimeout> | undefined;
  function identity(phase: 'begin' | 'settled', broadcast = false, signedOut = false) {
    // Repeated sibling hints must not extend the first reconciliation deadline.
    if (!broadcast && (localAuthHold || (authHold && phase === 'begin'))) return;
    if (broadcast) localAuthHold = phase === 'begin';
    clearTimeout(remoteHoldTimer);
    clearTimeout(resetHoldTimer);
    lastSessionPhase = null;
    authHold = phase === 'begin';
    if (phase === 'begin') allowGuest = false;
    else if (signedOut) allowGuest = true;
    if (authHold && !broadcast) {
      // A sibling may close before sending its completion hint. Resume by
      // verifying the actual session, without treating silence as sign-out.
      remoteHoldTimer = setTimeout(() => identity('settled'), 20_000);
    }
    authorityResolved = false;
    authorityAbort?.abort();
    invalidateShopperSessionCache();
    // Privacy & security hygiene: peer tabs immediately purge checkout delivery drafts on sign-out.
    if (signedOut) {
      clearAllCheckoutDeliveryDrafts();
    }
    controller.ownerTransition(true);
    if (!broadcast) {
      // Ensure same-tab QueryClient, accountReadCache, wishlist, and checkout all react
      // even when the peer signal arrived exclusively via BroadcastChannel.
      announceShopperTransition(phase, signedOut);
    }
    if (broadcast) {
      post({ kind: 'identity', phase, signedOut });
      storefrontCrossTabSync.recordLocalRevision('session');
      try {
        localStorage.setItem(
          SIGNAL,
          JSON.stringify({ phase, signedOut, nonce: crypto.randomUUID() }),
        );
      } catch {
        /* Broadcast/focus remain available. */
      }
    }
    if (!authHold && document.visibilityState === 'visible')
      void checkOwner(true).catch(() => undefined);
  }
  function sessionHint(phase: 'begin' | 'settled') {
    if (partition || !authorityResolved || lastSessionPhase === phase) return;
    lastSessionPhase = phase;
    clearTimeout(resetHoldTimer);
    controller.expectFreshSession();
    controller.ownerTransition();
    if (phase === 'settled') {
      // Tab A completed its session reset; clear the review fence in this peer tab
      // so a valid newly created bag is never rejected as OWNER_TRANSITION.
      controller.clearSessionReview();
      if (!authHold && document.visibilityState === 'visible')
        void checkOwner(true).catch(() => undefined);
      return;
    }
    // A sibling can close before reporting the reset result. Recheck who owns
    // this browser's bag and retain the explicit review fence for surviving cookies.
    resetHoldTimer = setTimeout(() => {
      lastSessionPhase = null;
      if (!authHold && document.visibilityState === 'visible')
        void checkOwner(true).catch(() => undefined);
    }, 20_000);
  }
  function stop() {
    clients--;
    if (clients === 0) {
      cleanup?.();
      cleanup = null;
      started = false;
      controller.ownerTransition(true);
    }
  }
  return {
    controller,
    identity,
    refresh: () => authorityCheck ?? (authorityResolved ? controller.refresh() : checkOwner()),
    reconcile: () =>
      authorityResolved &&
      controller.getSnapshot().owner === 'guest' &&
      controller.getSnapshot().issue?.code !== 'ACCOUNT_CART_NOT_READY'
        ? controller.reconcile()
        : checkOwner(true),
    accountPartition: () => (controller.getSnapshot().owner === 'account' ? partition : null),
    acquireActiveSurface() {
      activeSurfaces += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        activeSurfaces = Math.max(0, activeSurfaces - 1);
      };
    },
    start() {
      clients++;
      if (started) return stop;
      const events = new AbortController();
      const options = { signal: events.signal };
      started = true;
      try {
        channel = new BroadcastChannel(CHANNEL);
        channel.onmessage = ({ data }: { data: unknown }) => {
          if (!data || typeof data !== 'object') return;
          const hint = data as Record<string, unknown>;
          if (typeof hint.nonce !== 'string' || hint.nonce.length > 64 || seen.has(hint.nonce))
            return;
          seen.add(hint.nonce);
          if (seen.size > 128) seen.delete(seen.values().next().value!);
          if (hint.kind === 'session' && (hint.phase === 'begin' || hint.phase === 'settled')) {
            sessionHint(hint.phase);
            return;
          }
          if (hint.kind === 'identity' && (hint.phase === 'begin' || hint.phase === 'settled')) {
            identity(hint.phase, false, hint.signedOut === true);
            return;
          }
          if (hint.kind === 'cart') receiveCart(hint);
        };
      } catch {
        /* Storage/focus fallback has no credentials. */
      }
      addEventListener(
        'storage',
        (event) => {
          if (event.key === CART_SIGNAL && event.newValue) {
            try {
              const hint = JSON.parse(event.newValue);
              if (hint && typeof hint === 'object') receiveCart(hint);
            } catch {
              /* Untrusted hint. */
            }
          } else if (event.key === RESET_SIGNAL && event.newValue) {
            try {
              const hint = JSON.parse(event.newValue);
              if (hint.phase === 'begin' || hint.phase === 'settled') sessionHint(hint.phase);
            } catch {
              /* Untrusted hint. */
            }
          } else if (event.key === SIGNAL && event.newValue) {
            try {
              const hint = JSON.parse(event.newValue) as { phase?: unknown; signedOut?: unknown };
              if (hint.phase === 'begin' || hint.phase === 'settled')
                identity(hint.phase, false, hint.signedOut === true);
            } catch {
              /* Untrusted hint ignored. */
            }
          } else if (event.key === WISHLIST_AUTH_SIGNAL) identity('settled');
        },
        options,
      );
      subscribeReturnRevalidation({
        minIntervalMs: () =>
          storefrontCrossTabSync.hasRemoteRevision('cart') ||
          storefrontCrossTabSync.hasRemoteRevision('session')
            ? 0
            : isHighStakesSurface()
              ? 5_000
              : 20_000,
        signal: events.signal,
        onHidden: () => {
          // Cancel in-flight authority check when backgrounded, but preserve confirmed cart UI.
          authorityAbort?.abort();
          // Flush debounced quantity taps and deferred Undo deletes when leaving the tab.
          if (controller.hasPendingOptimistic()) {
            void controller.flushOptimistic().catch(() => undefined);
          }
        },
        onReturn: () => {
          if (authHold) return;
          const remoteCartChanged = storefrontCrossTabSync.hasRemoteRevision('cart');
          const remoteSessionChanged = storefrontCrossTabSync.hasRemoteRevision('session');
          if (remoteCartChanged) storefrontCrossTabSync.acknowledgeRevision('cart');
          if (remoteSessionChanged) storefrontCrossTabSync.acknowledgeRevision('session');
          const snapshot = controller.getSnapshot();
          if (remoteCartChanged && !remoteSessionChanged && authorityResolved) {
            if (controller.hasPendingOptimistic()) {
              deferredRemoteRefresh = true;
              scheduleDeferredRemoteRefresh();
            } else {
              void controller.refresh(true).catch(() => undefined);
            }
            return;
          }
          // On active Cart/Drawer/Checkout screens, keep confirmed prices and stock fresh
          // silently every 5s on return without repeating session checks when already settled.
          if (
            !remoteSessionChanged &&
            isHighStakesSurface() &&
            authorityResolved &&
            (partition !== null || snapshot.confirmed)
          ) {
            void controller.refresh().catch(() => undefined);
            return;
          }
          void checkOwner(false, true).catch(() => undefined);
        },
        onOnline: () => {
          if (!authHold) {
            storefrontCrossTabSync.acknowledgeRevision('cart');
            void checkOwner(false, true).catch(() => undefined);
          }
        },
      });
      addEventListener(
        'pagehide',
        () => {
          if (controller.hasPendingOptimistic()) {
            void controller.flushOptimistic().catch(() => undefined);
          }
        },
        options,
      );
      const timer = setInterval(() => {
        const current = controller.getSnapshot();
        if (
          !partition &&
          document.visibilityState === 'visible' &&
          (current.confirmed || current.mode !== 'empty')
        )
          refresh();
      }, 30_000);
      cleanup = () => {
        clearTimeout(remoteHoldTimer);
        clearTimeout(resetHoldTimer);
        clearTimeout(deferredCheckTimer);
        deferredCheckTimer = undefined;
        deferredRemoteRefresh = false;
        if (!localAuthHold) authHold = false;
        authorityAbort?.abort();
        authorityCheck = null;
        authorityResolved = false;
        events.abort();
        clearInterval(timer);
        if (hintTimer) clearTimeout(hintTimer);
        hintTimer = undefined;
        channel?.close();
        channel = null;
      };
      refresh();
      return stop;
    },
  };
}
function instance() {
  if (!runtime) runtime = createRuntime();
  return runtime;
}
function invoke<T>(action: (controller: CartController) => T): T {
  return action(instance().controller);
}
/** No browser instance/private state is created by server rendering. */
export const cartStore = {
  getSnapshot: () =>
    typeof window === 'undefined' ? EMPTY_CART_SNAPSHOT : instance().controller.getSnapshot(),
  getServerSnapshot: () => EMPTY_CART_SNAPSHOT,
  subscribe(listener: () => void) {
    const active = instance();
    const unsubscribe = active.controller.subscribe(listener);
    const stop = active.start();
    return () => {
      unsubscribe();
      stop();
    };
  },
  initialize: () => invoke((c) => c.initialize()),
  refresh: () => instance().refresh(),
  acquireActiveSurface: () => instance().acquireActiveSurface(),
  reconcile: () => instance().reconcile(),
  addItem: (id: string, quantity: number) => invoke((c) => c.addItem(id, quantity)),
  addItemOptimistic: (id: string, quantity: number) =>
    invoke((c) => c.addItemOptimistic(id, quantity)),
  queueQuantity: (lineId: string, quantity: number) =>
    invoke((c) => c.queueQuantity(lineId, quantity)),
  removeItemOptimistic: (...args: Parameters<CartController['removeItemOptimistic']>) =>
    invoke((c) => c.removeItemOptimistic(...args)),
  undoRemoveOptimistic: (lineId: string) => invoke((c) => c.undoRemoveOptimistic(lineId)),
  flushOptimistic: () => invoke((c) => c.flushOptimistic()),
  hasPendingOptimistic: () =>
    typeof window === 'undefined' ? false : invoke((c) => c.hasPendingOptimistic()),
  resetOptimistic: () =>
    typeof window === 'undefined' ? undefined : invoke((c) => c.resetOptimistic()),
  addGuestSavedItem: (...args: Parameters<CartController['addGuestSavedItem']>) =>
    invoke((c) => c.addGuestSavedItem(...args)),
  transferWishlistItem: (...args: Parameters<CartController['transferWishlistItem']>) =>
    invoke((c) => c.transferWishlistItem(...args)),
  setQuantity: (id: string, quantity: string) => invoke((c) => c.setQuantity(id, quantity)),
  replaceVariant: (
    ...args: Parameters<ReturnType<typeof createCartController>['replaceVariant']>
  ) => invoke((c) => c.replaceVariant(...args)),
  removeItem: (...args: Parameters<CartController['removeItem']>) =>
    invoke((c) => c.removeItem(...args)),
  applyCoupon: (code: string) => invoke((c) => c.applyCoupon(code)),
  removeCoupon: (code: string) => invoke((c) => c.removeCoupon(code)),
  getCartCount: () => invoke((c) => c.getCartCount()),
  getCartSummary: () => invoke((c) => c.getCartSummary()),
  forgetConvertedGuestCart: (cartId: string) =>
    typeof window === 'undefined' ? undefined : instance().controller.forgetConvertedGuestCart(cartId),
  forgetSession: () => invoke((c) => c.forgetSession()),
  clearCart: (...args: Parameters<CartController['clearCart']>) =>
    invoke((c) => c.clearCart(...args)),
  selectContext: (context: string) => invoke((c) => c.selectContext(context)),
  reviewContexts: () => invoke((c) => c.reviewContexts()),
  retryPending: () => invoke((c) => c.retryPending()),
  stopRetrying: () => invoke((c) => c.stopRetrying()),
  mergeGuest: (...args: Parameters<CartController['mergeGuest']>) =>
    invoke((c) => c.mergeGuest(...args)),
  guestRecoveryPending: () => invoke((c) => c.guestRecoveryPending()),
  accountPartition: () => (typeof window === 'undefined' ? null : instance().accountPartition()),
  async signOutShopper(): Promise<void> {
    cartStore.ownerTransition('begin');
    let signedOut = false;
    try {
      // A response may be lost after the browser has already removed the cookie.
      await shopperAuthRequest('sign-out', {}).catch(() => undefined);
      signedOut = (await resolveCartShopper(AbortSignal.timeout(5000))) === null;
      if (!signedOut) throw new Error('Sign-out could not be confirmed. Try again.');
      clearAllCheckoutDeliveryDrafts();
    } finally {
      cartStore.ownerTransition('settled', signedOut);
    }
  },
  ownerTransition: (phase: 'begin' | 'settled', signedOut = false) => {
    announceShopperTransition(phase, signedOut);
    instance().identity(phase, true, signedOut);
  },
};
