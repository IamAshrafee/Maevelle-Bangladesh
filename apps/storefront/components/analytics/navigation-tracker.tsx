'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { trackPageView } from '@/lib/analytics/dispatcher';
import { isMeasurementPath } from '@/lib/analytics/measurement-location';
import { measurementReadyEvent } from '@/lib/analytics/provider-script';
import { syncMeasurementProviders } from '@/lib/analytics/provider-runtime';

export function NavigationTracker() {
  const pathname = usePathname();
  const page = useRef<{ pathname: string; id: string } | null>(null);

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

  return null;
}
