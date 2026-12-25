'use client';

import { QueryClient, QueryClientProvider, QueryClientContext } from '@tanstack/react-query';
import { useContext, useEffect, useState, type ReactNode } from 'react';
import { subscribeShopperTransitions } from '@/lib/auth/shopper-transitions';

function createStorefrontQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
        staleTime: 30_000,
        // Keep public catalog/review/wishlist caches warm across normal PDP comparison sessions.
        gcTime: 10 * 60_000,
      },
      mutations: { retry: false },
    },
  });
}

/**
 * Reuses an ancestor QueryClient when mounted inside the root provider so
 * cached public suggestions and reviews survive client-side navigations,
 * while remaining standalone-safe in isolated tests and clearing non-public
 * queries immediately on shopper auth transitions.
 */
export function StorefrontQueryProvider({ children }: { readonly children: ReactNode }) {
  const existing = useContext(QueryClientContext);
  const [local] = useState(() => (existing ? null : createStorefrontQueryClient()));
  const client = existing ?? local!;

  useEffect(() => {
    if (existing) return;
    return subscribeShopperTransitions(() => {
      // Drop any non-public query data on auth transitions while keeping public catalog cache warm.
      client.removeQueries({
        predicate: (query) =>
          !(Array.isArray(query.queryKey) && query.queryKey[0] === 'storefront' && query.queryKey[1] === 'public'),
      });
    });
  }, [client, existing]);

  if (existing) return children;
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
