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

let inFlightSummary: {
  readonly partition: string;
  readonly promise: Promise<ShopperAccountOverview | null>;
} | null = null;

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
    const ticket = accountReadCache().ticket();
    const request =
      inFlightSummary && inFlightSummary.partition === partition
        ? inFlightSummary.promise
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
              .catch(() => null)
              .finally(() => {
                if (inFlightSummary?.promise === promise) inFlightSummary = null;
              });
            inFlightSummary = { partition, promise };
            return promise;
          })();

    void request.then((overview) => {
      if (!active || !overview) return;
      const summary = projectSummary(overview);
      if (summary) setFetched({ partition, summary });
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
