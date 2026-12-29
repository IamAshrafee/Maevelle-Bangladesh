import { StorefrontClientApiError } from '@/lib/api/client/http';
import { requestWithDeadline } from '@/lib/api/client/deadline';
import { subscribeShopperTransitions } from './shopper-transitions';

export const SHOPPER_SESSION_CACHE_TTL_MS = 20_000;

export type ResolveShopperPartitionOptions = {
  /** Bypass the short TTL cache and request fresh authority from the server. */
  readonly force?: boolean | undefined;
};

type CachedSession = {
  readonly value: string | null;
  readonly expiresAt: number;
};

let cached: CachedSession | null = null;
let inFlight: {
  readonly epoch: number;
  readonly controller: AbortController;
  readonly promise: Promise<string | null>;
} | null = null;
let epoch = 0;
let listening = false;
let unsubscribeTransitions: (() => void) | null = null;

function ensureTransitionListener() {
  if (listening || typeof window === 'undefined') return;
  if (typeof window.addEventListener !== 'function') return;
  listening = true;
  unsubscribeTransitions = subscribeShopperTransitions(() => {
    invalidateShopperSessionCache();
  });
}

function abortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('The operation was aborted.', 'AbortError');
  }
  const error = new Error('The operation was aborted.');
  error.name = 'AbortError';
  return error;
}

function raceWithCallerSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

/**
 * Clears cached shopper identity and aborts any pre-transition request so stale
 * responses cannot poison the next account's state.
 */
export function invalidateShopperSessionCache() {
  epoch += 1;
  cached = null;
  if (inFlight) {
    const active = inFlight;
    inFlight = null;
    active.controller.abort();
  }
}

/** Internal test helper to reset listeners and cache cleanly between cases. */
export function resetShopperSessionCoordinatorForTest() {
  invalidateShopperSessionCache();
  unsubscribeTransitions?.();
  unsubscribeTransitions = null;
  listening = false;
}

/**
 * Shared single-flight shopper realm lookup.
 * - Deduplicates concurrent callers onto one network request without letting one
 *   caller's abort cancel a sibling's lookup.
 * - Caches confirmed results (account partition or guest `null`) briefly so
 *   simultaneous mounts and rapid focus switches do not spam `/shopper/session`.
 * - Never caches errors or `SESSION_EXPIRED`; auth transitions invalidate immediately.
 */
export async function resolveShopperPartition(
  signal?: AbortSignal,
  options?: ResolveShopperPartitionOptions,
): Promise<string | null> {
  ensureTransitionListener();
  if (signal?.aborted) throw abortError();

  const force = options?.force === true;
  if (force) {
    invalidateShopperSessionCache();
  } else if (cached && Date.now() < cached.expiresAt) {
    return cached.value;
  } else if (inFlight) {
    return raceWithCallerSignal(inFlight.promise, signal);
  }

  const requestEpoch = epoch;
  const controller = new AbortController();
  const promise = (async (): Promise<string | null> => {
    try {
      const result = await requestWithDeadline<{ authenticated: true; partition: string }>(
        '/api/storefront/v1/shopper/session',
        { signal: controller.signal, cache: 'no-store' },
      );
      if (result?.authenticated !== true || !/^[A-Za-z0-9_-]{43}$/.test(result.partition)) {
        throw new Error('Your account could not be checked.');
      }
      if (requestEpoch === epoch) {
        cached = {
          value: result.partition,
          expiresAt: Date.now() + SHOPPER_SESSION_CACHE_TTL_MS,
        };
      }
      return result.partition;
    } catch (error) {
      if (requestEpoch !== epoch && controller.signal.aborted) {
        throw abortError();
      }
      if (
        error instanceof StorefrontClientApiError &&
        error.status === 401 &&
        error.code === 'UNAUTHENTICATED'
      ) {
        if (requestEpoch === epoch) {
          cached = {
            value: null,
            expiresAt: Date.now() + SHOPPER_SESSION_CACHE_TTL_MS,
          };
        }
        return null;
      }
      throw error;
    } finally {
      if (inFlight && inFlight.epoch === requestEpoch && inFlight.controller === controller) {
        inFlight = null;
      }
    }
  })();

  inFlight = { epoch: requestEpoch, controller, promise };
  return raceWithCallerSignal(promise, signal);
}
