/**
 * Maevelle Bangladesh Storefront Meta Pixel Measurement Adapter
 *
 * Implements Meta Pixel browser measurement using standard events.
 * Loaded dynamically and executed ONLY when marketing consent is granted and
 * NEXT_PUBLIC_META_PIXEL_ID is valid.
 *
 * Invariants:
 * 1. CAPI correlation: Meta receives { eventID: event.eventId }. A future server
 *    integration must pair it with the same standard event name and dataset.
 * 2. Item identity: content_ids carries the sellable variant UUID. Catalog feed
 *    matching requires verification against the actual feed IDs.
 * 3. NO PURCHASE TRACKING: Browser Purchase events are STRICTLY FORBIDDEN in this phase.
 *    Maevelle uses COD and manual-payment workflows; payment qualification is server-authoritative
 *    and order submission does not constitute completed purchase.
 */

import { loadProviderScript } from '../provider-script';
import type {
  CanonicalCartEvent,
  CanonicalCheckoutEvent,
  CanonicalCommerceEvent,
  CanonicalPageViewEvent,
  CanonicalProductViewEvent,
  CanonicalWishlistEvent,
} from '../types';

declare global {
  interface Window {
    __maevelle_meta_loaded?: boolean;
    _fbq?: unknown;
  }
}

export function initMetaPixel(pixelId: string): void {
  if (typeof window === 'undefined' || window.__maevelle_meta_loaded) return;

  // Standard official Meta Pixel queue loader
  if (!window.fbq) {
    const fbq = function (...args: unknown[]) {
      const fbqObj = fbq as unknown as {
        callMethod?: (...a: unknown[]) => void;
        queue?: unknown[];
      };
      if (fbqObj.callMethod) {
        fbqObj.callMethod(...args);
      } else {
        fbqObj.queue = fbqObj.queue || [];
        fbqObj.queue.push(args);
      }
    };
    (fbq as unknown as { push?: typeof fbq }).push = fbq;
    (fbq as unknown as { loaded?: boolean }).loaded = true;
    (fbq as unknown as { version?: string }).version = '2.0';
    (fbq as unknown as { queue?: unknown[] }).queue = [];
    window.fbq = fbq;
    window._fbq = fbq;
  }

  window.fbq('consent', 'revoke');
  window.fbq('set', 'autoConfig', false, pixelId);
  window.fbq('init', pixelId);
  loadProviderScript('meta-pixel', 'https://connect.facebook.net/en_US/fbevents.js');

  window.__maevelle_meta_loaded = true;
}

function safeFbq(...args: unknown[]): void {
  try {
    if (typeof window !== 'undefined' && window.fbq) {
      window.fbq(...args);
    }
  } catch {
    /* Analytics failure must never interrupt the shopper experience */
  }
}

export function sendMetaPageView(event: CanonicalPageViewEvent): void {
  safeFbq('track', 'PageView', {}, { eventID: event.eventId });
}

export function sendMetaViewContent(event: CanonicalProductViewEvent): void {
  safeFbq(
    'track',
    'ViewContent',
    {
      content_ids: [event.item.itemId],
      ...(event.item.itemName ? { content_name: event.item.itemName } : {}),
      content_type: 'product',
      ...(event.item.itemCategory ? { content_category: event.item.itemCategory } : {}),
      currency: 'BDT',
      ...(event.item.price !== undefined ? { value: event.item.price } : {}),
    },
    { eventID: event.eventId },
  );
}

export function sendMetaAddToWishlist(event: CanonicalWishlistEvent): void {
  safeFbq(
    'track',
    'AddToWishlist',
    {
      content_ids: [event.item.itemId],
      ...(event.item.itemName ? { content_name: event.item.itemName } : {}),
      content_type: 'product',
      currency: 'BDT',
      ...(event.item.price !== undefined ? { value: event.item.price } : {}),
    },
    { eventID: event.eventId },
  );
}

export function sendMetaAddToCart(event: CanonicalCartEvent): void {
  const value =
    event.item.price !== undefined
      ? Math.round(event.item.price * event.quantity * 100) / 100
      : undefined;

  safeFbq(
    'track',
    'AddToCart',
    {
      content_ids: [event.item.itemId],
      ...(event.item.itemName ? { content_name: event.item.itemName } : {}),
      content_type: 'product',
      currency: 'BDT',
      ...(value !== undefined ? { value } : {}),
    },
    { eventID: event.eventId },
  );
}

export function sendMetaInitiateCheckout(event: CanonicalCheckoutEvent): void {
  const contentIds = event.items.slice(0, 50).map((it) => it.itemId);
  const numItems = event.items.reduce((acc, it) => acc + (it.quantity ?? 1), 0);

  safeFbq(
    'track',
    'InitiateCheckout',
    {
      content_ids: contentIds,
      content_type: 'product',
      currency: 'BDT',
      ...(event.totalValue !== undefined ? { value: event.totalValue } : {}),
      num_items: numItems,
    },
    { eventID: event.eventId },
  );
}

/**
 * STRICT SAFETY ENFORCEMENT:
 * Browser-side Purchase events are forbidden in Maevelle Bangladesh.
 * Maevelle orders use Cash on Delivery (COD) and manual wallet verification.
 * Emitting Purchase on order creation or checkout submission leads to fraudulent
 * conversion attribution and corrupted ROAS.
 */
export function sendMetaPurchaseForbidden(): false {
  if (process.env.NODE_ENV !== 'production') {
    console.warn(
      '[Maevelle Analytics] Browser Meta Purchase event is strictly disabled. Payment qualification is server-authoritative.',
    );
  }
  return false;
}

export function dispatchMetaEvent(event: CanonicalCommerceEvent): void {
  try {
    switch (event.type) {
      case 'PAGE_VIEW':
        sendMetaPageView(event);
        break;
      case 'PRODUCT_VIEWED':
        sendMetaViewContent(event);
        break;
      case 'SEARCH_PERFORMED':
        // Pixel SDKs can collect the document URL, so search stays Google-only.
        break;
      case 'ADD_TO_WISHLIST':
        sendMetaAddToWishlist(event);
        break;
      case 'ADD_TO_CART':
        sendMetaAddToCart(event);
        break;
      case 'BEGIN_CHECKOUT':
        sendMetaInitiateCheckout(event);
        break;
      case 'PRODUCT_LIST_VIEWED':
      case 'PRODUCT_SELECTED':
        // Meta standard events do not have direct list impression equivalents;
        // handled via custom events or omitted to protect payload bounds.
        break;
    }
  } catch {
    /* Suppress provider errors */
  }
}
