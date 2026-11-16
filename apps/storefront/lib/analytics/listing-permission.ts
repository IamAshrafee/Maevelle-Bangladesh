import { currentCommerceConsent, externalMeasurementAllowed, permitsAnalytics } from './consent';
import { getMeasurementConfig } from './config';
import { providerReady } from './provider-script';

export function allowsListingMeasurement() {
  if (!externalMeasurementAllowed() || !permitsAnalytics(currentCommerceConsent())) return false;
  const config = getMeasurementConfig();
  return config.gtmContainerId
    ? providerReady('gtm')
    : Boolean(config.ga4MeasurementId && providerReady('ga4'));
}
