'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { trackPageView, trackSearch } from '@/lib/analytics/dispatcher';
import { isMeasurementPath } from '@/lib/analytics/measurement-location';
import { measurementReadyEvent } from '@/lib/analytics/provider-script';
import { syncMeasurementProviders } from '@/lib/analytics/provider-runtime';

export function NavigationTracker() {
  const pathname = usePathname();
  const query = useSearchParams().get('q');
  const searchQuery = pathname === '/search' ? (query?.trim() ?? '') : '';
  const page = useRef<{ pathname: string; id: string } | null>(null);
  const lastSearch = useRef('');

  useEffect(() => {
    if (!pathname || !isMeasurementPath(pathname)) {
      page.current = null;
      return;
    }
    if (page.current?.pathname !== pathname) {
      page.current = { pathname, id: crypto.randomUUID() };
    }
    const { id } = page.current;
    const publish = () => {
      syncMeasurementProviders();
      if (window.location.pathname === pathname) trackPageView(pathname, id);
    };
    publish();
    window.addEventListener(measurementReadyEvent, publish);
    window.addEventListener('maevelle:consent-changed', publish);
    return () => {
      window.removeEventListener(measurementReadyEvent, publish);
      window.removeEventListener('maevelle:consent-changed', publish);
    };
  }, [pathname]);

  useEffect(() => {
    if (lastSearch.current === searchQuery) return;
    lastSearch.current = searchQuery;
    if (searchQuery) trackSearch();
  }, [searchQuery]);

  return null;
}
