'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { StorefrontSearchSuggestionDto } from '@maevelle/contracts';

import { requestStorefrontClient } from '@/lib/api/client/http';
import { StorefrontQueryProvider } from '@/lib/query/provider';

interface ProductSuggestionsProps {
  readonly organizationId: string;
  readonly term: string;
  readonly onNavigate?: (() => void) | undefined;
}

export function SearchProductSuggestions(props: ProductSuggestionsProps) {
  return (
    <StorefrontQueryProvider>
      <ProductSuggestionList {...props} />
    </StorefrontQueryProvider>
  );
}

function ProductSuggestionList({ organizationId, term, onNavigate }: ProductSuggestionsProps) {
  const router = useRouter();
  const [settled, setSettled] = useState('');
  useEffect(() => {
    const delay = setTimeout(() => setSettled(term), 275);
    return () => clearTimeout(delay);
  }, [term]);

  const requested = settled === term ? settled : '';
  const suggestions = useQuery({
    queryKey: ['storefront', 'public', organizationId, 'suggestions', requested],
    enabled: [...requested].length >= 2,
    queryFn: ({ signal }) =>
      requestStorefrontClient<readonly StorefrontSearchSuggestionDto[]>(
        `/api/storefront/v1/search/suggestions?${new URLSearchParams({
          organizationId,
          q: requested,
        })}`,
        {
          credentials: 'omit',
          cache: 'no-store',
          signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
        },
      ),
    staleTime: 25_000,
    gcTime: 60_000,
    refetchOnReconnect: false,
  });

  if (suggestions.isError || suggestions.fetchStatus === 'paused')
    return (
      <p className="px-2 py-1 text-sm text-on-surface-variant" role="status">
        Product suggestions are unavailable. You can still search the catalog.
      </p>
    );

  if (!suggestions.data)
    return (
      <p className="px-2 py-1 text-sm text-on-surface-variant" role="status">
        Searching products…
      </p>
    );

  if (!suggestions.data.length)
    return (
      <p className="px-2 py-1 text-sm text-on-surface-variant" role="status">
        No suggestions found. Search to see all results.
      </p>
    );

  return (
    <ul aria-label="Product suggestions" className="space-y-1">
      {suggestions.data.map((item) => {
        const href = `/products/${encodeURIComponent(item.handle)}`;
        return (
        <li key={item.id}>
          <Link
            href={href}
            prefetch={false}
            onPointerEnter={() => router.prefetch(href)}
            onFocus={() => router.prefetch(href)}
            onClick={() => onNavigate?.()}
            className="flex min-h-11 items-center rounded-xl px-3 text-sm font-medium text-on-surface outline-offset-2 transition-colors hover:bg-surface-container-low focus-visible:outline-2 focus-visible:outline-primary"
          >
            {item.title}
          </Link>
        </li>
        );
      })}
    </ul>
  );
}
