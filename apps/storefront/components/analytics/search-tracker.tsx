'use client';

import { useEffect, useRef } from 'react';
import { trackSearch } from '@/lib/analytics/dispatcher';
import { allowsListingMeasurement } from '@/lib/analytics/listing-permission';
import { measurementReadyEvent } from '@/lib/analytics/provider-script';

/** Mount in a resolved search result boundary when it owns search measurement. */
export function SearchTracker({
  searchKey,
  resultCount,
}: {
  readonly searchKey: string;
  readonly resultCount: number;
}) {
  const occurrence = useRef<{ key: string; sent: boolean } | null>(null);

  useEffect(() => {
    if (occurrence.current?.key !== searchKey) {
      occurrence.current = { key: searchKey, sent: false };
    }
    const current = occurrence.current;
    const publish = () => {
      if (current.sent || !allowsListingMeasurement()) return;
      current.sent = true;
      trackSearch(resultCount);
    };

    // Observe the currently resolved result. No past search is kept for replay.
    publish();
    window.addEventListener(measurementReadyEvent, publish);
    window.addEventListener('maevelle:consent-changed', publish);
    return () => {
      window.removeEventListener(measurementReadyEvent, publish);
      window.removeEventListener('maevelle:consent-changed', publish);
    };
  }, [searchKey, resultCount]);

  return null;
}
