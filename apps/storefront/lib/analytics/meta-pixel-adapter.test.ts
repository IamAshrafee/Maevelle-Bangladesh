import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import {
  dispatchMetaEvent,
  initMetaPixel,
  sendMetaAddToCart,
  sendMetaAddToWishlist,
  sendMetaInitiateCheckout,
  sendMetaPageView,
  sendMetaPurchaseForbidden,

  sendMetaViewContent,
} from './adapters/meta-pixel-adapter';
import type {
  CanonicalCartEvent,
  CanonicalCheckoutEvent,
  CanonicalPageViewEvent,
  CanonicalProductViewEvent,
  CanonicalSearchEvent,
  CanonicalWishlistEvent,
} from './types';

describe('Meta Pixel Measurement Adapter', () => {
  let mockFbq: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFbq = vi.fn();
    vi.stubGlobal('window', {
      fbq: mockFbq,
      __maevelle_meta_loaded: false,
    });
    vi.stubGlobal('document', {
      createElement: vi.fn().mockReturnValue({
        setAttribute: vi.fn(),
      }),
      head: {
        appendChild: vi.fn(),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('initMetaPixel', () => {
    it('initializes fbq with pixelId and injects script tag', () => {
      initMetaPixel('123456789012345');
      expect(mockFbq).toHaveBeenCalledWith('init', '123456789012345');
      expect(document.createElement).toHaveBeenCalledWith('script');
      expect(document.head.appendChild).toHaveBeenCalled();
      expect(window.__maevelle_meta_loaded).toBe(true);
    });

    it('is idempotent and does not inject script twice', () => {
      initMetaPixel('123456789012345');
      initMetaPixel('123456789012345');
      expect(document.createElement).toHaveBeenCalledTimes(1);
    });
  });

  describe('Events & CAPI Deduplication eventID', () => {
    it('sends PageView with matching eventID for future CAPI deduplication', () => {
      const event: CanonicalPageViewEvent = {
        type: 'PAGE_VIEW',
        eventId: 'capi-dedup-uuid-1',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        pagePath: '/products/silk-scarf',
        pageTitle: 'Silk Scarf',
        pageLocation: 'https://maevelle.com/products/silk-scarf',
      };

      sendMetaPageView(event);
      expect(mockFbq).toHaveBeenCalledWith(
        'track',
        'PageView',
        {},
        { eventID: 'capi-dedup-uuid-1' },
      );
    });

    it('sends ViewContent with content_ids, content_type: product, and eventID', () => {
      const event: CanonicalProductViewEvent = {
        type: 'PRODUCT_VIEWED',
        eventId: 'capi-dedup-uuid-2',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        item: {
          itemId: 'sku-meta-100',
          itemName: 'Banarasi Saree',
          price: 12500,
          currency: 'BDT',
          itemCategory: 'Sarees',
        },
      };

      sendMetaViewContent(event);
      expect(mockFbq).toHaveBeenCalledWith(
        'track',
        'ViewContent',
        {
          content_ids: ['sku-meta-100'],
          content_name: 'Banarasi Saree',
          content_type: 'product',
          content_category: 'Sarees',
          currency: 'BDT',
          value: 12500,
        },
        { eventID: 'capi-dedup-uuid-2' },
      );
    });

    it('omits Search to avoid leaking the current document URL', () => {
      const event: CanonicalSearchEvent = {
        type: 'SEARCH_PERFORMED',
        eventId: 'capi-dedup-uuid-3',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
      };

      dispatchMetaEvent(event);
      expect(mockFbq).not.toHaveBeenCalled();
    });

    it('sends AddToWishlist with content_ids and eventID', () => {
      const event: CanonicalWishlistEvent = {
        type: 'ADD_TO_WISHLIST',
        eventId: 'capi-dedup-uuid-4',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        item: {
          itemId: 'sku-meta-200',
          itemName: 'Formal Blazer',
          price: 4900,
          currency: 'BDT',
        },
      };

      sendMetaAddToWishlist(event);
      expect(mockFbq).toHaveBeenCalledWith(
        'track',
        'AddToWishlist',
        {
          content_ids: ['sku-meta-200'],
          content_name: 'Formal Blazer',
          content_type: 'product',
          currency: 'BDT',
          value: 4900,
        },
        { eventID: 'capi-dedup-uuid-4' },
      );
    });

    it('sends AddToCart with content_ids, multiplied value, and eventID', () => {
      const event: CanonicalCartEvent = {
        type: 'ADD_TO_CART',
        eventId: 'capi-dedup-uuid-5',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        quantity: 2,
        item: {
          itemId: 'sku-meta-300',
          itemName: 'Cotton T-Shirt',
          price: 750,
          currency: 'BDT',
        },
      };

      sendMetaAddToCart(event);
      expect(mockFbq).toHaveBeenCalledWith(
        'track',
        'AddToCart',
        {
          content_ids: ['sku-meta-300'],
          content_name: 'Cotton T-Shirt',
          content_type: 'product',
          currency: 'BDT',
          value: 1500,
        },
        { eventID: 'capi-dedup-uuid-5' },
      );
    });

    it('sends InitiateCheckout with content_ids, total items, and eventID', () => {
      const event: CanonicalCheckoutEvent = {
        type: 'BEGIN_CHECKOUT',
        eventId: 'capi-dedup-uuid-6',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        totalValue: 3000,
        currency: 'BDT',
        items: [
          {
            itemId: 'sku-meta-300',
            itemName: 'Cotton T-Shirt',
            price: 750,
            currency: 'BDT',
            quantity: 2,
          },
          {
            itemId: 'sku-meta-400',
            itemName: 'Linen Shorts',
            price: 1500,
            currency: 'BDT',
            quantity: 1,
          },
        ],
      };

      sendMetaInitiateCheckout(event);
      expect(mockFbq).toHaveBeenCalledWith(
        'track',
        'InitiateCheckout',
        {
          content_ids: ['sku-meta-300', 'sku-meta-400'],
          content_type: 'product',
          currency: 'BDT',
          value: 3000,
          num_items: 3,
        },
        { eventID: 'capi-dedup-uuid-6' },
      );
    });
  });

  describe('CRITICAL: Purchase Event Prohibition', () => {
    it('strictly forbids browser-side Meta Purchase events', () => {
      const result = sendMetaPurchaseForbidden();
      expect(result).toBe(false);
      expect(mockFbq).not.toHaveBeenCalledWith('track', 'Purchase', expect.anything());
    });
  });

  describe('Generic dispatchMetaEvent', () => {
    it('dispatches supported events and ignores non-Meta events without throwing', () => {
      const event: CanonicalProductViewEvent = {
        type: 'PRODUCT_VIEWED',
        eventId: 'capi-dedup-uuid-7',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        item: {
          itemId: 'sku-meta-500',
          itemName: 'Silk Kimono',
          price: 6800,
          currency: 'BDT',
        },
      };

      dispatchMetaEvent(event);
      expect(mockFbq).toHaveBeenCalledWith(
        'track',
        'ViewContent',
        expect.objectContaining({ content_name: 'Silk Kimono' }),
        { eventID: 'capi-dedup-uuid-7' },
      );
    });
  });
});
