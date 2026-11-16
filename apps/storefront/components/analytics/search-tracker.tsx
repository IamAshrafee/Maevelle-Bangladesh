'use client';

import { useEffect, useRef } from 'react';
import { trackSearch } from '@/lib/analytics/dispatcher';

/** Mount in a resolved search result boundary when it owns search measurement. */
export function SearchTracker({
  searchKey,
  resultCount,
}: {
  readonly searchKey: string;
  readonly resultCount: number;
}) {
  const previous = useRef<string | null>(null);
  useEffect(() => {
    if (!searchKey || previous.current === searchKey) return;
    previous.current = searchKey;
    trackSearch(resultCount);
  }, [searchKey, resultCount]);
  return null;
}
