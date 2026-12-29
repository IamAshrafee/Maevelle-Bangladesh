'use client';

import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import { subscribeReturnRevalidation } from '@/lib/browser/return-revalidation';
import { resolveShopperPartition } from './shopper-session';
import { subscribeShopperTransitions } from './shopper-transitions';
import { accountReadCache } from '@/features/account/account-read-cache';

export type ShopperAuthority =
  | { readonly status: 'checking' | 'guest' | 'expired' | 'unavailable' }
  | { readonly status: 'account'; readonly partition: string };

export type ShopperAuthorityValue = {
  readonly scope: ShopperAuthority;
  readonly check: (options?: { silent?: boolean; force?: boolean }) => Promise<ShopperAuthority>;
  readonly revalidating: boolean;
  readonly accountLayoutKnown: boolean;
};

const checking: ShopperAuthority = { status: 'checking' };

const ShopperAuthorityContext = createContext<ShopperAuthorityValue | null>(null);

function useShopperAuthorityState(enabled: boolean): ShopperAuthorityValue {
  const [scope, setScope] = useState<ShopperAuthority>(checking);
  const [revalidating, setRevalidating] = useState(false);
  const [accountLayoutKnown, setAccountLayoutKnown] = useState(false);
  const pending = useRef<{ controller: AbortController; result: Promise<ShopperAuthority> } | null>(
    null,
  );
  const scopeRef = useRef<ShopperAuthority>(checking);

  const commitScope = useCallback((next: ShopperAuthority) => {
    scopeRef.current = next;
    setScope(next);
  }, []);

  const suspend = useCallback(() => {
    accountReadCache().clear();
    pending.current?.controller.abort();
    pending.current = null;
    setRevalidating(false);
    commitScope(checking);
  }, [commitScope]);

  const check = useCallback(
    (options?: { silent?: boolean; force?: boolean }) => {
      if (pending.current) return pending.current.result;
      const silent = options?.silent === true && scopeRef.current.status === 'account';
      if (silent) setRevalidating(true);
      else commitScope(checking);
      const controller = new AbortController();
      const result = resolveShopperPartition(controller.signal, { force: options?.force })
        .then((partition): ShopperAuthority =>
          partition ? { status: 'account', partition } : { status: 'guest' },
        )
        .catch((error: unknown): ShopperAuthority | null => {
          // A shared lookup aborted by an auth transition must never surface as a network error.
          if (
            controller.signal.aborted ||
            (error instanceof Error && error.name === 'AbortError')
          ) {
            return null;
          }
          return {
            status:
              error instanceof StorefrontClientApiError && error.code === 'SESSION_EXPIRED'
                ? 'expired'
                : 'unavailable',
          };
        })
        .then((next) => {
          if (controller.signal.aborted || next === null) {
            if (pending.current?.controller === controller) pending.current = null;
            return scopeRef.current;
          }
          pending.current = null;
          setRevalidating(false);
          accountReadCache().authorize(next.status === 'account' ? next.partition : null);
          setAccountLayoutKnown(next.status === 'account');
          const previous = scopeRef.current;
          // Preserve object identity when confirmed authority did not change.
          if (
            previous.status === next.status &&
            (previous.status !== 'account' ||
              (next.status === 'account' && previous.partition === next.partition))
          ) {
            return previous;
          }
          commitScope(next);
          return next;
        });
      pending.current = { controller, result };
      return result;
    },
    [commitScope],
  );

  useEffect(() => {
    if (!enabled) return;
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    let transitioning = false;
    const unsubscribe = subscribeShopperTransitions((phase) => {
      transitioning = phase === 'begin';
      if (transitioning) suspend();
      else void check({ force: true });
    });
    subscribeReturnRevalidation({
      minIntervalMs: 45_000,
      signal: listeners.signal,
      onReturn: () => {
        if (!transitioning) void check({ silent: true });
      },
    });
    window.addEventListener(
      'pagehide',
      (event) => {
        if (event.persisted) flushSync(suspend);
      },
      options,
    );
    void check();
    return () => {
      unsubscribe();
      listeners.abort();
      pending.current?.controller.abort();
      pending.current = null;
    };
  }, [check, enabled, suspend]);

  return useMemo(
    () => ({ scope, check, revalidating, accountLayoutKnown }),
    [scope, check, revalidating, accountLayoutKnown],
  );
}

/**
 * Shared authority provider mounted once in the Account route layout so
 * switching between portal tabs never resets `scope` to `checking`, flashes
 * the sign-in card, or triggers sequential `/shopper/session` waterfalls.
 */
export function ShopperAuthorityProvider({ children }: { readonly children: ReactNode }) {
  const value = useShopperAuthorityState(true);
  return createElement(ShopperAuthorityContext.Provider, { value }, children);
}

export function useShopperAuthority(): ShopperAuthorityValue {
  const shared = useContext(ShopperAuthorityContext);
  const local = useShopperAuthorityState(shared === null);
  return shared ?? local;
}
