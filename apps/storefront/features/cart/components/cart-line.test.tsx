import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CartView } from '../types';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock('../configurations', () => ({ loadCartReplacementConfigurations: vi.fn() }));

import { CartLine } from './cart-line';

const line = {
  id: 'line',
  variantId: 'variant',
  sku: 'SCARF',
  productTitle: 'Silk scarf',
  productHandle: 'silk-scarf',
  mediaAssetId: null,
  options: [],
  quantity: '2',
  unitPrice: '100',
  compareAtUnitPrice: null,
  gross: '200',
  discount: '20',
  net: '180',
  availability: 'AVAILABLE',
} as CartView['lines'][number];
const cart = {
  currency: 'BDT',
  version: 1,
  ownerContext: 'owner',
  lines: [line],
} as unknown as CartView;

describe('bag item presentation', () => {
  for (const layout of ['default', 'page'] as const) {
    it(`keeps item controls and discounted price in the ${layout} layout`, () => {
      const html = renderToStaticMarkup(
        <CartLine cart={cart} line={line} busy={false} fallbackFocusId="bag" layout={layout} />,
      );
      expect(html).toContain('Silk scarf');
      expect(html).toContain('after discount');
      expect(html).toContain('Before discount:');
      expect(html.match(/aria-label="Decrease quantity"/g)).toHaveLength(1);
      expect(html.match(/aria-label="Remove Silk scarf from bag"/g)).toHaveLength(1);
    });
  }

  it('surfaces Save for later recovery action for unavailable items in sheet layout', () => {
    const unavailableLine = {
      ...line,
      productId: 'prod-1',
      availability: 'UNAVAILABLE',
    } as CartView['lines'][number];
    const html = renderToStaticMarkup(
      <CartLine
        cart={{ ...cart, lines: [unavailableLine] }}
        line={unavailableLine}
        busy={false}
        layout="sheet"
      />,
    );
    expect(html).toContain('Save for later');
    expect(html).toContain('This selection is currently unavailable.');
  });
});
