export type MeasurementProvider = 'ga4' | 'gtm' | 'meta-pixel';
export const measurementReadyEvent = 'maevelle:measurement-ready';
const ready = new Set<MeasurementProvider>();

export function providerReady(provider: MeasurementProvider): boolean {
  return ready.has(provider);
}

export function loadProviderScript(provider: MeasurementProvider, src: string): void {
  const script = document.createElement('script');
  script.async = true;
  script.referrerPolicy = 'no-referrer';
  script.src = src;
  script.setAttribute('data-maevelle-provider', provider);
  script.onload = () => {
    ready.add(provider);
    window.dispatchEvent(new Event(measurementReadyEvent));
  };
  document.head.appendChild(script);
}
