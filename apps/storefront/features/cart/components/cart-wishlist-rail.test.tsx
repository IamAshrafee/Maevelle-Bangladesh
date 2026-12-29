import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CartView } from '../types';
import type { WishlistItem } from '@/features/wishlist/types';
import type { WishlistCatalogProduct } from '@/features/wishlist/components/wishlist-view-model';

const wishlistState = vi.hoisted(() => ({
  items: [] as WishlistItem[],
  mode: 'account' as 'guest' | 'account' | 'resolving' | 'expired',
  ownerGeneration: 1,
}));

const catalogState = vi.hoisted(() => ({
  map: new Map<string, WishlistCatalogProduct>(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ prefetch: vi.fn() }),
}));

vi.mock('@/features/wishlist/wishlist-store', () => ({
  wishlistStore: {
    subscribe: () => () => undefined,
    getSnapshot: () => wishlistState,
    getServerSnapshot: () => wishlistState,
  },
}));

vi.mock('@/features/wishlist/use-wishlist-catalog', () => ({
  useWishlistCatalog: () => ({
    catalog: catalogState.map,
    loadingCatalog: false,
    loadError: false,
  }),
}));

vi.mock('../browser-runtime', () => ({
  cartStore: {
    addItemOptimistic: vi.fn(),
  },
}));

import { CartWishlistRail } from './cart-wishlist-rail';

function makeProduct(id: string, overrides: Partial<WishlistCatalogProduct> = {}): WishlistCatalogProduct {
  return {
    id,
    handle: `item-${id}`,
    title: `Piece ${id}`,
    description: null,
    price: '1200.00',
    available: true,
    primaryMediaAssetId: null,
    categoryName: 'Jewelry',
    ...overrides,
  };
}

function makeEntry(id: string, overrides: Partial<WishlistItem> = {}): WishlistItem {
  return {
    id,
    handle: `item-${id}`,
    title: `Piece ${id}`,
    alt: `Piece ${id}`,
    subtitle: 'Jewelry',
    price: '1200.00',
    imageUrl: '',
    inStock: true,
    category: 'jewelry',
    categoryLabel: 'Jewelry',
    ...overrides,
  };
}

const sampleCart = {
  lines: [{ productId: 'in-bag', productHandle: 'item-in-bag' }],
} as unknown as CartView;

describe('CartWishlistRail', () => {
  beforeEach(() => {
    wishlistState.mode = 'account';
    wishlistState.items = [];
    catalogState.map = new Map();
  });

  it('skips missing catalog items before slicing to 4 and excludes items in bag', () => {
    wishlistState.items = [
      makeEntry('in-bag'),
      makeEntry('missing-1'),
      makeEntry('a'),
      makeEntry('b'),
      makeEntry('c'),
      makeEntry('d'),
      makeEntry('e'),
    ];
    catalogState.map = new Map([
      ['a', makeProduct('a', { available: false })],
      ['b', makeProduct('b')],
      ['c', makeProduct('c')],
      ['d', makeProduct('d')],
      ['e', makeProduct('e')],
    ]);

    const html = renderToStaticMarkup(<CartWishlistRail cart={sampleCart} />);

    expect(html).not.toContain('Piece in-bag');
    expect(html).not.toContain('Piece missing-1');
    expect(html).toContain('Piece a');
    expect(html).toContain('Out of stock');
    expect(html).toContain('Piece b');
    expect(html).toContain('Piece c');
    expect(html).toContain('Piece d');
    expect(html).not.toContain('Piece e');
  });

  it('disables preferred-variant Add to bag button when cart session is locked', () => {
    wishlistState.items = [
      makeEntry('p1', {
        preferredVariantId: 'var-1',
        preferredVariantAvailable: true,
      }),
    ];
    catalogState.map = new Map([['p1', makeProduct('p1')]]);

    const html = renderToStaticMarkup(<CartWishlistRail cart={sampleCart} disabled />);

    expect(html).toContain('Add to bag');
    expect(html).toContain('disabled=""');
  });
});
