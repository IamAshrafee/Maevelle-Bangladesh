import { describe, expect, it } from 'vitest';
import type { StorefrontProductDto } from '@maevelle/contracts';

import {
  buildPdpVariantUrl,
  initialVariantOptions,
  matchVariantForOptions,
  productHref,
  resolveInitialVariant,
} from './variant-selection';

const testProduct: StorefrontProductDto = {
  id: 'prod-001',
  handle: 'silk-scarf',
  title: 'Mulberry Silk Scarf',
  description: 'Handcrafted scarf in fine silk.',
  seoTitle: null,
  seoDescription: null,
  options: [
    {
      id: 'opt-color',
      code: 'color',
      name: 'Color',
      isVisual: true,
      values: [
        { id: 'val-rose', code: 'rose-pink', label: 'Rose Pink' },
        { id: 'val-teal', code: 'teal', label: 'Teal' },
      ],
    },
    {
      id: 'opt-size',
      code: 'size',
      name: 'Size',
      isVisual: false,
      values: [
        { id: 'val-s', code: 'standard', label: 'Standard' },
        { id: 'val-l', code: 'large', label: 'Large' },
      ],
    },
  ],
  variants: [
    {
      id: '11111111-1111-4111-8111-111111111111',
      sku: 'SCARF-ROSE-STD',
      available: true,
      optionValueIds: ['val-rose', 'val-s'],
      price: { amount: '1850.00', compareAtAmount: null, currency: 'BDT' },
      stockStatus: 'AVAILABLE',
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      sku: 'SCARF-TEAL-LRG',
      available: true,
      optionValueIds: ['val-teal', 'val-l'],
      price: { amount: '2100.00', compareAtAmount: null, currency: 'BDT' },
      stockStatus: 'AVAILABLE',
    },
  ],
  media: [],
  details: [],
  faqs: [],
};

describe('PDP variant selection and matched-variant handoff', () => {
  it('generates clean canonical handle URLs without query when variant is absent', () => {
    expect(productHref('silk-scarf')).toBe('/products/silk-scarf');
  });

  it('generates variant-targeted URLs when variantId is provided', () => {
    expect(productHref('silk-scarf', '11111111-1111-4111-8111-111111111111')).toBe(
      '/products/silk-scarf?variant=11111111-1111-4111-8111-111111111111',
    );
  });

  it('safely encodes product handle in URL', () => {
    expect(productHref('silk scarf/special edit')).toBe('/products/silk%20scarf%2Fspecial%20edit');
  });

  it('resolves valid matching variant from product variants list', () => {
    const variant = resolveInitialVariant(testProduct, '11111111-1111-4111-8111-111111111111');
    expect(variant).toBeDefined();
    expect(variant?.id).toBe('11111111-1111-4111-8111-111111111111');
    expect(variant?.sku).toBe('SCARF-ROSE-STD');
  });

  it('rejects invalid or non-UUID variant parameters', () => {
    expect(resolveInitialVariant(testProduct, undefined)).toBeUndefined();
    expect(resolveInitialVariant(testProduct, 'not-a-uuid')).toBeUndefined();
    expect(resolveInitialVariant(testProduct, ['array', 'value'])).toBeUndefined();
    expect(
      resolveInitialVariant(testProduct, '99999999-9999-4999-8999-999999999999'),
    ).toBeUndefined();
  });

  it('builds initial option selection map from matching variant', () => {
    const options = initialVariantOptions(testProduct, '22222222-2222-4222-8222-222222222222');
    expect(options).toEqual({
      'opt-color': 'val-teal',
      'opt-size': 'val-l',
    });
  });

  it('returns empty option selection map when variant is invalid or missing', () => {
    expect(initialVariantOptions(testProduct, undefined)).toEqual({});
    expect(initialVariantOptions(testProduct, 'invalid-id')).toEqual({});
  });

  it('builds normalized shareable PDP URLs, strips bogus params, and preserves attribution', () => {
    expect(
      buildPdpVariantUrl(
        '/products/silk-scarf',
        '?variant=invalid&utm_source=whatsapp&foo=bar',
        '11111111-1111-4111-8111-111111111111',
        '#reviews',
      ),
    ).toBe('/products/silk-scarf?variant=11111111-1111-4111-8111-111111111111&utm_source=whatsapp#reviews');

    expect(
      buildPdpVariantUrl('/products/silk-scarf', '?variant=not-a-uuid&junk=1', undefined),
    ).toBe('/products/silk-scarf');
  });

  it('matches concrete variant only when all option axes are selected', () => {
    expect(matchVariantForOptions(testProduct, { 'opt-color': 'val-rose' })).toBeUndefined();
    expect(
      matchVariantForOptions(testProduct, { 'opt-color': 'val-rose', 'opt-size': 'val-s' })?.id,
    ).toBe('11111111-1111-4111-8111-111111111111');
  });
});
