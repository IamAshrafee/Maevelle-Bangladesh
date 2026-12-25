import { storefrontCrossTabSync } from '@/lib/browser/cross-tab-sync';

/** Identity hints invalidate private views; only the server establishes the next owner. */
export const SHOPPER_TRANSITION_EVENT = 'maevelle:shopper-transition';
export const SHOPPER_TRANSITION_STORAGE = 'maevelle_cart_identity_v1';
export const SHOPPER_AUTH_STORAGE = 'maevelle_shopper_auth_signal';
export type ShopperTransitionDetail = {
  readonly phase: 'begin' | 'settled';
  readonly signedOut?: boolean | undefined;
};

export function announceShopperTransition(phase: 'begin' | 'settled', signedOut = false) {
  if (
    typeof window !== 'undefined' &&
    typeof window.dispatchEvent === 'function' &&
    typeof CustomEvent !== 'undefined'
  )
    window.dispatchEvent(
      new CustomEvent<ShopperTransitionDetail>(SHOPPER_TRANSITION_EVENT, {
        detail: { phase, ...(signedOut ? { signedOut: true } : {}) },
      }),
    );
}

export function subscribeShopperTransitions(
  onTransition: (phase: 'begin' | 'settled', meta?: { signedOut?: boolean }) => void,
) {
  const controller = new AbortController();
  const options = { signal: controller.signal };
  let fallback: ReturnType<typeof setTimeout> | undefined;
  let lastMeta: { signedOut?: boolean } | undefined;
  const settle = (meta?: { signedOut?: boolean }) => {
    clearTimeout(fallback);
    fallback = undefined;
    lastMeta = undefined;
    onTransition('settled', meta);
  };
  const receive = (phase: unknown, meta?: { signedOut?: boolean }) => {
    if (phase === 'settled') return settle(meta ?? lastMeta);
    if (phase !== 'begin' || fallback) return;
    lastMeta = meta;
    onTransition('begin', meta);
    // A remote tab may close before it signals completion.
    fallback = setTimeout(() => settle(), 20_000);
  };
  window.addEventListener(
    SHOPPER_TRANSITION_EVENT,
    (event) => {
      const detail = (event as CustomEvent<{ phase?: unknown; signedOut?: unknown }>).detail;
      receive(detail?.phase, detail?.signedOut === true ? { signedOut: true } : undefined);
    },
    options,
  );
  window.addEventListener(
    'storage',
    (event) => {
      if (event.key === SHOPPER_AUTH_STORAGE) return settle();
      if (event.key !== SHOPPER_TRANSITION_STORAGE || !event.newValue) return;
      try {
        const parsed = JSON.parse(event.newValue) as { phase?: unknown; signedOut?: unknown };
        receive(parsed.phase, parsed.signedOut === true ? { signedOut: true } : undefined);
      } catch {
        // Ignore malformed hints. Authority comes from the API.
      }
    },
    options,
  );
  const unsubscribeCrossTab = storefrontCrossTabSync.subscribe((payload) => {
    if (payload.type === 'SESSION_SIGNED_OUT') {
      settle({ signedOut: true });
      return;
    }
    if (payload.type === 'SESSION_SIGNED_IN') {
      settle();
      return;
    }
    if (payload.type === 'SESSION_TRANSITION') {
      receive(payload.phase, payload.signedOut === true ? { signedOut: true } : undefined);
    }
  });
  return () => {
    clearTimeout(fallback);
    controller.abort();
    unsubscribeCrossTab();
  };
}
