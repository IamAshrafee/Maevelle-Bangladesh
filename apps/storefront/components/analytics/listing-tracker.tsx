'use client';

import type { ListingTrackingProps } from '@/lib/analytics/listing-contract';
import { useListingObserver } from '@/lib/analytics/listing-observer';

export function ListingTracker(props: ListingTrackingProps) {
  useListingObserver(props);
  return null;
}
