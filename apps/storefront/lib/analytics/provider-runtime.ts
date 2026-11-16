import {
  currentCommerceConsent,
  externalMeasurementAllowed,
  permitsAnalytics,
  permitsMarketing,
} from './consent';
import { getMeasurementConfig } from './config';
import {
  initGoogleConsentModeDefaults,
  updateGoogleConsent,
  updateMetaPixelConsent,
} from './consent-bridge';
import { initGa4 } from './adapters/ga4-adapter';
import { initGtm } from './adapters/gtm-adapter';
import { initMetaPixel } from './adapters/meta-pixel-adapter';
import { googlePageContext, isMeasurementPath, permitsMetaLocation } from './measurement-location';
import { providerReady } from './provider-script';

let googleDefaultsSet = false;
let previousGoogleConsent: boolean | undefined;
let previousMetaConsent: boolean | undefined;

export function syncMeasurementProviders(): void {
  try {
    const config = getMeasurementConfig();
    const consent = currentCommerceConsent();
    const allowed = externalMeasurementAllowed() && isMeasurementPath(window.location.pathname);
    const analytics = allowed && permitsAnalytics(consent);
    const advertising = allowed && permitsMarketing(consent) && permitsMetaLocation();

    if (config.ga4MeasurementId || config.gtmContainerId) {
      if (!googleDefaultsSet) {
        initGoogleConsentModeDefaults();
        googleDefaultsSet = true;
      }
      if (previousGoogleConsent !== analytics) {
        // This Google integration is analytics-only. Advertising signals stay denied.
        updateGoogleConsent(
          { ...consent, analytics: analytics ? 'GRANTED' : 'DENIED', marketing: 'DENIED' },
          !providerReady(config.gtmContainerId ? 'gtm' : 'ga4'),
        );
        previousGoogleConsent = analytics;
      }
      if (config.ga4MeasurementId && !config.gtmContainerId) {
        Object.assign(window, { [`ga-disable-${config.ga4MeasurementId}`]: !analytics });
      }
      if (analytics) {
        const context = googlePageContext();
        if (config.gtmContainerId) {
          initGtm(config.gtmContainerId, context);
        } else if (config.ga4MeasurementId && !window.__maevelle_ga4_loaded) {
          window.gtag?.('set', context);
          initGa4(config.ga4MeasurementId);
        }
      }
    }

    if (config.metaPixelId) {
      if (advertising) initMetaPixel(config.metaPixelId);
      if (providerReady('meta-pixel') && previousMetaConsent !== advertising) {
        updateMetaPixelConsent({ ...consent, marketing: advertising ? 'GRANTED' : 'DENIED' });
        previousMetaConsent = advertising;
      }
    }
  } catch {
    // Provider initialization never affects the storefront.
  }
}
