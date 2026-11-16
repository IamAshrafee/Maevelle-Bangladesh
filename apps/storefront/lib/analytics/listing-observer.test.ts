import { describe, expect, it } from 'vitest';
import type { StorefrontDiscoveryCardDto } from '@maevelle/contracts';
import { ListingTracker } from '@/components/analytics';
import { discoveryCardToListingItem, type ListingTrackingProps } from './listing-contract';
import { useListingObserver } from './listing-observer';

describe('Listing measurement boundary', () => {
  const card = {
    id: 'family',
    title: 'Saree',
    handle: 'saree',
    representative: { variantId: 'variant' },
  } as StorefrontDiscoveryCardDto;

  it('exports a component and hook accepting the projected grid contract', () => {
    const props: ListingTrackingProps = {
      gridId: 'shop-grid',
      listId: 'shop',
      listName: 'Shop',
      viewKey: 'page-2',
      items: [discoveryCardToListingItem(card, 24)],
    };
    const component: (value: ListingTrackingProps) => null = ListingTracker;
    const hook: (value: ListingTrackingProps) => void = useListingObserver;
    expect(component).toBeTypeOf('function');
    expect(hook).toBeTypeOf('function');
    expect(props.items[0]).toEqual({
      productId: 'family',
      skuId: 'variant',
      index: 24,
      itemName: 'Saree',
    });
  });

  it('uses selling price and currency from the representative card', () => {
    const priced = {
      ...card,
      pricing: { amount: '1850.75', compareAtAmount: '2200', currency: 'BDT' },
    };
    expect(discoveryCardToListingItem(priced as StorefrontDiscoveryCardDto, 0)).toMatchObject({
      price: '1850.75',
      currency: 'BDT',
      index: 0,
    });
  });
});
