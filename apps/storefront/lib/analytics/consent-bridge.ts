/**
 * Maevelle Bangladesh Storefront Consent Bridge
 *
 * Bridges Maevelle's authoritative first-party consent model to Google Consent Mode v2
 * and Meta Pixel consent signals.
 *
 * Privacy Invariants:
 * - Defaults ALL optional tracking to 'denied' immediately before any third-party script loads.
 * - Does not infer marketing/advertising consent from analytics consent.
 * - Dynamically signals updates when shopper modifies preferences via Privacy modal.
 * - Basic-consent protection: optional provider scripts are not injected without explicit grant.
 */

import type { CommerceConsentStateDto } from '@maevelle/contracts';
import { currentCommerceConsent, permitsAnalytics, permitsMarketing } from './consent';

export interface GoogleConsentSignals {
  analytics_storage: 'granted' | 'denied';
  ad_storage: 'granted' | 'denied';
  ad_user_data: 'granted' | 'denied';
  ad_personalization: 'granted' | 'denied';
}

let pendingGoogleGrant: GoogleConsentSignals | undefined;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    fbq?: (...args: unknown[]) => void;
  }
}
/**
 * Derives Google Consent Mode v2 signals from current commerce consent state.
 */
export function getGoogleConsentSignals(
  consent: CommerceConsentStateDto = currentCommerceConsent(),
): GoogleConsentSignals {
  const analyticsGranted = permitsAnalytics(consent);
  const marketingGranted = permitsMarketing(consent);

  return {
    analytics_storage: analyticsGranted ? 'granted' : 'denied',
    ad_storage: marketingGranted ? 'granted' : 'denied',
    ad_user_data: marketingGranted ? 'granted' : 'denied',
    ad_personalization: marketingGranted ? 'granted' : 'denied',
  };
}

/**
 * Initializes Google Consent Mode v2 defaults to 'denied'.
 * Must be executed before any Google tag (gtag.js / GTM) initialization.
 */
export function initGoogleConsentModeDefaults(): void {
  if (typeof window === 'undefined') return;

  window.dataLayer = window.dataLayer || [];
  if (!window.gtag) {
    window.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params -- gtag uses the documented arguments queue.
      window.dataLayer?.push(arguments);
    };
  }

  // Push default consent state (fail-closed)
  window.gtag('consent', 'default', {
    analytics_storage: 'denied',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    wait_for_update: 500,
  });
}

/**
 * Updates Google Consent Mode v2 signals when customer consent is resolved or altered.
 */
export function updateGoogleConsent(
  consent: CommerceConsentStateDto = currentCommerceConsent(),
  awaitingSdk = false,
): void {
  if (typeof window === 'undefined' || !window.gtag) return;

  const signals = getGoogleConsentSignals(consent);
  // The SDK may start after a withdrawal. Scrub the grant command already in
  // our initialization queue before any container startup trigger reads it.
  if (awaitingSdk && pendingGoogleGrant && signals.analytics_storage === 'denied') {
    Object.assign(pendingGoogleGrant, signals);
  }
  pendingGoogleGrant = awaitingSdk && signals.analytics_storage === 'granted' ? signals : undefined;
  window.gtag('consent', 'update', signals);
}

/**
 * Updates Meta Pixel consent state according to marketing consent.
 */
export function updateMetaPixelConsent(
  consent: CommerceConsentStateDto = currentCommerceConsent(),
): void {
  if (typeof window === 'undefined' || !window.fbq) return;

  if (permitsMarketing(consent)) {
    window.fbq('consent', 'grant');
  } else {
    window.fbq('consent', 'revoke');
  }
}
