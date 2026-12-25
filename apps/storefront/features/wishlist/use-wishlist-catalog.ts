'use client';

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { requestWithDeadline } from '@/lib/api/client/deadline';
import type { WishlistCatalogProduct } from './components/wishlist-view-model';

const batchSize = 100;

async function readCards(ids: readonly string[], signal: AbortSignal) {
  const items: WishlistCatalogProduct[] = [];
  let offset = 0;
  async function worker() {
    while (offset < ids.length && !signal.aborted) {
      const productIds = ids.slice(offset, offset + batchSize);
      offset += batchSize;
      const batch = await requestWithDeadline<WishlistCatalogProduct[]>(
        '/api/storefront/v1/wishlist/products',
        {
          method: 'POST',
          credentials: 'omit',
          signal,
          cache: 'no-store',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ productIds }),
        },
      );
      items.push(...batch);
    }
  }
  await Promise.all(Array.from({ length: Math.min(2, Math.ceil(ids.length / batchSize)) }, worker));
  return items;
}

export function useWishlistCatalog(productIds: readonly string[], ownerGeneration: number) {
  const ids = [...new Set(productIds)].sort();
  const query = useQuery({
    queryKey: ['storefront', 'public', 'wishlist-cards', ownerGeneration, ids],
    enabled: ids.length > 0,
    queryFn: ({ signal }) => readCards(ids, signal),
    staleTime: 30_000,
    gcTime: 10 * 60_000,
    refetchOnReconnect: false,
  });
  const catalog = useMemo(
    () => new Map(query.data?.map((product) => [product.id, product])),
    [query.data],
  );

  return {
    catalog,
    loadingCatalog: ids.length > 0 && query.isPending && query.fetchStatus !== 'paused',
    loadError: query.isError || query.fetchStatus === 'paused',
    retryCatalog: () => {
      if (ids.length && !query.isFetching) void query.refetch();
    },
  };
}
