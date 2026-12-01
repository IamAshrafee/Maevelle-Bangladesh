/** Identity hints invalidate private views; only the server establishes the next owner. */
export const SHOPPER_TRANSITION_EVENT = 'maevelle:shopper-transition';
export const SHOPPER_TRANSITION_STORAGE = 'maevelle_cart_identity_v1';
export const SHOPPER_AUTH_STORAGE = 'maevelle_shopper_auth_signal';
export function announceShopperTransition(phase: 'begin' | 'settled') {
  if (
    typeof window !== 'undefined' &&
    typeof window.dispatchEvent === 'function' &&
    typeof CustomEvent !== 'undefined'
  )
    window.dispatchEvent(new CustomEvent(SHOPPER_TRANSITION_EVENT, { detail: { phase } }));
}

export function subscribeShopperTransitions(onTransition: (phase: 'begin' | 'settled') => void) {
  const controller = new AbortController();
  const options = { signal: controller.signal };
  let fallback: ReturnType<typeof setTimeout> | undefined;
  const settle = () => {
    clearTimeout(fallback);
    fallback = undefined;
    onTransition('settled');
  };
  const receive = (phase: unknown) => {
    if (phase === 'settled') settle();
    if (phase !== 'begin' || fallback) return;
    onTransition('begin');
    // A remote tab may close before it signals completion.
    fallback = setTimeout(settle, 20_000);
  };
  window.addEventListener(
    SHOPPER_TRANSITION_EVENT,
    (event) => receive((event as CustomEvent<{ phase?: unknown }>).detail?.phase),
    options,
  );
  window.addEventListener(
    'storage',
    (event) => {
      if (event.key === SHOPPER_AUTH_STORAGE) return settle();
      if (event.key !== SHOPPER_TRANSITION_STORAGE || !event.newValue) return;
      try {
        receive((JSON.parse(event.newValue) as { phase?: unknown }).phase);
      } catch {
        // Ignore malformed hints. Authority comes from the API.
      }
    },
    options,
  );
  return () => {
    clearTimeout(fallback);
    controller.abort();
  };
}
