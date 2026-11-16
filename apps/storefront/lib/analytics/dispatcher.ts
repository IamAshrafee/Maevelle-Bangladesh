import {
  currentCommerceConsent,
  externalMeasurementAllowed,
  permitsAnalytics,
  permitsMarketing,
} from './consent';
import { getMeasurementConfig } from './config';
import { deduplicateEventId } from './deduplication';
import { dispatchGa4Event } from './adapters/ga4-adapter';
import { dispatchGtmEvent } from './adapters/gtm-adapter';
import { dispatchMetaEvent } from './adapters/meta-pixel-adapter';
import { googlePageContext, isMeasurementPath, permitsMetaLocation } from './measurement-location';
import { providerReady } from './provider-script';
import { syncMeasurementProviders } from './provider-runtime';
import {
  normalizeCommerceItem,
  parseMonetaryAmount,
  type CanonicalCommerceEvent,
  type MeasurementItemInput,
} from './types';
import { storefrontAnalyticsSessionId } from './session';

export function dispatchCanonicalCommerceEvent(event: CanonicalCommerceEvent): void {
  try {
    if (!externalMeasurementAllowed() || !isMeasurementPath(window.location.pathname)) return;
    if ('item' in event && !event.item.itemId) return;
    if ('items' in event && (!event.items.length || event.items.some(({ itemId }) => !itemId)))
      return;
    const consent = currentCommerceConsent();
    const config = getMeasurementConfig();
    syncMeasurementProviders();

    try {
      if (permitsAnalytics(consent)) {
        if (
          config.gtmContainerId &&
          providerReady('gtm') &&
          deduplicateEventId(`gtm:${event.eventId}`)
        ) {
          window.dataLayer?.push(googlePageContext());
          dispatchGtmEvent(event);
        } else if (
          !config.gtmContainerId &&
          config.ga4MeasurementId &&
          providerReady('ga4') &&
          deduplicateEventId(`ga4:${event.eventId}`)
        ) {
          window.gtag?.('set', googlePageContext());
          dispatchGa4Event(event);
        }
      }
    } catch {
      // A Google error does not affect the independently permitted Pixel.
    }

    if (
      permitsMarketing(consent) &&
      config.metaPixelId &&
      permitsMetaLocation() &&
      providerReady('meta-pixel') &&
      deduplicateEventId(`meta:${event.eventId}`)
    ) {
      dispatchMetaEvent(event);
    }
  } catch {
    // Measurement must never change a shopping outcome.
  }
}

function observation(eventId = crypto.randomUUID()) {
  return {
    eventId,
    occurredAt: new Date().toISOString(),
    sessionId: storefrontAnalyticsSessionId(),
  };
}

export function trackProductListView(
  listId: string,
  listName: string,
  items: readonly MeasurementItemInput[],
): void {
  if (!items.length) return;
  dispatchCanonicalCommerceEvent({
    ...observation(),
    type: 'PRODUCT_LIST_VIEWED',
    listId,
    listName,
    items: items.map((item, index) => normalizeCommerceItem(item, item.index ?? index)),
  });
}

export function trackProductSelect(
  item: MeasurementItemInput,
  listId: string,
  position: number,
  listName: string,
): void {
  dispatchCanonicalCommerceEvent({
    ...observation(),
    type: 'PRODUCT_SELECTED',
    listId,
    listName,
    position,
    item: normalizeCommerceItem(item, position),
  });
}

export function trackSearch(resultCount?: number): void {
  dispatchCanonicalCommerceEvent({
    ...observation(),
    type: 'SEARCH_PERFORMED',
    ...(resultCount !== undefined ? { resultCount } : {}),
  });
}

export function trackAddToWishlist(item: MeasurementItemInput): void {
  dispatchCanonicalCommerceEvent({
    ...observation(),
    type: 'ADD_TO_WISHLIST',
    item: normalizeCommerceItem(item),
  });
}

export function trackAddToCart(
  item: MeasurementItemInput,
  quantity: number,
  eventId: string,
): void {
  dispatchCanonicalCommerceEvent({
    ...observation(eventId),
    type: 'ADD_TO_CART',
    item: normalizeCommerceItem(item),
    quantity,
  });
}

export function trackBeginCheckout(
  items: readonly MeasurementItemInput[],
  eventId: string,
  total?: string,
): void {
  if (!items.length) return;
  const totalValue = parseMonetaryAmount(total);
  dispatchCanonicalCommerceEvent({
    ...observation(eventId),
    type: 'BEGIN_CHECKOUT',
    currency: 'BDT',
    items: items.map((item) => normalizeCommerceItem(item)),
    ...(totalValue !== undefined ? { totalValue } : {}),
  });
}

export function trackPageView(pagePath: string, eventId: string): void {
  if (!isMeasurementPath(pagePath)) return;
  const context = googlePageContext(pagePath);
  dispatchCanonicalCommerceEvent({
    ...observation(eventId),
    type: 'PAGE_VIEW',
    pagePath,
    pageTitle: context.page_title,
    pageLocation: context.page_location,
  });
}
