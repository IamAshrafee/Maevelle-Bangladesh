'use client';

import { useEffect, useRef } from 'react';
import type { CommerceItemDto } from '@maevelle/contracts';
import {
  currentCommerceConsent,
  permitsAnalytics,
  permitsMarketing,
} from '@/lib/analytics/consent';
import {
  createBrowserCommerceEvent,
  publishCommerceEvent,
  storefrontAnalyticsSessionId,
} from '@/lib/analytics/events';
import { measurementReadyEvent } from '@/lib/analytics/provider-script';

export function PdpViewTracker({ item }: { item: CommerceItemDto }) {
  const view = useRef<{ skuId: string; eventId: string; firstPartySent: boolean } | null>(null);
  useEffect(() => {
    if (view.current?.skuId !== item.skuId) {
      view.current = { skuId: item.skuId, eventId: crypto.randomUUID(), firstPartySent: false };
    }
    const active = view.current;
    const pathname = window.location.pathname;
    const publish = () => {
      if (window.location.pathname !== pathname) return;
      const consent = currentCommerceConsent();
      if (!permitsAnalytics(consent) && !permitsMarketing(consent)) return;
      const firstParty = permitsAnalytics(consent) && !active.firstPartySent;
      if (firstParty) active.firstPartySent = true;
      publishCommerceEvent(
        createBrowserCommerceEvent({
          name: 'PRODUCT_VIEWED',
          eventId: active.eventId,
          consent,
          sessionId: storefrontAnalyticsSessionId(),
          data: { item },
        }),
        { firstParty },
      );
    };
    publish();
    window.addEventListener('maevelle:consent-changed', publish);
    window.addEventListener(measurementReadyEvent, publish);
    return () => {
      window.removeEventListener('maevelle:consent-changed', publish);
      window.removeEventListener(measurementReadyEvent, publish);
    };
  }, [item]);
  return null;
}
