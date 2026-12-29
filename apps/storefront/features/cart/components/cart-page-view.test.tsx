import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { EMPTY_CART_SNAPSHOT } from '../types';

const snapshot = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const wishlistSummary = vi.hoisted(() => ({ count: 0, mode: 'guest' as string }));
vi.mock('../use-cart', () => ({ useCartSnapshot: () => snapshot.current }));
vi.mock('@/features/wishlist/use-wishlist', () => ({
  useWishlistSummary: () => wishlistSummary,
  useWishlist: () => ({ items: [], mode: wishlistSummary.mode, ownerGeneration: 1 }),
}));
vi.mock('@/features/wishlist/use-wishlist-catalog', () => ({
  useWishlistCatalog: () => ({ catalog: new Map(), loadingCatalog: false, loadError: false }),
}));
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
    wishlistSummary.count = 0;
    snapshot.current = { ...EMPTY_CART_SNAPSHOT, mode: 'empty' };
    const html = renderToStaticMarkup(<CartPageView />);
    expect(html).toContain('Your bag is empty.');
    expect(html).toContain('href="/shop"');
    expect(html).not.toContain('saved in Wishlist');
  });

  it('bridges an empty bag to saved Wishlist items when available', () => {
    wishlistSummary.count = 3;
    wishlistSummary.mode = 'guest';
    snapshot.current = { ...EMPTY_CART_SNAPSHOT, mode: 'empty' };
    const html = renderToStaticMarkup(<CartPageView />);
    expect(html).toContain('View 3 saved in Wishlist');
    expect(html).toContain('href="/wishlist"');
    wishlistSummary.count = 0;
  });

  it('offers recovery without claiming an unavailable bag is empty', () => {
    snapshot.current = {
      ...EMPTY_CART_SNAPSHOT,
      mode: 'error',
      issue: { code: 'NETWORK_UNAVAILABLE', message: 'Try again', recovery: 'refresh', retryAt: 0 },
    };
    const html = renderToStaticMarkup(<CartPageView />);
    expect(html).toContain('Your shopping bag needs a quick check');
    expect(html).toContain('Check bag again');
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
