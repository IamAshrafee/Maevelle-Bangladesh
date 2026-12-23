import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { EMPTY_CART_SNAPSHOT } from '../types';

const snapshot = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock('../use-cart', () => ({ useCartSnapshot: () => snapshot.current }));
vi.mock('../use-cart-observation', () => ({ useCartObservation: () => undefined }));
vi.mock('../browser-runtime', () => ({ cartStore: { refresh: vi.fn(), reconcile: vi.fn() } }));
vi.mock('./cart-clear-action', () => ({ CartClearAction: () => <button>Clear bag</button> }));
vi.mock('./cart-checkout', () => ({
  CartCheckout: () => <button>Checkout</button>,
  CartCheckoutMobileNotice: () => null,
  CartCheckoutScope: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('./cart-line', () => ({ CartLine: () => <div>Item</div> }));
vi.mock('./cart-summary', () => ({ CartSummary: () => <aside id="bag-summary">Summary</aside> }));

import { CartPageView } from './cart-page-view';

describe('full bag mobile states', () => {
  it('keeps a populated-bag shaped loading state without claiming the bag is empty', () => {
    snapshot.current = { ...EMPTY_CART_SNAPSHOT, mode: 'loading' };
    const html = renderToStaticMarkup(<CartPageView />);
    expect(html).toContain('Loading your bag');
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toContain('Your bag is empty.');
  });

  it('offers Shop All for a confirmed empty bag', () => {
    snapshot.current = { ...EMPTY_CART_SNAPSHOT, mode: 'empty' };
    const html = renderToStaticMarkup(<CartPageView />);
    expect(html).toContain('Your bag is empty.');
    expect(html).toContain('href="/shop"');
  });

  it('offers recovery without claiming an unavailable bag is empty', () => {
    snapshot.current = {
      ...EMPTY_CART_SNAPSHOT,
      mode: 'error',
      issue: { code: 'NETWORK_UNAVAILABLE', message: 'Try again', recovery: 'refresh', retryAt: 0 },
    };
    const html = renderToStaticMarkup(<CartPageView />);
    expect(html).toContain('Couldn&#x27;t load your bag right now.');
    expect(html).toContain('Review bag message');
    expect(html).not.toContain('Your bag is empty.');
  });

  it('links a populated bag to the existing summary and marks retained totals', () => {
    snapshot.current = {
      ...EMPTY_CART_SNAPSHOT,
      mode: 'ready',
      confirmed: {
        ownerContext: 'owner',
        currency: 'BDT',
        merchandiseNet: '100',
        appliedCoupons: [],
        lines: [{ id: 'line', quantity: '1', availability: 'AVAILABLE' }],
        commerceReview: { issues: [] },
      },
      issue: { code: 'NETWORK_UNAVAILABLE', message: 'Try again', recovery: 'refresh', retryAt: 0 },
    };
    const html = renderToStaticMarkup(<CartPageView />);
    expect(html).toContain('Last confirmed merchandise total');
    expect(html).toContain('href="#bag-summary"');
    expect(html.indexOf('Bag items')).toBeLessThan(html.indexOf('Clear bag'));
  });

  it('shows progress when refreshing existing contents without calling the bag empty', () => {
    snapshot.current = {
      ...EMPTY_CART_SNAPSHOT,
      mode: 'ready',
      sync: 'refreshing',
      confirmed: {
        ownerContext: 'owner',
        currency: 'BDT',
        merchandiseNet: '100',
        appliedCoupons: [],
        lines: [{ id: 'line', quantity: '1', availability: 'AVAILABLE' }],
        commerceReview: { issues: [] },
      },
    };
    const html = renderToStaticMarkup(<CartPageView />);
    expect(html).toContain('Checking latest prices and stock…');
    expect(html).toContain('Item');
    expect(html).not.toContain('Your bag is empty.');
  });
});
