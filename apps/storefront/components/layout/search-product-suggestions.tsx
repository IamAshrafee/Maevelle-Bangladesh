'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { StorefrontSearchSuggestionDto } from '@maevelle/contracts';

import { ArrowRightIcon, SearchIcon } from '@/components/ui/icons';
import { InlineTokenSkeleton } from '@/components/ui/inline-token-skeleton';
import { requestStorefrontClient } from '@/lib/api/client/http';
import { useIntentPrefetch } from '@/lib/navigation/intent-prefetch';
import { seedPdpPreview } from '@/lib/navigation/pdp-seed-store';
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
  const { schedulePrefetch, prefetchNow, cancelPrefetch } = useIntentPrefetch();
  const [settled, setSettled] = useState('');
  useEffect(() => {
    const delay = setTimeout(() => setSettled(term), 240);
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

  if (suggestions.isError || suggestions.fetchStatus === 'paused') {
    return (
      <p className="px-3 py-2 text-body-sm text-on-surface-variant" role="status">
        Product suggestions are unavailable. Press Enter to search the catalog.
      </p>
    );
  }

  if (!suggestions.data) {
    return (
      <div aria-busy="true" className="space-y-0.5" role="status">
        <span className="sr-only">Searching pieces…</span>
        {[0, 1, 2].map((idx) => (
          <div
            aria-hidden="true"
            className="flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-body-md font-medium"
            key={idx}
          >
            <SearchIcon className="shrink-0 text-on-surface-variant/40" size={15} />
            <span className="min-w-0 flex-1">
              <InlineTokenSkeleton
                preset="title"
                widthClassName={idx === 0 ? 'w-[62%]' : idx === 1 ? 'w-[48%]' : 'w-[56%]'}
              />
            </span>
          </div>
        ))}
      </div>
    );
  }

  if (!suggestions.data.length) {
    return (
      <p className="px-3 py-2 text-body-sm text-on-surface-variant" role="status">
        No direct title matches yet. Search to see all matching pieces.
      </p>
    );
  }

  return (
    <ul aria-label="Product suggestions" className="space-y-0.5">
      {suggestions.data.map((item) => {
        const href = `/products/${encodeURIComponent(item.handle)}`;
        const seedItem = () =>
          seedPdpPreview({
            handle: item.handle,
            id: item.id,
            title: item.title,
          });
        return (
          <li key={item.id}>
            <Link
              href={href}
              prefetch={false}
              onPointerEnter={(event) => {
                if (event.pointerType === 'mouse') schedulePrefetch(href);
              }}
              onPointerLeave={cancelPrefetch}
              onPointerDown={() => {
                prefetchNow(href);
                seedItem();
              }}
              onFocus={() => prefetchNow(href)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                seedItem();
                onNavigate?.();
              }}
              className="group flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-body-md font-medium text-on-surface press-row hover:bg-surface-container-low hover:text-primary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
            >
              <SearchIcon
                aria-hidden="true"
                className="shrink-0 text-on-surface-variant/70 transition-colors group-hover:text-primary"
                size={15}
              />
              <span className="min-w-0 flex-1 truncate">{item.title}</span>
              <ArrowRightIcon
                aria-hidden="true"
                className="shrink-0 text-on-surface-variant/40 transition-[color,transform] duration-150 group-hover:translate-x-0.5 group-hover:text-primary"
                size={14}
              />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
