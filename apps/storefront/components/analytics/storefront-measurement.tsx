'use client';

import { useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { syncMeasurementProviders } from '@/lib/analytics/provider-runtime';
import { NavigationTracker } from './navigation-tracker';

export function StorefrontMeasurement() {
  const pathname = usePathname();
  const search = useSearchParams().toString();

  useEffect(() => {
    syncMeasurementProviders();
    window.addEventListener('maevelle:consent-changed', syncMeasurementProviders);
    window.addEventListener('hashchange', syncMeasurementProviders);
    return () => {
      window.removeEventListener('maevelle:consent-changed', syncMeasurementProviders);
      window.removeEventListener('hashchange', syncMeasurementProviders);
    };
  }, [pathname, search]);

  return <NavigationTracker />;
}
