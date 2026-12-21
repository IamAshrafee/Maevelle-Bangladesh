'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import { resolveShopperPartition } from './shopper-session';
import { subscribeShopperTransitions } from './shopper-transitions';
import { accountReadCache } from '@/features/account/account-read-cache';

type ShopperAuthority =
  | { readonly status: 'checking' | 'guest' | 'expired' | 'unavailable' }
  | { readonly status: 'account'; readonly partition: string };

const checking: ShopperAuthority = { status: 'checking' };

export function useShopperAuthority() {
  const [scope, setScope] = useState<ShopperAuthority>(checking);
  const [accountLayoutKnown, setAccountLayoutKnown] = useState(false);
  const pending = useRef<{ controller: AbortController; result: Promise<ShopperAuthority> } | null>(
    null,
  );

  const suspend = useCallback(() => {
    accountReadCache().clear();
    pending.current?.controller.abort();
    pending.current = null;
    setScope(checking);
  }, []);

  const check = useCallback(() => {
    if (pending.current) return pending.current.result;
    setScope(checking);
    const controller = new AbortController();
    const result = resolveShopperPartition(controller.signal)
      .then((partition): ShopperAuthority =>
        partition ? { status: 'account', partition } : { status: 'guest' },
      )
      .catch((error: unknown): ShopperAuthority => ({
        status:
          error instanceof StorefrontClientApiError && error.code === 'SESSION_EXPIRED'
            ? 'expired'
            : 'unavailable',
      }))
      .then((next) => {
        if (controller.signal.aborted) return checking;
        pending.current = null;
        accountReadCache().authorize(next.status === 'account' ? next.partition : null);
        setAccountLayoutKnown(next.status === 'account');
        setScope(next);
        return next;
      });
    pending.current = { controller, result };
    return result;
  }, []);

  useEffect(() => {
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    let transitioning = false;
    const unsubscribe = subscribeShopperTransitions((phase) => {
      transitioning = phase === 'begin';
      if (transitioning) suspend();
      else void check();
    });
    window.addEventListener(
      'focus',
      () => {
        if (!transitioning) void check();
      },
      options,
    );
    window.addEventListener(
      'pagehide',
      (event) => {
        if (event.persisted) flushSync(suspend);
      },
      options,
    );
    window.addEventListener(
      'pageshow',
      (event) => {
        if (event.persisted && !transitioning) void check();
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
  }, [check, suspend]);

  return { scope, check, accountLayoutKnown };
}
