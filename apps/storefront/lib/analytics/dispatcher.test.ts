import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckoutDraftDto, PrivacyDecision } from '@maevelle/contracts';
import type { CartIntent, CartView } from '@/features/cart/types';
import {
  acceptPrivacySnapshot,
  invalidatePrivacyPreferences,
  pauseCommerceConsent,
} from './consent';
import {
  measureCartAddition,
  measureCheckoutInitiation,
  measureWishlistAddition,
} from './confirmed-commerce';
import {
  dispatchCanonicalCommerceEvent,
  trackPageView,
  trackProductListView,
  trackSearch,
} from './dispatcher';
import { resetDeduplicationCache } from './deduplication';
import { createBrowserCommerceEvent, publishCommerceEvent } from './events';
import { providerReady } from './provider-script';
import { sendStorefrontObservation } from './observation-transport';
import { syntheticPrivacySnapshot } from './testing/privacy-fixture';

vi.mock('./provider-runtime', () => ({ syncMeasurementProviders: vi.fn() }));
vi.mock('./provider-script', () => ({ providerReady: vi.fn() }));
vi.mock('./observation-transport', () => ({ sendStorefrontObservation: vi.fn() }));

const sku = 'f71f618a-f52b-4405-92c2-20a181098a69';
const family = 'd9932c38-dcd4-4ae3-ae24-296cb7f35f78';
const receiptId = 'payment-free-cart-receipt';
const item = { skuId: sku, itemName: 'Linen Shirt', price: '990.1250', currency: 'BDT' };

function consent(a: PrivacyDecision, b: PrivacyDecision, externalDispatchEnabled = true) {
  const snapshot = { ...syntheticPrivacySnapshot(a, b), externalDispatchEnabled };
  acceptPrivacySnapshot(snapshot);
  return snapshot;
}

describe('Provider dispatcher', () => {
  const gtag = vi.fn();
  const fbq = vi.fn();
  const dataLayer: unknown[] = [];

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_GA4_MEASUREMENT_ID', 'G-TEST123');
    vi.stubEnv('NEXT_PUBLIC_GTM_CONTAINER_ID', '');
    vi.stubEnv('NEXT_PUBLIC_META_PIXEL_ID', '123456789012345');
    const target = new EventTarget();
    vi.stubGlobal(
      'window',
      Object.assign(target, {
        location: new URL('https://example.test/shop'),
        dataLayer,
        gtag,
        fbq,
      }),
    );
    vi.stubGlobal('document', { referrer: '' });
    vi.mocked(providerReady).mockReturnValue(true);
    invalidatePrivacyPreferences();
    resetDeduplicationCache();
  });

  afterEach(() => {
    invalidatePrivacyPreferences();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    dataLayer.length = 0;
  });

  it.each([
    ['UNKNOWN', 'UNKNOWN', true, false, false],
    ['GRANTED', 'DENIED', true, true, false],
    ['DENIED', 'GRANTED', true, false, true],
    ['GRANTED', 'GRANTED', true, true, true],
    ['DENIED', 'DENIED', true, false, false],
    ['GRANTED', 'GRANTED', false, false, false],
  ] as const)('honors purposes %s/%s and release authority %s', (a, b, approved, google, meta) => {
    consent(a, b, approved);
    trackPageView('/shop', 'navigation');
    expect(gtag.mock.calls.some((call) => call[1] === 'page_view')).toBe(google);
    expect(fbq.mock.calls.some((call) => call[1] === 'PageView')).toBe(meta);
  });

  it('chooses GTM over GA4, drops pre-ready actions and prevents dispatch after withdrawal', () => {
    vi.stubEnv('NEXT_PUBLIC_GTM_CONTAINER_ID', 'GTM-TEST456');
    consent('GRANTED', 'DENIED');
    vi.mocked(providerReady).mockReturnValue(false);
    trackSearch(0);
    expect(dataLayer).toEqual([]);

    vi.mocked(providerReady).mockReturnValue(true);
    trackPageView('/shop', 'navigation');
    trackPageView('/shop', 'navigation');
    expect(
      dataLayer.filter((entry) => (entry as { event?: string }).event === 'page_view'),
    ).toHaveLength(1);
    expect(gtag).not.toHaveBeenCalled();

    pauseCommerceConsent();
    trackPageView('/shop', 'new-navigation');
    expect(dataLayer).not.toContainEqual(expect.objectContaining({ event: 'catalog_search' }));
    expect(fbq).not.toHaveBeenCalled();
  });

  it('sends search occurrence and zero-result context without query, referrer or title PII', () => {
    Object.assign(window, { location: new URL('https://example.test/search?q=private-canary') });
    consent('GRANTED', 'GRANTED');
    trackPageView('/search', 'search-page');
    trackSearch(0);
    expect(gtag).toHaveBeenCalledWith('event', 'catalog_search', {
      search_results_count: 0,
      zero_results: true,
    });
    expect(JSON.stringify(gtag.mock.calls)).not.toContain('private-canary');
    expect(fbq).not.toHaveBeenCalled();
  });

  it('preserves PDP first-party approval and allows independent Meta delivery', () => {
    const data = { item: { ...item, productId: family, sku: 'LINEN-1' } };
    const event = createBrowserCommerceEvent({
      name: 'PRODUCT_VIEWED',
      eventId: 'pdp-view',
      data,
      consent: {
        necessary: 'GRANTED',
        analytics: 'DENIED',
        marketing: 'GRANTED',
        preferences: 'DENIED',
        recordedAt: '2026-11-01T00:00:00Z',
      },
      sessionId: 'test-session',
    });
    consent('DENIED', 'GRANTED');
    publishCommerceEvent(event);
    expect(sendStorefrontObservation).not.toHaveBeenCalled();
    expect(fbq).toHaveBeenCalledExactlyOnceWith(
      'track',
      'ViewContent',
      expect.objectContaining({ content_ids: [sku], value: 990.125 }),
      { eventID: 'pdp-view' },
    );

    consent('GRANTED', 'GRANTED');
    publishCommerceEvent(event);
    expect(fbq).toHaveBeenCalledTimes(1);
    expect(sendStorefrontObservation).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { item: { productId: family, skuId: sku, quantity: 1 } },
      }),
    );
  });

  it('preserves absolute zero-based list positions when a batch is sparse', () => {
    consent('GRANTED', 'DENIED');
    trackProductListView('shop', 'Shop', [{ ...item, index: 7 }]);
    expect(gtag).toHaveBeenCalledWith(
      'event',
      'view_item_list',
      expect.objectContaining({
        items: [expect.objectContaining({ item_id: sku, index: 7, price: 990.125 })],
      }),
    );
  });

  it('tracks confirmed positive Cart delta once per receipt and accepts a later receipt', () => {
    consent('GRANTED', 'GRANTED');
    const intent = { command: { kind: 'add', variantId: sku, quantity: '2' } } as CartIntent;
    const view = {
      version: 3,
      currency: 'BDT',
      outcome: {
        receiptId,
        committedVersion: '3',
        replayed: false,
        changes: [{ lineId: 'line', variantId: sku, previousQuantity: '1', quantity: '3' }],
      },
      lines: [
        {
          id: 'line',
          variantId: sku,
          productTitle: 'Linen Shirt',
          unitPrice: '990.1250',
          availability: 'AVAILABLE',
        },
      ],
    } as unknown as CartView;
    measureCartAddition(intent, { ...view, outcome: { ...view.outcome!, replayed: true } });
    measureCartAddition(intent, { ...view, version: 4 });
    expect(fbq).not.toHaveBeenCalled();
    measureCartAddition(intent, view);
    measureCartAddition(intent, view);
    measureCartAddition(intent, { ...view, outcome: { ...view.outcome!, receiptId: 'next' } });
    expect(fbq).toHaveBeenCalledTimes(2);
    expect(fbq).toHaveBeenCalledWith(
      'track',
      'AddToCart',
      expect.objectContaining({ content_ids: [sku], value: 1980.25 }),
      { eventID: receiptId },
    );
  });

  it('tracks the identified Wishlist save and eligible draft without fabricated prices', () => {
    consent('GRANTED', 'GRANTED');
    const draft = {
      id: 'draft',
      implementationVersion: 2,
      revision: '1',
      ownerKind: 'GUEST',
      status: 'ACTIVE',
      expiresAt: '2026-12-01T00:00:00Z',
      currency: 'BDT',
      source: { kind: 'BUY_NOW' },
      sourceReviewRequired: false,
      purchaseAvailable: false,
      lines: [{ id: 'line', variantId: sku, quantity: '2', sourceCartLineId: null }],
    } satisfies CheckoutDraftDto;
    measureWishlistAddition(null, 'Unidentified family');
    measureCheckoutInitiation({ ...draft, sourceReviewRequired: true });
    expect(fbq).not.toHaveBeenCalled();

    measureWishlistAddition(sku, 'Linen Shirt');
    measureCheckoutInitiation(draft);
    expect(gtag).toHaveBeenCalledWith('event', 'begin_checkout', {
      currency: 'BDT',
      items: [{ item_id: sku, index: 0, quantity: 2 }],
    });
    expect(fbq.mock.calls.map((call) => call[1])).toEqual(['AddToWishlist', 'InitiateCheckout']);
    expect(fbq.mock.calls.every((call) => !('value' in call[2]))).toBe(true);
  });

  it('skips private routes and missing provider configuration', () => {
    consent('GRANTED', 'GRANTED');
    trackPageView('/orders/track', 'private');
    vi.stubEnv('NEXT_PUBLIC_GA4_MEASUREMENT_ID', '');
    vi.stubEnv('NEXT_PUBLIC_META_PIXEL_ID', '');
    dispatchCanonicalCommerceEvent({
      type: 'SEARCH_PERFORMED',
      eventId: 'search',
      sessionId: 'session',
      occurredAt: '',
    });
    expect(gtag).not.toHaveBeenCalled();
    expect(fbq).not.toHaveBeenCalled();
  });
});
