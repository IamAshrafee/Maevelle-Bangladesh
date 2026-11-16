/**
 * Maevelle Bangladesh Storefront Google Tag Manager (GTM) Adapter
 *
 * Implements GTM dataLayer integration for enterprise tag management.
 * Injects container script only when analytics consent is granted and
 * NEXT_PUBLIC_GTM_CONTAINER_ID is valid.
 *
 * Invariant:
 * - Following Google recommendations, clears previous ecommerce state with { ecommerce: null }
 *   before pushing a new ecommerce event.
 * - All actions are failure-isolated.
 */

import { loadProviderScript } from '../provider-script';
import type {
  CanonicalCartEvent,
  CanonicalCheckoutEvent,
  CanonicalCommerceEvent,
  CanonicalPageViewEvent,
  CanonicalProductListViewEvent,
  CanonicalProductSelectEvent,
  CanonicalProductViewEvent,
  CanonicalSearchEvent,
  CanonicalWishlistEvent,
} from '../types';

declare global {
  interface Window {
    __maevelle_gtm_loaded?: boolean;
  }
}

export function initGtm(containerId: string, pageContext?: Record<string, string>): void {
  if (typeof window === 'undefined' || window.__maevelle_gtm_loaded) return;

  window.dataLayer = window.dataLayer || [];
  if (pageContext) window.dataLayer.push(pageContext);
  window.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });

  loadProviderScript(
    'gtm',
    `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(containerId)}`,
  );

  window.__maevelle_gtm_loaded = true;
}

function pushDataLayer(payload: Record<string, unknown>): void {
  try {
    if (typeof window !== 'undefined') {
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push(payload);
    }
  } catch {
    /* Safe failure isolation */
  }
}

function pushEcommerceEvent(eventName: string, ecommerceData: Record<string, unknown>): void {
  // Clear the previous ecommerce object to prevent parameter leakage
  pushDataLayer({ ecommerce: null });
  pushDataLayer({
    event: eventName,
    ecommerce: ecommerceData,
  });
}

export function sendGtmViewItemList(event: CanonicalProductListViewEvent): void {
  const items = event.items.slice(0, 50).map((it, idx) => ({
    item_id: it.itemId,
    ...(it.itemName ? { item_name: it.itemName } : {}),
    ...(it.itemVariant ? { item_variant: it.itemVariant } : {}),
    ...(it.price !== undefined ? { price: it.price } : {}),
    ...(it.itemCategory ? { item_category: it.itemCategory } : {}),
    index: it.index ?? idx,
  }));

  pushEcommerceEvent('view_item_list', {
    item_list_id: event.listId,
    item_list_name: event.listName,
    items,
  });
}

export function sendGtmSelectItem(event: CanonicalProductSelectEvent): void {
  pushEcommerceEvent('select_item', {
    item_list_id: event.listId,
    ...(event.listName ? { item_list_name: event.listName } : {}),
    items: [
      {
        item_id: event.item.itemId,
        ...(event.item.itemName ? { item_name: event.item.itemName } : {}),
        ...(event.item.itemVariant ? { item_variant: event.item.itemVariant } : {}),
        ...(event.item.price !== undefined ? { price: event.item.price } : {}),
        ...(event.position !== undefined ? { index: event.position } : {}),
      },
    ],
  });
}

export function sendGtmViewItem(event: CanonicalProductViewEvent): void {
  pushEcommerceEvent('view_item', {
    currency: 'BDT',
    ...(event.item.price !== undefined ? { value: event.item.price } : {}),
    items: [
      {
        item_id: event.item.itemId,
        ...(event.item.itemName ? { item_name: event.item.itemName } : {}),
        ...(event.item.itemVariant ? { item_variant: event.item.itemVariant } : {}),
        ...(event.item.price !== undefined ? { price: event.item.price } : {}),
        quantity: 1,
        ...(event.item.itemCategory ? { item_category: event.item.itemCategory } : {}),
      },
    ],
  });
}

export function sendGtmSearch(event: CanonicalSearchEvent): void {
  pushDataLayer({
    event: 'catalog_search',
    search_results_count: event.resultCount ?? null,
    zero_results: event.resultCount === undefined ? null : event.resultCount === 0,
  });
}

export function sendGtmAddToWishlist(event: CanonicalWishlistEvent): void {
  pushEcommerceEvent('add_to_wishlist', {
    currency: 'BDT',
    ...(event.item.price !== undefined ? { value: event.item.price } : {}),
    items: [
      {
        item_id: event.item.itemId,
        ...(event.item.itemName ? { item_name: event.item.itemName } : {}),
        ...(event.item.itemVariant ? { item_variant: event.item.itemVariant } : {}),
        ...(event.item.price !== undefined ? { price: event.item.price } : {}),
        quantity: 1,
      },
    ],
  });
}

export function sendGtmAddToCart(event: CanonicalCartEvent): void {
  const value =
    event.item.price !== undefined
      ? Math.round(event.item.price * event.quantity * 100) / 100
      : undefined;

  pushEcommerceEvent('add_to_cart', {
    currency: 'BDT',
    ...(value !== undefined ? { value } : {}),
    items: [
      {
        item_id: event.item.itemId,
        ...(event.item.itemName ? { item_name: event.item.itemName } : {}),
        ...(event.item.itemVariant ? { item_variant: event.item.itemVariant } : {}),
        ...(event.item.price !== undefined ? { price: event.item.price } : {}),
        quantity: event.quantity,
      },
    ],
  });
}

export function sendGtmBeginCheckout(event: CanonicalCheckoutEvent): void {
  const items = event.items.slice(0, 50).map((it, idx) => ({
    item_id: it.itemId,
    ...(it.itemName ? { item_name: it.itemName } : {}),
    ...(it.itemVariant ? { item_variant: it.itemVariant } : {}),
    ...(it.price !== undefined ? { price: it.price } : {}),
    quantity: it.quantity ?? 1,
    index: it.index ?? idx,
  }));

  pushEcommerceEvent('begin_checkout', {
    currency: 'BDT',
    ...(event.totalValue !== undefined ? { value: event.totalValue } : {}),
    items,
  });
}

export function sendGtmPageView(event: CanonicalPageViewEvent): void {
  pushDataLayer({
    event: 'page_view',
    page_location: event.pageLocation,
    page_title: event.pageTitle,
    page_path: event.pagePath,
  });
}

export function dispatchGtmEvent(event: CanonicalCommerceEvent): void {
  try {
    switch (event.type) {
      case 'PRODUCT_LIST_VIEWED':
        sendGtmViewItemList(event);
        break;
      case 'PRODUCT_SELECTED':
        sendGtmSelectItem(event);
        break;
      case 'PRODUCT_VIEWED':
        sendGtmViewItem(event);
        break;
      case 'SEARCH_PERFORMED':
        sendGtmSearch(event);
        break;
      case 'ADD_TO_WISHLIST':
        sendGtmAddToWishlist(event);
        break;
      case 'ADD_TO_CART':
        sendGtmAddToCart(event);
        break;
      case 'BEGIN_CHECKOUT':
        sendGtmBeginCheckout(event);
        break;
      case 'PAGE_VIEW':
        sendGtmPageView(event);
        break;
    }
  } catch {
    /* Suppress provider errors */
  }
}
