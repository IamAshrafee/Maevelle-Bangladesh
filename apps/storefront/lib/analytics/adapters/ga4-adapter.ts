/**
 * Maevelle Bangladesh Storefront GA4 Measurement Adapter
 *
 * Implements standard Google Analytics 4 ecommerce event tracking using gtag.js.
 * Loaded dynamically and executed ONLY when analytics consent is granted and
 * NEXT_PUBLIC_GA4_MEASUREMENT_ID is valid.
 *
 * Invariant:
 * - Direct GA4 is skipped when GTM is configured (GTM manages tags).
 * - Automatic pageview emission on script load is disabled (send_page_view: false)
 *   to avoid duplicate pageviews in Next.js App Router.
 * - All monetary values use 'BDT' and verified numeric prices.
 */

import { loadProviderScript } from '../provider-script';
import { initGoogleConsentModeDefaults } from '../consent-bridge';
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
    __maevelle_ga4_loaded?: boolean;
  }
}

export function initGa4(measurementId: string): void {
  if (typeof window === 'undefined' || window.__maevelle_ga4_loaded) return;

  if (!window.gtag) initGoogleConsentModeDefaults();

  // Record initialization timestamp
  window.gtag?.('js', new Date());

  // Configure GA4 with manual pageview control and beacon transport for reliability
  window.gtag?.('config', measurementId, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });

  // Inject gtag.js script asynchronously
  loadProviderScript(
    'ga4',
    `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`,
  );

  window.__maevelle_ga4_loaded = true;
}

function safeGtag(...args: unknown[]): void {
  try {
    if (typeof window !== 'undefined' && window.gtag) {
      window.gtag(...args);
    }
  } catch {
    /* Analytics failure must never interrupt the shopper experience */
  }
}

export function sendGa4ViewItemList(event: CanonicalProductListViewEvent): void {
  const items = event.items.slice(0, 50).map((it, idx) => ({
    item_id: it.itemId,
    ...(it.itemName ? { item_name: it.itemName } : {}),
    ...(it.itemVariant ? { item_variant: it.itemVariant } : {}),
    ...(it.price !== undefined ? { price: it.price } : {}),
    ...(it.itemCategory ? { item_category: it.itemCategory } : {}),
    index: it.index ?? idx,
  }));

  safeGtag('event', 'view_item_list', {
    item_list_id: event.listId,
    item_list_name: event.listName,
    items,
  });
}

export function sendGa4SelectItem(event: CanonicalProductSelectEvent): void {
  safeGtag('event', 'select_item', {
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

export function sendGa4ViewItem(event: CanonicalProductViewEvent): void {
  safeGtag('event', 'view_item', {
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

export function sendGa4Search(event: CanonicalSearchEvent): void {
  safeGtag('event', 'catalog_search', {
    ...(event.resultCount !== undefined
      ? {
          search_results_count: event.resultCount,
          zero_results: event.resultCount === 0,
        }
      : {}),
  });
}

export function sendGa4AddToWishlist(event: CanonicalWishlistEvent): void {
  safeGtag('event', 'add_to_wishlist', {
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

export function sendGa4AddToCart(event: CanonicalCartEvent): void {
  const value =
    event.item.price !== undefined
      ? Math.round(event.item.price * event.quantity * 100) / 100
      : undefined;

  safeGtag('event', 'add_to_cart', {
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

export function sendGa4BeginCheckout(event: CanonicalCheckoutEvent): void {
  const items = event.items.slice(0, 50).map((it, idx) => ({
    item_id: it.itemId,
    ...(it.itemName ? { item_name: it.itemName } : {}),
    ...(it.itemVariant ? { item_variant: it.itemVariant } : {}),
    ...(it.price !== undefined ? { price: it.price } : {}),
    quantity: it.quantity ?? 1,
    index: it.index ?? idx,
  }));

  safeGtag('event', 'begin_checkout', {
    currency: 'BDT',
    ...(event.totalValue !== undefined ? { value: event.totalValue } : {}),
    items,
  });
}

export function sendGa4PageView(event: CanonicalPageViewEvent): void {
  safeGtag('event', 'page_view', {
    page_location: event.pageLocation,
    page_title: event.pageTitle,
    page_path: event.pagePath,
  });
}

export function dispatchGa4Event(event: CanonicalCommerceEvent): void {
  try {
    switch (event.type) {
      case 'PRODUCT_LIST_VIEWED':
        sendGa4ViewItemList(event);
        break;
      case 'PRODUCT_SELECTED':
        sendGa4SelectItem(event);
        break;
      case 'PRODUCT_VIEWED':
        sendGa4ViewItem(event);
        break;
      case 'SEARCH_PERFORMED':
        sendGa4Search(event);
        break;
      case 'ADD_TO_WISHLIST':
        sendGa4AddToWishlist(event);
        break;
      case 'ADD_TO_CART':
        sendGa4AddToCart(event);
        break;
      case 'BEGIN_CHECKOUT':
        sendGa4BeginCheckout(event);
        break;
      case 'PAGE_VIEW':
        sendGa4PageView(event);
        break;
    }
  } catch {
    /* Suppress provider errors */
  }
}
