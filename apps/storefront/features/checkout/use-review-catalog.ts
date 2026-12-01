'use client';

import { useQuery } from '@tanstack/react-query';
import type { StorefrontContextDto, StorefrontProductDto } from '@maevelle/contracts';

import { requestWithDeadline } from '@/lib/api/client/deadline';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import type { CatalogReferences } from './foundation-types';

const noProducts: Readonly<Record<string, StorefrontProductDto>> = {};

async function readReviewCatalog(handles: readonly string[], signal: AbortSignal) {
  const tenant = await requestWithDeadline<StorefrontContextDto>('/api/storefront/v1/context', {
    signal,
    credentials: 'omit',
    cache: 'no-store',
  });
  if (!tenant?.organizationId) throw new Error('The store could not be resolved.');

  const products: Record<string, StorefrontProductDto> = {};
  let cursor = 0;
  let hasUnavailable = false;
  async function worker() {
    while (cursor < handles.length && !signal.aborted) {
      const handle = handles[cursor++]!;
      try {
        const product = await requestWithDeadline<StorefrontProductDto>(
          `/api/storefront/v1/products/${encodeURIComponent(handle)}?${new URLSearchParams({
            organizationId: tenant.organizationId,
          })}`,
          { signal, credentials: 'omit', cache: 'no-store' },
        );
        if (product?.handle === handle && Array.isArray(product.variants))
          products[handle] = product;
      } catch (error) {
        if (signal.aborted) throw error;
        if (!(error instanceof StorefrontClientApiError && error.status === 404))
          hasUnavailable = true;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, handles.length) }, worker));
  return { products, hasUnavailable };
}

export function useReviewCatalog(handles: CatalogReferences) {
  const unique = [...new Set(Object.values(handles))].sort();
  const query = useQuery({
    queryKey: ['storefront', 'public', 'checkout-catalog', unique],
    enabled: unique.length > 0,
    queryFn: ({ signal }) => readReviewCatalog(unique, signal),
    staleTime: 30_000,
    gcTime: 60_000,
    refetchOnReconnect: false,
  });

  return {
    products: query.data?.products ?? noProducts,
    loading: query.isFetching && !query.data,
    unavailable:
      query.isError || query.fetchStatus === 'paused' || Boolean(query.data?.hasUnavailable),
    retry: () => {
      if (unique.length && !query.isFetching) void query.refetch();
    },
  };
}
