'use client';
import { useSyncExternalStore } from 'react';
import type { CheckoutSourceDto } from '@maevelle/contracts';
import { measureCheckoutInitiation } from '@/lib/analytics/confirmed-commerce';
import { resolveShopperPartition } from '@/lib/auth/shopper-session';
import { subscribeReturnRevalidation } from '@/lib/browser/return-revalidation';
import { storefrontCrossTabSync } from '@/lib/browser/cross-tab-sync';
import { clearAllCheckoutDeliveryDrafts } from './delivery-draft';
import {
  SHOPPER_TRANSITION_EVENT,
  SHOPPER_TRANSITION_STORAGE,
  SHOPPER_AUTH_STORAGE,
} from '@/lib/auth/shopper-transitions';
import { cartStore } from '@/features/cart/browser-runtime';
import { isTransientCartIssue } from '@/features/cart/errors';
import { cartIsBusy } from '@/features/cart/types';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import { reviewApi } from './foundation-api';
import { createReviewController } from './foundation-controller';
import { createReviewJournal } from './foundation-journal';
import { EMPTY_REVIEW, type CatalogReferences } from './foundation-types';
import { createInitiationGate } from './initiation-gate';

let runtime: ReturnType<typeof createRuntime> | undefined;
const initiateOnce =
  createInitiationGate<
    Awaited<ReturnType<ReturnType<typeof createReviewController>['initiate']>>
  >();
function createRuntime() {
  const journal = createReviewJournal({
    getItem: (key) => {
      try {
        return sessionStorage.getItem(key);
      } catch {
        return null;
      }
    },
    setItem: (key, value) => {
      // Do NOT swallow write errors here; journal.persist() needs to catch them
      // so state.persisted accurately warns shoppers in restricted WebViews.
      sessionStorage.setItem(key, value);
    },
  });
  const controller = createReviewController({
    api: reviewApi,
    journal,
    resolveOwner: resolveShopperPartition,
    observeInitiated: measureCheckoutInitiation,
  });
  let clients = 0,
    activities = 0,
    cleanup: (() => void) | undefined,
    authHold = false,
    localHold = false;
  let remoteTimer: ReturnType<typeof setTimeout> | undefined;
  function listen() {
    if (cleanup) return;
    const events = new AbortController(),
      options = { signal: events.signal };
    const refresh = () => {
      if (authHold) return;
      if (controller.getSnapshot().suspended) {
        if (clients) void controller.resume().catch(() => undefined);
      } else if (controller.getSnapshot().draft) {
        if (clients) void controller.checkOwner().catch(() => undefined);
      } else {
        controller.invalidate();
        if (clients) void controller.refresh().catch(() => undefined);
      }
    };
    const transition = (phase: string, local = false, signedOut = false) => {
      if (!local && (localHold || (authHold && phase === 'begin'))) return;
      if (local) localHold = phase === 'begin';
      clearTimeout(remoteTimer);
      authHold = phase === 'begin';
      if (signedOut) {
        clearAllCheckoutDeliveryDrafts();
        journal.forgetAccount();
      }
      controller.invalidate(authHold);
      // A closed sibling cannot leave this tab permanently waiting. Verify live authority.
      if (authHold && !local) remoteTimer = setTimeout(() => transition('settled'), 20_000);
      if (!authHold && clients) void controller.refresh().catch(() => undefined);
    };
    addEventListener(
      SHOPPER_TRANSITION_EVENT,
      (event) => {
        const detail = (event as CustomEvent<{ phase: string; signedOut?: boolean }>).detail;
        transition(detail.phase, true, detail.signedOut === true);
      },
      options,
    );
    addEventListener(
      'storage',
      (event) => {
        if (![SHOPPER_TRANSITION_STORAGE, SHOPPER_AUTH_STORAGE].includes(event.key ?? '')) return;
        if (event.key === SHOPPER_TRANSITION_STORAGE && event.newValue) {
          try {
            const value = JSON.parse(event.newValue) as { phase?: unknown; signedOut?: unknown };
            if (value.phase === 'begin' || value.phase === 'settled')
              transition(value.phase, false, value.signedOut === true);
            else refresh();
          } catch {
            refresh();
          }
        } else refresh();
      },
      options,
    );
    const unsubscribeCrossTab = storefrontCrossTabSync.subscribe((payload) => {
      if (payload.type === 'SESSION_SIGNED_OUT') {
        transition('settled', false, true);
        return;
      }
      if (payload.type === 'SESSION_SIGNED_IN') {
        transition('settled', false, false);
        return;
      }
      if (payload.type === 'SESSION_TRANSITION') {
        transition(payload.phase, false, payload.signedOut === true);
      }
    });
    subscribeReturnRevalidation({
      minIntervalMs: 5_000,
      signal: events.signal,
      onHidden: () => controller.suspend(),
      onReturn: refresh,
      onOnline: refresh,
    });
    // Existing Cart channel is an identity hint fallback when storage is blocked.
    let channel: BroadcastChannel | undefined;
    try {
      channel = new BroadcastChannel('maevelle:cart-coordination:v1');
      channel.onmessage = ({ data }) => {
        if (data?.kind === 'identity' && (data.phase === 'begin' || data.phase === 'settled'))
          transition(data.phase, false, data.signedOut === true);
      };
    } catch {
      /* Focus and same-tab events still invalidate. */
    }
    cleanup = () => {
      const snapshot = controller.getSnapshot();
      const keepAlive = Boolean(snapshot.placement.pending || snapshot.orderPayment.pendingClaim);
      unsubscribeCrossTab();
      clearTimeout(remoteTimer);
      localHold = false;
      authHold = false;
      events.abort();
      channel?.close();
      // Never abort an in-flight order placement or payment claim on SPA unmount.
      if (!keepAlive) controller.invalidate();
      cleanup = undefined;
    };
  }
  function release() {
    if (!clients && !activities) cleanup?.();
  }
  return {
    controller,
    journal,
    subscribe(fn: () => void) {
      clients++;
      listen();
      const unsubscribe = controller.subscribe(fn);
      return () => {
        unsubscribe();
        clients--;
        release();
      };
    },
    async action<T>(run: () => Promise<T>) {
      activities++;
      listen();
      try {
        return await run();
      } finally {
        activities--;
        release();
      }
    },
  };
}
function instance() {
  return (runtime ??= createRuntime());
}
const subscribeReview = (fn: () => void) => instance().subscribe(fn);
const reviewSnapshot = () => instance().controller.getSnapshot();
const serverReviewSnapshot = () => EMPTY_REVIEW;
export function useReviewSnapshot() {
  return useSyncExternalStore(subscribeReview, reviewSnapshot, serverReviewSnapshot);
}
function currentCart(expected?: Extract<CheckoutSourceDto, { kind: 'CART' }>) {
  const snapshot = cartStore.getSnapshot(),
    cart = snapshot.confirmed;
  if (expected && (cart?.id !== expected.cartId || cart.intentRevision !== expected.cartRevision))
    throw new StorefrontClientApiError(409, 'SOURCE_CHANGED', 'Review your current bag.');
  if (
    !cart ||
    cartIsBusy(snapshot) ||
    (snapshot.issue && !isTransientCartIssue(snapshot.issue)) ||
    !cart.lines.length ||
    !cart.commerceReview?.merchandiseReady
  )
    throw new StorefrontClientApiError(422, 'SOURCE_INELIGIBLE', 'Review your current bag.');
  return {
    source: { kind: 'CART' as const, cartId: cart.id, cartRevision: cart.intentRevision },
    handles: Object.fromEntries(
      cart.lines
        .filter((line) => line.productHandle)
        .map((line) => [line.variantId, line.productHandle]),
    ),
  };
}
export async function startReview(source: CheckoutSourceDto, handles: CatalogReferences) {
  if (source.kind === 'CART') currentCart(source);
  return initiateOnce(source, () => {
    const intended = source.kind === 'CART' ? currentCart(source) : { source, handles };
    const active = instance();
    return active.action(() => active.controller.initiate(source, intended.handles));
  });
}
export const reviewActions = {
  delivery: () => instance().controller.delivery,
  quote: () => instance().controller.quote,
  placement: () => instance().controller.placement,
  orderPayment: () => instance().controller.orderPayment,
  deliveryEditing: (value: boolean) => instance().controller.deliveryEditing(value),
  resume: () => instance().controller.resume(),
  refresh: (id?: string) => instance().controller.refresh(id),
  retry: () => instance().controller.retry(),
  abandon: () => {
    const c = instance().controller,
      draft = c.getSnapshot().draft;
    if (!draft) return Promise.resolve();
    return c.update({ revision: draft.revision, action: 'ABANDON' });
  },
  adopt: () => instance().controller.adopt(),
  dismissGuestCandidate: () => instance().controller.dismissGuestCandidate(),
  revokeAllGuestSessions: () => instance().controller.revokeAllGuestSessions(),
  async refreshCart() {
    await cartStore.refresh();
    const c = instance().controller,
      state = c.getSnapshot(),
      intended = currentCart();
    if (state.partition !== (cartStore.accountPartition() ?? 'guest'))
      throw new StorefrontClientApiError(409, 'OWNER_CHANGED', 'Check your current bag.');
    if (!state.draft) return;
    return c.update({ revision: state.draft.revision, source: intended.source }, intended.handles);
  },
  stopRecovering: (options?: { clearPrivatePending?: boolean }) =>
    instance().controller.stopRecovering(options),
  freshGuest: () => instance().controller.startNewGuest(),
  revoke: () => instance().controller.revoke(),
  references: () => {
    const active = instance(),
      part = active.controller.getSnapshot().partition;
    return part ? active.journal.references(part) : [];
  },
};
