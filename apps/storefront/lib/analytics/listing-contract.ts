import type { StorefrontDiscoveryCardDto } from '@maevelle/contracts';
import type { MeasurementItemInput } from './types';

export interface ListingItemSummary extends MeasurementItemInput {
  readonly productId: string;
  readonly index: number;
}

export interface ListingTrackingProps {
  /** ID of the server-rendered list element containing the product cards. */
  readonly gridId: string;
  readonly listId: string;
  readonly listName: string;
  /** Local view identity, changed when pagination, filters, sorting, or publication changes. */
  readonly viewKey: string;
  readonly items: readonly ListingItemSummary[];
}

export function discoveryCardToListingItem(
  card: StorefrontDiscoveryCardDto,
  index: number,
): ListingItemSummary {
  return {
    productId: card.id,
    skuId: card.representative.variantId,
    itemName: card.title,
    index,
    ...(card.pricing ? { price: card.pricing.amount, currency: card.pricing.currency } : {}),
  };
}
