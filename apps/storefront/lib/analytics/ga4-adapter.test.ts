import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import {
  dispatchGa4Event,
  initGa4,
  sendGa4AddToCart,
  sendGa4AddToWishlist,
  sendGa4BeginCheckout,
  sendGa4PageView,
  sendGa4Search,
  sendGa4SelectItem,
  sendGa4ViewItem,
  sendGa4ViewItemList,
} from './adapters/ga4-adapter';
import type {
  CanonicalCartEvent,
  CanonicalCheckoutEvent,
  CanonicalPageViewEvent,
  CanonicalProductListViewEvent,
  CanonicalProductSelectEvent,
  CanonicalProductViewEvent,
  CanonicalSearchEvent,
  CanonicalWishlistEvent,
} from './types';

describe('GA4 Measurement Adapter', () => {
  let mockGtag: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockGtag = vi.fn();
    vi.stubGlobal('window', {
      dataLayer: [],
      gtag: mockGtag,
      __maevelle_ga4_loaded: false,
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

  describe('initGa4', () => {
    it('initializes gtag with send_page_view: false and injects script tag', () => {
      initGa4('G-TEST12345');
      expect(mockGtag).toHaveBeenCalledWith('js', expect.any(Date));
      expect(mockGtag).toHaveBeenCalledWith('config', 'G-TEST12345', {
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
      });
      expect(document.createElement).toHaveBeenCalledWith('script');
      expect(document.head.appendChild).toHaveBeenCalled();
      expect(window.__maevelle_ga4_loaded).toBe(true);
    });

    it('is idempotent and does not inject script twice', () => {
      initGa4('G-TEST12345');
      initGa4('G-TEST12345');
      expect(document.createElement).toHaveBeenCalledTimes(1);
    });
  });

  describe('Events', () => {
    it('sends view_item_list with BDT currency and bounded items', () => {
      const event: CanonicalProductListViewEvent = {
        type: 'PRODUCT_LIST_VIEWED',
        eventId: 'evt-list-1',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        listId: 'shop-all',
        listName: 'Shop All Products',
        items: [
          {
            itemId: 'sku-1',
            itemName: 'Linen Dress',
            price: 2450,
            currency: 'BDT',
            index: 1,
          },
        ],
      };

      sendGa4ViewItemList(event);
      expect(mockGtag).toHaveBeenCalledWith('event', 'view_item_list', {
        item_list_id: 'shop-all',
        item_list_name: 'Shop All Products',
        items: [
          {
            item_id: 'sku-1',
            item_name: 'Linen Dress',
            price: 2450,
            index: 1,
          },
        ],
      });
    });

    it('sends select_item with item position', () => {
      const event: CanonicalProductSelectEvent = {
        type: 'PRODUCT_SELECTED',
        eventId: 'evt-select-1',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        listId: 'category-clothing',
        listName: 'Clothing',
        position: 4,
        item: {
          itemId: 'sku-2',
          itemName: 'Silk Scarf',
          price: 990,
          currency: 'BDT',
        },
      };

      sendGa4SelectItem(event);
      expect(mockGtag).toHaveBeenCalledWith('event', 'select_item', {
        item_list_id: 'category-clothing',
        item_list_name: 'Clothing',
        items: [
          {
            item_id: 'sku-2',
            item_name: 'Silk Scarf',
            price: 990,
            index: 4,
          },
        ],
      });
    });

    it('sends view_item with BDT currency and variant details', () => {
      const event: CanonicalProductViewEvent = {
        type: 'PRODUCT_VIEWED',
        eventId: 'evt-view-1',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        item: {
          itemId: 'sku-3',
          itemName: 'Embroidered Kurti',
          itemVariant: 'Colour: Teal / Size: M',
          price: 3200,
          currency: 'BDT',
          quantity: 1,
          itemCategory: 'Kurtis',
        },
      };

      sendGa4ViewItem(event);
      expect(mockGtag).toHaveBeenCalledWith('event', 'view_item', {
        currency: 'BDT',
        value: 3200,
        items: [
          {
            item_id: 'sku-3',
            item_name: 'Embroidered Kurti',
            item_variant: 'Colour: Teal / Size: M',
            price: 3200,
            quantity: 1,
            item_category: 'Kurtis',
          },
        ],
      });
    });

    it('sends search outcome metadata', () => {
      const event: CanonicalSearchEvent = {
        type: 'SEARCH_PERFORMED',
        eventId: 'evt-search-1',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        resultCount: 0,
      };

      sendGa4Search(event);
      expect(mockGtag).toHaveBeenCalledWith('event', 'catalog_search', {
        search_results_count: 0,
        zero_results: true,
      });
    });

    it('sends add_to_wishlist with currency BDT', () => {
      const event: CanonicalWishlistEvent = {
        type: 'ADD_TO_WISHLIST',
        eventId: 'evt-wishlist-1',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        item: {
          itemId: 'sku-4',
          itemName: 'Leather Sandal',
          price: 1800,
          currency: 'BDT',
        },
      };

      sendGa4AddToWishlist(event);
      expect(mockGtag).toHaveBeenCalledWith('event', 'add_to_wishlist', {
        currency: 'BDT',
        value: 1800,
        items: [
          {
            item_id: 'sku-4',
            item_name: 'Leather Sandal',
            price: 1800,
            quantity: 1,
          },
        ],
      });
    });

    it('sends add_to_cart with accurate multiplied value and quantity', () => {
      const event: CanonicalCartEvent = {
        type: 'ADD_TO_CART',
        eventId: 'evt-cart-1',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        quantity: 3,
        item: {
          itemId: 'sku-5',
          itemName: 'Printed Dupatta',
          price: 650,
          currency: 'BDT',
        },
      };

      sendGa4AddToCart(event);
      expect(mockGtag).toHaveBeenCalledWith('event', 'add_to_cart', {
        currency: 'BDT',
        value: 1950,
        items: [
          {
            item_id: 'sku-5',
            item_name: 'Printed Dupatta',
            price: 650,
            quantity: 3,
          },
        ],
      });
    });

    it('sends begin_checkout with total value and items', () => {
      const event: CanonicalCheckoutEvent = {
        type: 'BEGIN_CHECKOUT',
        eventId: 'evt-checkout-1',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        totalValue: 5000,
        currency: 'BDT',
        items: [
          {
            itemId: 'sku-1',
            itemName: 'Linen Dress',
            price: 2450,
            currency: 'BDT',
            quantity: 1,
          },
          {
            itemId: 'sku-2',
            itemName: 'Silk Scarf',
            price: 2550,
            currency: 'BDT',
            quantity: 1,
          },
        ],
      };

      sendGa4BeginCheckout(event);
      expect(mockGtag).toHaveBeenCalledWith('event', 'begin_checkout', {
        currency: 'BDT',
        value: 5000,
        items: [
          {
            item_id: 'sku-1',
            item_name: 'Linen Dress',
            price: 2450,
            quantity: 1,
            index: 0,
          },
          {
            item_id: 'sku-2',
            item_name: 'Silk Scarf',
            price: 2550,
            quantity: 1,
            index: 1,
          },
        ],
      });
    });

    it('sends page_view with route paths', () => {
      const event: CanonicalPageViewEvent = {
        type: 'PAGE_VIEW',
        eventId: 'evt-page-1',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        pagePath: '/shop',
        pageTitle: 'Shop | Maevelle',
        pageLocation: 'https://maevelle.com/shop',
      };

      sendGa4PageView(event);
      expect(mockGtag).toHaveBeenCalledWith('event', 'page_view', {
        page_location: 'https://maevelle.com/shop',
        page_title: 'Shop | Maevelle',
        page_path: '/shop',
      });
    });

    it('routes through generic dispatchGa4Event cleanly', () => {
      const event: CanonicalSearchEvent = {
        type: 'SEARCH_PERFORMED',
        eventId: 'evt-search-2',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        resultCount: 2,
      };

      dispatchGa4Event(event);
      expect(mockGtag).toHaveBeenCalledWith('event', 'catalog_search', {
        search_results_count: 2,
        zero_results: false,
      });
    });
  });
});
