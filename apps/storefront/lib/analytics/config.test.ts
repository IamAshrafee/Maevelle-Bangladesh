import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import {
  getMeasurementConfig,
  isGa4Enabled,
  isGtmEnabled,
  isMetaPixelEnabled,
  isValidGa4MeasurementId,
  isValidGtmContainerId,
  isValidMetaPixelId,
  hasConfiguredProviders,
} from './config';

describe('Storefront Measurement Configuration', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    process.env = { ...originalEnv };
    delete process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID;
    delete process.env.NEXT_PUBLIC_GTM_CONTAINER_ID;
    delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
    delete process.env.NEXT_PUBLIC_ANALYTICS_DEBUG;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('Identifier Validation', () => {
    it('validates GA4 measurement IDs strictly', () => {
      expect(isValidGa4MeasurementId('G-ABC123XYZ')).toBe(true);
      expect(isValidGa4MeasurementId('G-123456789')).toBe(true);
      expect(isValidGa4MeasurementId('UA-12345-1')).toBe(false); // Legacy Universal Analytics
      expect(isValidGa4MeasurementId('G-')).toBe(false);
      expect(isValidGa4MeasurementId('invalid')).toBe(false);
      expect(isValidGa4MeasurementId('')).toBe(false);
      expect(isValidGa4MeasurementId(null)).toBe(false);
      expect(isValidGa4MeasurementId(undefined)).toBe(false);
    });

    it('validates GTM container IDs strictly', () => {
      expect(isValidGtmContainerId('GTM-ABC123X')).toBe(true);
      expect(isValidGtmContainerId('GTM-K49ZPL2')).toBe(true);
      expect(isValidGtmContainerId('G-ABC123XYZ')).toBe(false);
      expect(isValidGtmContainerId('GTM-')).toBe(false);
      expect(isValidGtmContainerId('')).toBe(false);
      expect(isValidGtmContainerId(null)).toBe(false);
    });

    it('validates Meta Pixel IDs strictly as numeric strings', () => {
      expect(isValidMetaPixelId('123456789012345')).toBe(true);
      expect(isValidMetaPixelId('9876543210')).toBe(true);
      expect(isValidMetaPixelId('pixel_12345')).toBe(false);
      expect(isValidMetaPixelId('12345')).toBe(false); // Too short
      expect(isValidMetaPixelId('')).toBe(false);
      expect(isValidMetaPixelId(null)).toBe(false);
    });
  });

  describe('getMeasurementConfig', () => {
    it('fails closed when all provider environment variables are absent', () => {
      const config = getMeasurementConfig();
      expect(config.ga4MeasurementId).toBeUndefined();
      expect(config.gtmContainerId).toBeUndefined();
      expect(config.metaPixelId).toBeUndefined();
      expect(config.debug).toBe(false);
      expect(config.currency).toBe('BDT');
      expect(hasConfiguredProviders(config)).toBe(false);
    });

    it('extracts valid GA4 measurement ID when configured', () => {
      process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID = 'G-VALID1234';
      const config = getMeasurementConfig();
      expect(config.ga4MeasurementId).toBe('G-VALID1234');
      expect(isGa4Enabled(config)).toBe(true);
      expect(hasConfiguredProviders(config)).toBe(true);
    });

    it('prefers GTM over direct GA4 when both are configured to avoid duplicate tracking', () => {
      process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID = 'G-VALID1234';
      process.env.NEXT_PUBLIC_GTM_CONTAINER_ID = 'GTM-VALID567';
      const config = getMeasurementConfig();
      expect(isGtmEnabled(config)).toBe(true);
      expect(isGa4Enabled(config)).toBe(false); // Suppressed in favor of GTM
    });

    it('extracts valid Meta Pixel ID when configured', () => {
      process.env.NEXT_PUBLIC_META_PIXEL_ID = '123456789012345';
      const config = getMeasurementConfig();
      expect(config.metaPixelId).toBe('123456789012345');
      expect(isMetaPixelEnabled(config)).toBe(true);
    });

    it('parses debug flag safely', () => {
      process.env.NEXT_PUBLIC_ANALYTICS_DEBUG = 'true';
      expect(getMeasurementConfig().debug).toBe(true);

      process.env.NEXT_PUBLIC_ANALYTICS_DEBUG = '1';
      expect(getMeasurementConfig().debug).toBe(true);

      process.env.NEXT_PUBLIC_ANALYTICS_DEBUG = '0';
      expect(getMeasurementConfig().debug).toBe(false);
    });
  });
});
