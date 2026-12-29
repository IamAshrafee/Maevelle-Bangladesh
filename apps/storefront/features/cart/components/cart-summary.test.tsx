import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { CartView } from '../types';

vi.mock('@/features/checkout/components/checkout-entry', () => ({
  CheckoutEntry: ({ disabled, disabledReason }: { disabled: boolean; disabledReason?: string }) => (
    <div>
      <button disabled={disabled}>Checkout</button>
      <p>{disabledReason}</p>
    </div>
  ),
}));

import { CartSummary } from './cart-summary';

const cart = {
  id: 'cart',
  ownerContext: 'owner',
  intentRevision: '1',
  currency: 'BDT',
  version: 1,
  merchandiseGross: '100',
  discountTotal: '0',
  merchandiseNet: '100',
  appliedCoupons: [],
  lines: [{ variantId: 'variant', productHandle: 'dress' }],
  commerceReview: {
    merchandiseReady: true,
    deliveryEligibility: 'NOT_EVALUATED',
    issues: [],
    coupons: [],
  },
} as unknown as CartView;

describe('full bag checkout states', () => {
  const render = (
    view: CartView,
    overrides: {
      busy?: boolean;
      refreshing?: boolean;
      hasIssue?: boolean;
      firstIssueId?: string;
    } = {},
  ) =>
    renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <CartSummary
          cart={view}
          busy={overrides.busy ?? false}
          refreshing={overrides.refreshing ?? false}
          hasIssue={overrides.hasIssue ?? false}
          onReviewIssue={() => {}}
          {...(overrides.firstIssueId ? { firstIssueId: overrides.firstIssueId } : {})}
        />
      </QueryClientProvider>,
    );

  it('blocks checkout and points to recovery for an unresolved bag issue', () => {
    const html = render(cart, { hasIssue: true });
    expect(html).toContain('<button disabled="">Checkout</button>');
    expect(html).toContain('Check the bag message before checkout.');
    expect(html).toContain('Review bag message');
    expect(html).toContain('Delivery charge and options are confirmed in Checkout.');
  });

  it('explains refresh and unavailable merchandise', () => {
    expect(render(cart, { busy: true, refreshing: true })).toContain(
      'Checking your bag before checkout',
    );
    const blocked = {
      ...cart,
      commerceReview: { ...cart.commerceReview!, merchandiseReady: false },
    };
    const html = render(blocked, { firstIssueId: 'item' });
    expect(html).toContain('Review the affected items before checkout.');
    expect(html).toContain('Review affected item');
  });

  it('offers shopping rather than checkout for a coupon-only bag', () => {
    const html = render({ ...cart, lines: [], appliedCoupons: ['SAVE'] });
    expect(html).toContain('Add an item to your bag to continue to checkout.');
    expect(html).toContain('Continue shopping');
    expect(html).not.toContain('>Checkout</button>');
    expect(html).toContain('SAVE');
  });
});
