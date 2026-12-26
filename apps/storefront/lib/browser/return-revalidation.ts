export type ReturnRevalidationOptions = {
  /** Minimum gap between return-triggered checks for this consumer (or dynamic resolver). */
  readonly minIntervalMs?: number | (() => number);
  /** Coalesces rapid focus + visibilitychange bursts into a single check. */
  readonly coalesceMs?: number;
  /** Called once when the page becomes visible again after cooldown. */
  readonly onReturn: () => void;
  /** Optional hook when the document becomes hidden. */
  readonly onHidden?: () => void;
  /** Optional hook when the browser regains connectivity while visible. */
  readonly onOnline?: () => void;
  /** External AbortSignal for automatic cleanup. */
  readonly signal?: AbortSignal;
};

/**
 * Coordinates focus, visibilitychange, pageshow (bfcache only), and online events
 * into a single coalesced, cooldown-gated callback so returning to a tab never
 * causes duplicate API bursts.
 */
export function subscribeReturnRevalidation({
  minIntervalMs = 20_000,
  coalesceMs = 150,
  onReturn,
  onHidden,
  onOnline,
  signal,
}: ReturnRevalidationOptions): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => undefined;
  }
  if (signal?.aborted) {
    return () => undefined;
  }

  const internal = new AbortController();
  const listenerOptions = { signal: internal.signal };
  let lastRunAt = Date.now();
  let wasHidden = false;
  let hiddenAt = 0;
  let coalesceTimer: ReturnType<typeof setTimeout> | undefined;
  let onlineTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  const isVisible = () => document.visibilityState === 'visible';

  const clearTimer = () => {
    if (coalesceTimer !== undefined) {
      clearTimeout(coalesceTimer);
      coalesceTimer = undefined;
    }
    if (onlineTimer !== undefined) {
      clearTimeout(onlineTimer);
      onlineTimer = undefined;
    }
  };

  const runIfAllowed = (bypassCooldown = false) => {
    if (disposed || !isVisible()) return;
    const now = Date.now();
    const interval = typeof minIntervalMs === 'function' ? minIntervalMs() : minIntervalMs;
    if (!bypassCooldown && now - lastRunAt < interval) return;
    lastRunAt = now;
    onReturn();
  };

  const scheduleReturn = (bypassCooldown = false) => {
    if (disposed || !isVisible()) return;
    clearTimer();
    coalesceTimer = setTimeout(() => {
      coalesceTimer = undefined;
      runIfAllowed(bypassCooldown);
    }, coalesceMs);
  };

  const handleFocus = () => {
    const returnedFromHidden = wasHidden;
    wasHidden = false;
    scheduleReturn(returnedFromHidden);
  };

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      wasHidden = true;
      hiddenAt = Date.now();
      clearTimer();
      onHidden?.();
      return;
    }
    const returnedFromHidden = wasHidden;
    wasHidden = false;
    // Always invoke onReturn when returning from hidden (even <5s app switches
    // to bKash/Nagad/OTP SMS) so consumers never stay stranded in a suspended state.
    scheduleReturn(returnedFromHidden || Date.now() - hiddenAt > 0);
  };

  const handlePageShow = (event: PageTransitionEvent) => {
    // Only re-check on true back-forward cache restores, not ordinary navigations.
    if (event.persisted) scheduleReturn(true);
  };

  const handleOnline = () => {
    if (disposed || !isVisible()) return;
    // Debounce flaky mobile network flaps so repeated online events don't wipe active forms.
    if (onlineTimer !== undefined) clearTimeout(onlineTimer);
    onlineTimer = setTimeout(() => {
      onlineTimer = undefined;
      if (disposed || !isVisible()) return;
      lastRunAt = Date.now();
      if (onOnline) onOnline();
      else onReturn();
    }, Math.max(coalesceMs, 350));
  };

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    clearTimer();
    internal.abort();
  };

  if (signal) {
    signal.addEventListener('abort', cleanup, { once: true });
  }

  const eventTarget =
    typeof window.addEventListener === 'function'
      ? window
      : typeof globalThis.addEventListener === 'function'
        ? globalThis
        : null;
  if (!eventTarget) return () => undefined;

  eventTarget.addEventListener('focus', handleFocus, listenerOptions);
  document.addEventListener('visibilitychange', handleVisibilityChange, listenerOptions);
  eventTarget.addEventListener('pageshow', handlePageShow as EventListener, listenerOptions);
  eventTarget.addEventListener('online', handleOnline, listenerOptions);

  return cleanup;
}
