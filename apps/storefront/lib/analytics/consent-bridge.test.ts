import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import {
  getGoogleConsentSignals,
  initGoogleConsentModeDefaults,
  updateGoogleConsent,
  updateMetaPixelConsent,
} from './consent-bridge';
import type { CommerceConsentStateDto } from '@maevelle/contracts';

describe('Storefront Consent Bridge', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      dataLayer: [],
      gtag: vi.fn(),
      fbq: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('getGoogleConsentSignals', () => {
    it('maps granted analytics and denied marketing correctly', () => {
      const consent: CommerceConsentStateDto = {
        necessary: 'GRANTED',
        analytics: 'GRANTED',
        marketing: 'DENIED',
        preferences: 'DENIED',
        recordedAt: '2026-11-16T00:00:00Z',
      };

      const signals = getGoogleConsentSignals(consent);
      expect(signals).toEqual({
        analytics_storage: 'granted',
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
      });
    });

    it('maps granted marketing to advertising signals', () => {
      const consent: CommerceConsentStateDto = {
        necessary: 'GRANTED',
        analytics: 'GRANTED',
        marketing: 'GRANTED',
        preferences: 'GRANTED',
        recordedAt: '2026-11-16T00:00:00Z',
      };

      const signals = getGoogleConsentSignals(consent);
      expect(signals).toEqual({
        analytics_storage: 'granted',
        ad_storage: 'granted',
        ad_user_data: 'granted',
        ad_personalization: 'granted',
      });
    });

    it('defaults all signals to denied when consent is unknown or denied (fail-closed)', () => {
      const consent: CommerceConsentStateDto = {
        necessary: 'GRANTED',
        analytics: 'UNKNOWN',
        marketing: 'UNKNOWN',
        preferences: 'UNKNOWN',
        recordedAt: '2026-11-16T00:00:00Z',
      };

      const signals = getGoogleConsentSignals(consent);
      expect(signals).toEqual({
        analytics_storage: 'denied',
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
      });
    });
  });

  describe('initGoogleConsentModeDefaults', () => {
    it('sets Google Consent Mode default signals to denied', () => {
      initGoogleConsentModeDefaults();
      expect(window.gtag).toHaveBeenCalledWith('consent', 'default', {
        analytics_storage: 'denied',
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        wait_for_update: 500,
      });
    });
  });

  describe('updateGoogleConsent', () => {
    it('removes a queued grant when consent is withdrawn before the tag loads', () => {
      const consent: CommerceConsentStateDto = {
        necessary: 'GRANTED',
        analytics: 'GRANTED',
        marketing: 'DENIED',
        preferences: 'DENIED',
        recordedAt: '2026-11-16T00:00:00Z',
      };
      vi.stubGlobal('window', { dataLayer: [] });
      initGoogleConsentModeDefaults();
      updateGoogleConsent(consent, true);
      const queued = window.dataLayer as Array<IArguments>;
      expect(queued[1]?.[2]).toMatchObject({ analytics_storage: 'granted' });
      updateGoogleConsent({ ...consent, analytics: 'DENIED' }, true);
      expect(queued[1]?.[2]).toMatchObject({ analytics_storage: 'denied' });
      expect(queued[2]?.[2]).toMatchObject({ analytics_storage: 'denied' });
    });

    it('dispatches consent update to window.gtag', () => {
      const consent: CommerceConsentStateDto = {
        necessary: 'GRANTED',
        analytics: 'GRANTED',
        marketing: 'DENIED',
        preferences: 'DENIED',
        recordedAt: '2026-11-16T00:00:00Z',
      };

      updateGoogleConsent(consent);
      expect(window.gtag).toHaveBeenCalledWith('consent', 'update', {
        analytics_storage: 'granted',
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
      });
    });
  });

  describe('updateMetaPixelConsent', () => {
    it('calls fbq("consent", "grant") when marketing consent is granted', () => {
      const consent: CommerceConsentStateDto = {
        necessary: 'GRANTED',
        analytics: 'GRANTED',
        marketing: 'GRANTED',
        preferences: 'DENIED',
        recordedAt: '2026-11-16T00:00:00Z',
      };

      updateMetaPixelConsent(consent);
      expect(window.fbq).toHaveBeenCalledWith('consent', 'grant');
    });

    it('calls fbq("consent", "revoke") when marketing consent is denied or unknown', () => {
      const consent: CommerceConsentStateDto = {
        necessary: 'GRANTED',
        analytics: 'GRANTED',
        marketing: 'DENIED',
        preferences: 'DENIED',
        recordedAt: '2026-11-16T00:00:00Z',
      };

      updateMetaPixelConsent(consent);
      expect(window.fbq).toHaveBeenCalledWith('consent', 'revoke');
    });
  });
});
