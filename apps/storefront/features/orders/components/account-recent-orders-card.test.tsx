import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const authState = vi.hoisted(() => ({ status: 'guest' as 'guest' | 'account', partition: 'A'.repeat(43) }));

vi.mock('@/lib/auth/use-shopper-authority', () => ({
  useShopperAuthority: () => ({
    scope:
      authState.status === 'account'
        ? { status: 'account', partition: authState.partition }
        : { status: 'guest' },
    check: vi.fn(),
    revalidating: false,
    accountLayoutKnown: false,
  }),
}));

import { AccountRecentOrdersCard } from './account-recent-orders-card';
import { OrderTrackLookupCard } from './order-track-lookup-card';

describe('Track Order account awareness', () => {
  it('renders nothing for guests on AccountRecentOrdersCard', () => {
    authState.status = 'guest';
    const html = renderToStaticMarkup(<AccountRecentOrdersCard />);
    expect(html).toBe('');
  });

  it('adapts OrderTrackLookupCard copy for signed-in shoppers vs guests', () => {
    const guestHtml = renderToStaticMarkup(
      <OrderTrackLookupCard
        orderId=""
        phone=""
        onOrderIdChange={vi.fn()}
        onPhoneChange={vi.fn()}
        onSubmit={vi.fn()}
        isLoading={false}
      />,
    );
    expect(guestHtml).toContain('Find your order');
    expect(guestHtml).toContain('Have a Maevelle account?');

    const signedInNoOrdersHtml = renderToStaticMarkup(
      <OrderTrackLookupCard
        orderId=""
        phone=""
        onOrderIdChange={vi.fn()}
        onPhoneChange={vi.fn()}
        onSubmit={vi.fn()}
        isLoading={false}
        isSignedIn
        hasRecentOrders={false}
      />,
    );
    expect(signedInNoOrdersHtml).toContain('Find your order');
    expect(signedInNoOrdersHtml).not.toContain('Track another order');
    expect(signedInNoOrdersHtml).not.toContain('Have a Maevelle account?');

    const signedInWithOrdersHtml = renderToStaticMarkup(
      <OrderTrackLookupCard
        orderId=""
        phone=""
        onOrderIdChange={vi.fn()}
        onPhoneChange={vi.fn()}
        onSubmit={vi.fn()}
        isLoading={false}
        isSignedIn
        hasRecentOrders
      />,
    );
    expect(signedInWithOrdersHtml).toContain('Track another order');
    expect(signedInWithOrdersHtml).toContain('Or look up any order by order number and phone number.');
    expect(signedInWithOrdersHtml).not.toContain('Have a Maevelle account?');
  });
});
