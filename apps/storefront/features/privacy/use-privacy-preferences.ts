'use client';
import { useEffect, useSyncExternalStore } from 'react';
import {
  subscribePrivacy,
  privacyClientState,
  privacyServerState,
  loadPrivacyPreferences,
  invalidatePrivacyPreferences,
  pauseCommerceConsent,
  privacySignalKey,
} from '@/lib/analytics/consent';
import {
  SHOPPER_TRANSITION_EVENT,
  SHOPPER_TRANSITION_STORAGE,
  SHOPPER_AUTH_STORAGE,
} from '@/lib/auth/shopper-transitions';
import { subscribeReturnRevalidation } from '@/lib/browser/return-revalidation';

export function usePrivacyPreferences() {
  const state = useSyncExternalStore(subscribePrivacy, privacyClientState, privacyServerState);
  useEffect(() => {
    void loadPrivacyPreferences();
    let transitioning = false;
    const refresh = () => {
      if (!transitioning && !document.hidden) void loadPrivacyPreferences({ background: true });
    };
    const storage = (event: StorageEvent) => {
      if (!event.key || [SHOPPER_TRANSITION_STORAGE, SHOPPER_AUTH_STORAGE].includes(event.key)) {
        invalidatePrivacyPreferences();
        refresh();
      } else if (event.key === privacySignalKey) {
        pauseCommerceConsent();
        if (!transitioning && !document.hidden) {
          void loadPrivacyPreferences({ background: true, restart: true });
        }
      }
    };
    const identity = (event: Event) => {
      transitioning = (event as CustomEvent<{ phase?: string }>).detail?.phase === 'begin';
      invalidatePrivacyPreferences();
      if (!transitioning) void loadPrivacyPreferences();
    };
    const stopReturn = subscribeReturnRevalidation({
      minIntervalMs: 45_000,
      onHidden: () => pauseCommerceConsent(),
      onReturn: refresh,
    });
    window.addEventListener('storage', storage);
    window.addEventListener(SHOPPER_TRANSITION_EVENT, identity);
    return () => {
      stopReturn();
      window.removeEventListener('storage', storage);
      window.removeEventListener(SHOPPER_TRANSITION_EVENT, identity);
    };
  }, []);
  return state;
}
