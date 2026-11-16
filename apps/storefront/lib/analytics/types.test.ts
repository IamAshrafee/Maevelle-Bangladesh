import { describe, expect, it } from 'vitest';
import { normalizeCommerceItem, parseMonetaryAmount } from './types';
import type { CommerceItemDto } from '@maevelle/contracts';

describe('Measurement item normalization', () => {
  it('preserves supplied decimal BDT prices and omits malformed or unknown values', () => {
    expect(parseMonetaryAmount('990.1250')).toBe(990.125);
    expect(parseMonetaryAmount('0.00')).toBe(0);
    for (const value of ['1oops', '0x12', '', undefined, null, -1, NaN, Infinity]) {
      expect(parseMonetaryAmount(value)).toBeUndefined();
    }
    expect(
      normalizeCommerceItem({ skuId: 'variant', price: '100', currency: 'USD' }),
    ).not.toHaveProperty('price');
  });

  it('uses the same variant ID with family-level and variant-only inputs', () => {
    const product: CommerceItemDto = {
      productId: 'product',
      skuId: 'variant',
      sku: 'SELLABLE-SKU',
      itemName: 'Shirt',
      variantName: 'Blue',
      price: '990.1250',
      currency: 'BDT',
    };
    expect(normalizeCommerceItem(product, 0)).toMatchObject({
      itemId: 'variant',
      itemVariant: 'Blue',
      index: 0,
      price: 990.125,
      currency: 'BDT',
    });
    expect(normalizeCommerceItem({ skuId: 'variant' })).toEqual({
      itemId: 'variant',
      currency: 'BDT',
      quantity: 1,
    });
  });
});
