import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { checkoutDeliveryAreas, type ShopperAddressDto } from '@maevelle/contracts';
import { CartDeliveryEstimate } from './cart-delivery-estimate';
import { accountReadCache } from '@/features/account/account-read-cache';

const authorityState = vi.hoisted(() => ({
  scope: { status: 'guest' } as
    | { status: 'guest' }
    | { status: 'account'; partition: string },
}));

vi.mock('@/lib/auth/use-shopper-authority', () => ({
  useShopperAuthority: () => ({
    scope: authorityState.scope,
    check: vi.fn(),
  }),
}));

const dhakaDefaultAddress: ShopperAddressDto = {
  id: '00000000-0000-4000-8000-000000000101',
  revision: '1',
  label: 'Home',
  recipientName: 'Amina Rahman',
  mobile: '+8801712345678',
  countryCode: 'BD',
  geographyNodeId: checkoutDeliveryAreas.dhaka.id,
  geographyName: 'Dhaka',
  addressLine1: 'House 12, Road 4, Banani',
  addressLine2: null,
  instructions: null,
  isDefault: true,
  recipientKind: 'PERSONAL',
};

describe('CartDeliveryEstimate', () => {
  beforeEach(() => {
    accountReadCache().clear();
    authorityState.scope = { status: 'guest' };
  });

  it('renders nothing for guests', () => {
    const client = new QueryClient();
    const markup = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <CartDeliveryEstimate />
      </QueryClientProvider>,
    );

    expect(markup).toBe('');
  });

  it('renders estimated delivery fee for signed-in shopper with cached default personal address and rates', () => {
    const partition = 'acct-1';
    authorityState.scope = { status: 'account', partition };

    const cache = accountReadCache();
    cache.authorize(partition);
    cache.write(
      partition,
      'addresses',
      { items: [dhakaDefaultAddress], nextOffset: null },
      cache.ticket(),
    );

    const client = new QueryClient();
    client.setQueryData(['storefront', 'public', 'checkout-delivery-rates'], {
      dhaka: { amount: '80.00', currency: 'BDT' },
      nationwide: { amount: '130.00', currency: 'BDT' },
    });

    const markup = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <CartDeliveryEstimate />
      </QueryClientProvider>,
    );

    expect(markup).toContain('Est. delivery (Home · Inside Dhaka City)');
    expect(markup).toContain('Based on your default address');
    expect(markup).not.toContain('Confirmed in Checkout');
    expect(markup).toContain('80');
    expect(markup).toContain('tabular-nums');
  });

  it('renders nothing when the default address is not a personal Dhaka/nationwide match', () => {
    const partition = 'acct-2';
    authorityState.scope = { status: 'account', partition };

    const cache = accountReadCache();
    cache.authorize(partition);
    cache.write(
      partition,
      'addresses',
      {
        items: [
          {
            ...dhakaDefaultAddress,
            id: '00000000-0000-4000-8000-000000000102',
            recipientKind: 'RECIPIENT',
          },
        ],
        nextOffset: null,
      },
      cache.ticket(),
    );

    const client = new QueryClient();
    client.setQueryData(['storefront', 'public', 'checkout-delivery-rates'], {
      dhaka: { amount: '80.00', currency: 'BDT' },
      nationwide: { amount: '130.00', currency: 'BDT' },
    });

    const markup = renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <CartDeliveryEstimate />
      </QueryClientProvider>,
    );

    expect(markup).toBe('');
  });
});
