'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ShopperAccountOverview } from '@maevelle/contracts';
import { requestWithDeadline } from '@/lib/api/client/deadline';
import { accountReadCache } from './account-read-cache';

export type AccountShellSummary = {
  readonly shopper: {
    readonly displayName: string;
    readonly email: string;
  };
  readonly ordersCount: number;
  readonly activeOrdersCount: number;
  readonly addressesCount: number;
};

let inFlightOverview: {
  readonly partition: string;
  readonly ticket: number;
  readonly promise: Promise<ShopperAccountOverview>;
} | null = null;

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
 * Shared single-flight loader for `/api/storefront/v1/account/overview`.
 * Deduplicates simultaneous calls from `AccountLayout` and `AccountOverview` onto
 * a single network request without letting one caller's abort cancel the other.
 */
export function fetchAccountOverview(
  partition: string,
  signal?: AbortSignal,
): Promise<ShopperAccountOverview> {
  const ticket = accountReadCache().ticket();
  const shared =
    inFlightOverview &&
    inFlightOverview.partition === partition &&
    inFlightOverview.ticket === ticket
      ? inFlightOverview.promise
      : (() => {
          const promise = requestWithDeadline<ShopperAccountOverview>(
            '/api/storefront/v1/account/overview',
            {
              cache: 'no-store',
              headers: { 'x-shopper-partition': partition },
            },
          )
            .then((overview) => {
              accountReadCache().write(partition, 'overview', overview, ticket);
              return overview;
            })
            .finally(() => {
              if (inFlightOverview?.promise === promise) inFlightOverview = null;
            });
          inFlightOverview = { partition, ticket, promise };
          return promise;
        })();

  return raceWithCallerSignal(shared, signal);
}

function projectSummary(
  overview: ShopperAccountOverview | undefined,
): AccountShellSummary | undefined {
  if (!overview) return undefined;
  return {
    shopper: overview.shopper,
    ordersCount: overview.ordersCount,
    activeOrdersCount: overview.activeOrdersCount,
    addressesCount: overview.addressesCount,
  };
}

/**
 * Shared single-flight overview reader for the persistent desktop concierge rail.
 * - Subscribes to `accountReadCache()` so address/order mutations refresh counts seamlessly.
 * - Deduplicates concurrent mounts across Account pages and never leaks across partitions.
 */
export function useAccountShellSummary(partition?: string): AccountShellSummary | undefined {
  const cacheVersion = useSyncExternalStore(
    (onChange) => accountReadCache().subscribe(onChange),
    () => accountReadCache().getVersion(),
    () => 0,
  );
  const cached = partition
    ? accountReadCache().read<ShopperAccountOverview>(partition, 'overview')
    : undefined;
  const [fetched, setFetched] = useState<{
    partition: string;
    summary: AccountShellSummary;
  } | null>(null);

  useEffect(() => {
    if (!partition || cached) return;
    let active = true;

    void fetchAccountOverview(partition)
      .then((overview) => {
        if (!active) return;
        const summary = projectSummary(overview);
        if (summary) setFetched({ partition, summary });
      })
      .catch(() => {
        // Overview screen surfaces network/session errors directly; keep rail quiet.
      });

    return () => {
      active = false;
    };
  }, [partition, cached, cacheVersion]);

  if (!partition) return undefined;
  if (cached) return projectSummary(cached);
  if (fetched?.partition === partition) return fetched.summary;
  return undefined;
}

export function shopperMonogram(displayName?: string | null): string | null {
  if (!displayName) return null;
  const parts = displayName
    .trim()
    .split(/\s+/u)
    .filter(Boolean);
  if (!parts.length) return null;
  const first = parts[0]![0] ?? '';
  const second = parts.length > 1 ? (parts[parts.length - 1]![0] ?? '') : '';
  const initials = (first + second).toUpperCase();
  return initials || null;
}
