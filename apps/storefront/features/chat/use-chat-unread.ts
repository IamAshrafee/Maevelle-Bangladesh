'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { subscribeShopperTransitions } from '@/lib/auth/shopper-transitions';
import { chatApi } from './api';

export function useChatUnread() {
  const [unread, setUnread] = useState<number | null>(null);
  const request = useRef<AbortController | null>(null);
  const queued = useRef(false);
  const paused = useRef(false);
  const invalidate = useCallback(function invalidateUnread() {
    if (paused.current) return;
    if (request.current) {
      queued.current = true;
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    void chatApi
      .unread(controller.signal)
      .then(({ unreadCount }) => {
        if (!controller.signal.aborted) setUnread(unreadCount);
      })
      .catch(() => {
        /* Keep the last authoritative count on transient failure. */
      })
      .finally(() => {
        if (request.current !== controller) return;
        request.current = null;
        if (queued.current) {
          queued.current = false;
          invalidateUnread();
        }
      });
  }, []);

  useEffect(() => {
    const cancel = () => {
      request.current?.abort();
      request.current = null;
      queued.current = false;
    };
    const unsubscribe = subscribeShopperTransitions((phase) => {
      cancel();
      setUnread(null);
      paused.current = phase !== 'settled';
      if (!paused.current) invalidate();
    });
    invalidate();
    const timer = setInterval(invalidate, 30_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') invalidate();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', invalidate);
    return () => {
      unsubscribe();
      cancel();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', invalidate);
    };
  }, [invalidate]);

  return { unread, invalidate };
}
