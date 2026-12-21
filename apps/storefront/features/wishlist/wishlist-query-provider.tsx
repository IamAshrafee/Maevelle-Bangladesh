'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { subscribeShopperTransitions } from '@/lib/auth/shopper-transitions';

let browserClient: QueryClient | undefined;
let listeningForTransitions = false;

function createClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false },
      mutations: { retry: false },
    },
  });
}

export function WishlistQueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(() => {
    if (typeof window === 'undefined') return createClient();
    return (browserClient ??= createClient());
  });

  useEffect(() => {
    // The cache outlives individual drawers, so its identity listener must too.
    if (!listeningForTransitions) {
      subscribeShopperTransitions(() => client.clear());
      listeningForTransitions = true;
    }
  }, [client]);

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
