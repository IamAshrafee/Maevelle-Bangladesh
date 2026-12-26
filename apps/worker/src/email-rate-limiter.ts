/**
 * Zero-dependency, deterministic pace limiter for outbound email provider calls.
 *
 * Uses a serialized FIFO reservation chain with a minimum inter-request spacing
 * (`1000 / maxPerSecond` ms) plus a shared `deferUntilRetryAfter` pause so
 * concurrent order/invitation bursts cannot collide on Resend's per-team rate limit.
 */

export interface EmailRateLimiterOptions {
  /** Maximum requests allowed per second. Clamped to `[1, 100]`. */
  readonly maxPerSecond: number;
  /** Injectable clock for deterministic tests. Defaults to `Date.now`. */
  readonly now?: () => number;
  /** Injectable sleep for deterministic tests. Defaults to cancellable `setTimeout`. */
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Optional abort signal so worker shutdown never hangs on pending limiter waits. */
  readonly signal?: AbortSignal;
}

export interface EmailRateLimiter {
  readonly maxPerSecond: number;
  readonly minIntervalMs: number;
  /** Waits until the next outbound request slot is available. */
  acquire(): Promise<void>;
  /** Pushes the next available slot forward after a provider 429 `Retry-After` response. */
  deferUntilRetryAfter(retryAfterSeconds: number): void;
  /** Cancels any pending sleeper waiters (e.g., on graceful worker shutdown). */
  dispose(): void;
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function createEmailRateLimiter(options: EmailRateLimiterOptions): EmailRateLimiter {
  const maxPerSecond = Math.max(1, Math.min(100, Math.floor(options.maxPerSecond || 2)));
  const minIntervalMs = Math.ceil(1000 / maxPerSecond);
  const now = options.now ?? Date.now;
  const sleepFn = options.sleep ?? defaultSleep;
  const controller = new AbortController();

  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  let nextAllowedAt = 0;
  let queue: Promise<void> = Promise.resolve();

  return {
    maxPerSecond,
    minIntervalMs,
    acquire(): Promise<void> {
      const task = queue.then(async () => {
        if (controller.signal.aborted) return;
        const current = now();
        const waitMs = Math.max(0, nextAllowedAt - current);
        if (waitMs > 0) {
          await sleepFn(waitMs, controller.signal);
        }
        nextAllowedAt = Math.max(nextAllowedAt, now()) + minIntervalMs;
      });
      queue = task.catch(() => {
        // Keep the FIFO chain healthy even if a caller's injected sleep throws.
      });
      return task;
    },
    deferUntilRetryAfter(retryAfterSeconds: number): void {
      if (!Number.isFinite(retryAfterSeconds) || retryAfterSeconds <= 0) return;
      const boundedMs = Math.min(3_600_000, Math.ceil(retryAfterSeconds * 1000));
      const target = now() + boundedMs;
      if (target > nextAllowedAt) nextAllowedAt = target;
    },
    dispose(): void {
      options.signal?.removeEventListener('abort', onExternalAbort);
      controller.abort();
    },
  };
}
