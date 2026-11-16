/**
 * Maevelle Bangladesh Storefront Analytics & Measurement Domain Types
 *
 * Defines provider-neutral canonical event contracts, normalized commerce item schemas,
 * for customer journey measurement.
 */

export interface MeasurementItemInput {
  readonly skuId: string;
  readonly itemName?: string;
  readonly variantName?: string;
  readonly price?: string | number;
  readonly currency?: string;
  readonly quantity?: number;
  readonly category?: string;
  readonly index?: number;
}

export interface NormalizedCommerceItem {
  readonly itemId: string;
  readonly itemName?: string;
  readonly itemVariant?: string;
  readonly price?: number;
  readonly currency: 'BDT';
  readonly quantity?: number;
  readonly itemCategory?: string;
  readonly index?: number;
}

export interface CanonicalBaseEvent {
  readonly eventId: string;
  readonly occurredAt: string;
  readonly sessionId: string;
}

export interface CanonicalProductViewEvent extends CanonicalBaseEvent {
  readonly type: 'PRODUCT_VIEWED';
  readonly item: NormalizedCommerceItem;
}

export interface CanonicalProductListViewEvent extends CanonicalBaseEvent {
  readonly type: 'PRODUCT_LIST_VIEWED';
  readonly listId: string;
  readonly listName: string;
  readonly items: readonly NormalizedCommerceItem[];
}

export interface CanonicalProductSelectEvent extends CanonicalBaseEvent {
  readonly type: 'PRODUCT_SELECTED';
  readonly item: NormalizedCommerceItem;
  readonly listId: string;
  readonly listName?: string;
  readonly position?: number;
}

export interface CanonicalSearchEvent extends CanonicalBaseEvent {
  readonly type: 'SEARCH_PERFORMED';
  readonly resultCount?: number;
}

export interface CanonicalWishlistEvent extends CanonicalBaseEvent {
  readonly type: 'ADD_TO_WISHLIST';
  readonly item: NormalizedCommerceItem;
}

export interface CanonicalCartEvent extends CanonicalBaseEvent {
  readonly type: 'ADD_TO_CART';
  readonly item: NormalizedCommerceItem;
  readonly cartId?: string;
  readonly quantity: number;
}

export interface CanonicalCheckoutEvent extends CanonicalBaseEvent {
  readonly type: 'BEGIN_CHECKOUT';
  readonly cartId?: string;
  readonly items: readonly NormalizedCommerceItem[];
  readonly totalValue?: number;
  readonly currency: 'BDT';
}

export interface CanonicalPageViewEvent extends CanonicalBaseEvent {
  readonly type: 'PAGE_VIEW';
  readonly pagePath: string;
  readonly pageTitle: string;
  readonly pageLocation: string;
}

export type CanonicalCommerceEvent =
  | CanonicalProductViewEvent
  | CanonicalProductListViewEvent
  | CanonicalProductSelectEvent
  | CanonicalSearchEvent
  | CanonicalWishlistEvent
  | CanonicalCartEvent
  | CanonicalCheckoutEvent
  | CanonicalPageViewEvent;

/**
 * Normalizes decimal monetary strings (e.g. "990.0000") into accurate numbers
 * required by GA4 and Meta measurement adapters. Returns undefined if missing or invalid.
 * Never fabricates default values or uses comparison prices.
 */
export function parseMonetaryAmount(amount?: string | number | null): number | undefined {
  if (amount === undefined || amount === null) return undefined;
  if (typeof amount === 'string' && !/^\d+(?:\.\d+)?$/u.test(amount)) return undefined;
  const value = Number(amount);
  return Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER
    ? value
    : undefined;
}

/**
 * Converts a first-party CommerceItemDto to a NormalizedCommerceItem.
 */
export function normalizeCommerceItem(
  item: MeasurementItemInput,
  index?: number,
): NormalizedCommerceItem {
  const price = item.currency === 'BDT' ? parseMonetaryAmount(item.price) : undefined;
  return {
    itemId: item.skuId,
    ...(item.itemName ? { itemName: item.itemName } : {}),
    ...(item.variantName ? { itemVariant: item.variantName } : {}),
    ...(price !== undefined ? { price } : {}),
    currency: 'BDT',
    quantity: item.quantity ?? 1,
    ...(item.category ? { itemCategory: item.category } : {}),
    ...(typeof index === 'number' ? { index } : {}),
  };
}
