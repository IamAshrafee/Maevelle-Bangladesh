'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import type { OrderWorkspaceDto } from '@maevelle/contracts';

import { ApiRequestError, fetchApiData } from '@/lib/api';

export interface OrderWorkspaceState {
  readonly order: OrderWorkspaceDto | null;
  readonly isInitialLoading: boolean;
  readonly isRefreshing: boolean;
  readonly error: string | null;
  readonly isStaleConflict: boolean;
  readonly refresh: () => Promise<void>;
  readonly markStaleConflict: () => void;
  readonly clearStaleConflict: () => void;
}

/**
 * Zero-flicker loader for the Order Workspace.
 * Initial load renders skeleton; subsequent refreshes keep rendered data visible in place
 * with a restrained `isRefreshing` indicator and AbortController cancellation.
 */
export function useOrderWorkspace(orderId: string): OrderWorkspaceState {
  const [order, setOrder] = useState<OrderWorkspaceDto | null>(null);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isStaleConflict, setIsStaleConflict] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const loadedOnceRef = useRef(false);

  const load = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    if (loadedOnceRef.current) {
      setIsRefreshing(true);
    } else {
      setIsInitialLoading(true);
    }

    try {
      const data = await fetchApiData<OrderWorkspaceDto>(
        `/admin/orders/${encodeURIComponent(orderId)}/workspace`,
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      loadedOnceRef.current = true;
      setOrder(data);
      setError(null);
      setIsStaleConflict(false);
    } catch (caught) {
      if (controller.signal.aborted) return;
      if (caught instanceof ApiRequestError && caught.code === 'STALE_VERSION') {
        setIsStaleConflict(true);
      }
      if (!loadedOnceRef.current) {
        setError(caught instanceof Error ? caught.message : 'Order could not be loaded.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsInitialLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [orderId]);

  useEffect(() => {
    loadedOnceRef.current = false;
    setOrder(null);
    setError(null);
    setIsStaleConflict(false);
    void load();
    return () => {
      abortRef.current?.abort();
    };
  }, [load]);

  return {
    order,
    isInitialLoading,
    isRefreshing,
    error,
    isStaleConflict,
    refresh: load,
    markStaleConflict: useCallback(() => setIsStaleConflict(true), []),
    clearStaleConflict: useCallback(() => setIsStaleConflict(false), []),
  };
}
