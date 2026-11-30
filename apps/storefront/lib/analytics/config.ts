/**
 * Maevelle Bangladesh Storefront Analytics & Measurement Configuration
 *
 * Provides strongly-typed, validated provider identifiers for Google Analytics 4,
 * Google Tag Manager, and Meta Pixel. Fails closed (disabled) when configuration
 * is absent, invalid, or malformed.
 *
 * Privacy & Security Invariant:
 * - Never hardcode production IDs in source files.
 * - Never expose private backend credentials (Meta CAPI tokens, GA4 API secrets).
 * - Empty or invalid environment variables safely disable the respective provider.
 */

export interface MeasurementConfig {
  readonly ga4MeasurementId?: string;
  readonly gtmContainerId?: string;
  readonly metaPixelId?: string;
  readonly debug: boolean;
  readonly currency: 'BDT';
}

const GA4_PATTERN = /^G-[A-Z0-9]{4,15}$/i;
const GTM_PATTERN = /^GTM-[A-Z0-9]{4,15}$/i;
const META_PIXEL_PATTERN = /^\d{9,20}$/;

export function isValidGa4MeasurementId(id?: string | null): boolean {
  return typeof id === 'string' && GA4_PATTERN.test(id.trim());
}

export function isValidGtmContainerId(id?: string | null): boolean {
  return typeof id === 'string' && GTM_PATTERN.test(id.trim());
}

export function isValidMetaPixelId(id?: string | null): boolean {
  return typeof id === 'string' && META_PIXEL_PATTERN.test(id.trim());
}

/**
 * Returns validated measurement configuration derived from client-safe
 * NEXT_PUBLIC_* environment variables.
 */
export function getMeasurementConfig(): MeasurementConfig {
  const rawGa4 = process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID?.trim();
  const rawGtm = process.env.NEXT_PUBLIC_GTM_CONTAINER_ID?.trim();
  const rawMeta = process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim();
  const rawDebug = process.env.NEXT_PUBLIC_ANALYTICS_DEBUG?.trim();

  const ga4MeasurementId = isValidGa4MeasurementId(rawGa4) ? rawGa4 : undefined;
  const gtmContainerId = isValidGtmContainerId(rawGtm) ? rawGtm : undefined;
  const metaPixelId = isValidMetaPixelId(rawMeta) ? rawMeta : undefined;
  const debug = rawDebug === '1' || rawDebug === 'true';

  return {
    ...(ga4MeasurementId ? { ga4MeasurementId } : {}),
    ...(gtmContainerId ? { gtmContainerId } : {}),
    ...(metaPixelId ? { metaPixelId } : {}),
    debug,
    currency: 'BDT',
  };
}

export function isGa4Enabled(config: MeasurementConfig = getMeasurementConfig()): boolean {
  // If GTM is configured, standard enterprise practice routes GA4 via GTM dataLayer
  // to avoid loading duplicate Google tags unless direct GA4 is explicitly intended.
  return Boolean(config.ga4MeasurementId && !config.gtmContainerId);
}

export function isGtmEnabled(config: MeasurementConfig = getMeasurementConfig()): boolean {
  return Boolean(config.gtmContainerId);
}

export function isMetaPixelEnabled(config: MeasurementConfig = getMeasurementConfig()): boolean {
  return Boolean(config.metaPixelId);
}

export function hasConfiguredProviders(
  config: MeasurementConfig = getMeasurementConfig(),
): boolean {
  return isGa4Enabled(config) || isGtmEnabled(config) || isMetaPixelEnabled(config);
}
