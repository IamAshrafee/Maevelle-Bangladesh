import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import {
  dispatchGtmEvent,
  initGtm,
  sendGtmAddToCart,
  sendGtmAddToWishlist,
  sendGtmBeginCheckout,
  sendGtmPageView,
  sendGtmSearch,
  sendGtmSelectItem,
  sendGtmViewItem,
  sendGtmViewItemList,
} from './adapters/gtm-adapter';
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

describe('GTM Measurement Adapter', () => {
  let mockDataLayer: unknown[];

  beforeEach(() => {
    mockDataLayer = [];
    vi.stubGlobal('window', {
      dataLayer: mockDataLayer,
      __maevelle_gtm_loaded: false,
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

  describe('initGtm', () => {
    it('pushes gtm.js to dataLayer and injects container script', () => {
      initGtm('GTM-TEST123');
      expect(mockDataLayer).toContainEqual(
        expect.objectContaining({ event: 'gtm.js' }),
      );
      expect(document.createElement).toHaveBeenCalledWith('script');
      expect(document.head.appendChild).toHaveBeenCalled();
      expect(window.__maevelle_gtm_loaded).toBe(true);
    });

    it('is idempotent and does not inject script twice', () => {
      initGtm('GTM-TEST123');
      initGtm('GTM-TEST123');
      expect(document.createElement).toHaveBeenCalledTimes(1);
    });
  });

  describe('Ecommerce Events and Clearing', () => {
    it('clears previous ecommerce state before pushing view_item_list', () => {
      const event: CanonicalProductListViewEvent = {
        type: 'PRODUCT_LIST_VIEWED',
        eventId: 'evt-gtm-list',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        listId: 'collections-festive',
        listName: 'Festive Collection',
        items: [
          {
            itemId: 'sku-gtm-1',
            itemName: 'Silk Saree',
            price: 5500,
            currency: 'BDT',
          },
        ],
      };

      sendGtmViewItemList(event);
      expect(mockDataLayer).toContainEqual({ ecommerce: null });
      expect(mockDataLayer).toContainEqual({
        event: 'view_item_list',
        ecommerce: {
          item_list_id: 'collections-festive',
          item_list_name: 'Festive Collection',
          items: [
            {
              item_id: 'sku-gtm-1',
              item_name: 'Silk Saree',
              price: 5500,
              index: 0,
            },
          ],
        },
      });
    });

    it('clears and pushes select_item event', () => {
      const event: CanonicalProductSelectEvent = {
        type: 'PRODUCT_SELECTED',
        eventId: 'evt-gtm-select',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        listId: 'new-arrivals',
        listName: 'New Arrivals',
        position: 2,
        item: {
          itemId: 'sku-gtm-2',
          itemName: 'Chiffon Scarf',
          price: 1200,
          currency: 'BDT',
        },
      };

      sendGtmSelectItem(event);
      expect(mockDataLayer).toContainEqual({ ecommerce: null });
      expect(mockDataLayer).toContainEqual({
        event: 'select_item',
        ecommerce: {
          item_list_id: 'new-arrivals',
          item_list_name: 'New Arrivals',
          items: [
            {
              item_id: 'sku-gtm-2',
              item_name: 'Chiffon Scarf',
              price: 1200,
              index: 2,
            },
          ],
        },
      });
    });

    it('clears and pushes view_item event', () => {
      const event: CanonicalProductViewEvent = {
        type: 'PRODUCT_VIEWED',
        eventId: 'evt-gtm-view',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        item: {
          itemId: 'sku-gtm-3',
          itemName: 'Velvet Shawl',
          price: 4200,
          currency: 'BDT',
          itemCategory: 'Shawls',
        },
      };

      sendGtmViewItem(event);
      expect(mockDataLayer).toContainEqual({ ecommerce: null });
      expect(mockDataLayer).toContainEqual({
        event: 'view_item',
        ecommerce: {
          currency: 'BDT',
          value: 4200,
          items: [
            {
              item_id: 'sku-gtm-3',
              item_name: 'Velvet Shawl',
              price: 4200,
              quantity: 1,
              item_category: 'Shawls',
            },
          ],
        },
      });
    });

    it('clears and pushes add_to_cart event', () => {
      const event: CanonicalCartEvent = {
        type: 'ADD_TO_CART',
        eventId: 'evt-gtm-cart',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        quantity: 2,
        item: {
          itemId: 'sku-gtm-4',
          itemName: 'Linen Tunic',
          price: 1500,
          currency: 'BDT',
        },
      };

      sendGtmAddToCart(event);
      expect(mockDataLayer).toContainEqual({ ecommerce: null });
      expect(mockDataLayer).toContainEqual({
        event: 'add_to_cart',
        ecommerce: {
          currency: 'BDT',
          value: 3000,
          items: [
            {
              item_id: 'sku-gtm-4',
              item_name: 'Linen Tunic',
              price: 1500,
              quantity: 2,
            },
          ],
        },
      });
    });

    it('clears and pushes add_to_wishlist event', () => {
      const event: CanonicalWishlistEvent = {
        type: 'ADD_TO_WISHLIST',
        eventId: 'evt-gtm-wishlist',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        item: {
          itemId: 'sku-gtm-5',
          itemName: 'Silver Earrings',
          price: 850,
          currency: 'BDT',
        },
      };

      sendGtmAddToWishlist(event);
      expect(mockDataLayer).toContainEqual({ ecommerce: null });
      expect(mockDataLayer).toContainEqual({
        event: 'add_to_wishlist',
        ecommerce: {
          currency: 'BDT',
          value: 850,
          items: [
            {
              item_id: 'sku-gtm-5',
              item_name: 'Silver Earrings',
              price: 850,
              quantity: 1,
            },
          ],
        },
      });
    });

    it('clears and pushes begin_checkout event', () => {
      const event: CanonicalCheckoutEvent = {
        type: 'BEGIN_CHECKOUT',
        eventId: 'evt-gtm-checkout',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        totalValue: 7000,
        currency: 'BDT',
        items: [
          {
            itemId: 'sku-gtm-1',
            itemName: 'Silk Saree',
            price: 5500,
            currency: 'BDT',
            quantity: 1,
          },
          {
            itemId: 'sku-gtm-4',
            itemName: 'Linen Tunic',
            price: 1500,
            currency: 'BDT',
            quantity: 1,
          },
        ],
      };

      sendGtmBeginCheckout(event);
      expect(mockDataLayer).toContainEqual({ ecommerce: null });
      expect(mockDataLayer).toContainEqual({
        event: 'begin_checkout',
        ecommerce: {
          currency: 'BDT',
          value: 7000,
          items: [
            {
              item_id: 'sku-gtm-1',
              item_name: 'Silk Saree',
              price: 5500,
              quantity: 1,
              index: 0,
            },
            {
              item_id: 'sku-gtm-4',
              item_name: 'Linen Tunic',
              price: 1500,
              quantity: 1,
              index: 1,
            },
          ],
        },
      });
    });

    it('pushes custom search event to dataLayer', () => {
      const event: CanonicalSearchEvent = {
        type: 'SEARCH_PERFORMED',
        eventId: 'evt-gtm-search',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',

        resultCount: 15,
      };

      sendGtmSearch(event);
      expect(mockDataLayer).toContainEqual({
        event: 'catalog_search',
        zero_results: false,
        search_results_count: 15,
      });
    });

    it('pushes page_view to dataLayer', () => {
      const event: CanonicalPageViewEvent = {
        type: 'PAGE_VIEW',
        eventId: 'evt-gtm-page',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        pagePath: '/collections',
        pageTitle: 'Collections | Maevelle',
        pageLocation: 'https://maevelle.com/collections',
      };

      sendGtmPageView(event);
      expect(mockDataLayer).toContainEqual({
        event: 'page_view',
        page_location: 'https://maevelle.com/collections',
        page_title: 'Collections | Maevelle',
        page_path: '/collections',
      });
    });

    it('routes through generic dispatchGtmEvent', () => {
      const event: CanonicalPageViewEvent = {
        type: 'PAGE_VIEW',
        eventId: 'evt-gtm-page-2',
        occurredAt: '2026-11-16T00:00:00Z',
        sessionId: 'session-1',
        pagePath: '/sale',
        pageTitle: 'Sale | Maevelle',
        pageLocation: 'https://maevelle.com/sale',
      };

      dispatchGtmEvent(event);
      expect(mockDataLayer).toContainEqual({
        event: 'page_view',
        page_location: 'https://maevelle.com/sale',
        page_title: 'Sale | Maevelle',
        page_path: '/sale',
      });
    });
  });
});
