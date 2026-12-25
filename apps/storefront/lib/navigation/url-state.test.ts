import { describe, expect, it } from 'vitest';
import {
  buildCleanShareUrl,
  extractAttributionParams,
  isAttributionParam,
  stripAttributionParams,
} from './url-state';

describe('url-state tracking parameter hygiene', () => {
  it('recognizes Meta, Instagram, Google, and UTM attribution parameters', () => {
    expect(isAttributionParam('fbclid')).toBe(true);
    expect(isAttributionParam('igshid')).toBe(true);
    expect(isAttributionParam('utm_source')).toBe(true);
    expect(isAttributionParam('UTM_CAMPAIGN')).toBe(true);
    expect(isAttributionParam('variant')).toBe(false);
    expect(isAttributionParam('facet')).toBe(false);
  });

  it('extracts sorted attribution params while ignoring functional params', () => {
    const extracted = extractAttributionParams(
      '?variant=abc&utm_source=instagram&fbclid=IwAR123&igshid=xyz&sort=NEWEST',
    );
    expect(extracted.toString()).toBe('fbclid=IwAR123&igshid=xyz&utm_source=instagram');
  });

  it('strips tracking noise while preserving variant, filters, and hash in share URLs', () => {
    expect(
      stripAttributionParams('?color=ivory&fbclid=IwAR123&igshid=abc&utm_medium=social').toString(),
    ).toBe('color=ivory');

    expect(
      buildCleanShareUrl(
        'https://maevelle.bd/products/silk-scarf?variant=123&fbclid=IwAR999&igshid=ig123&utm_source=ig#details',
      ),
    ).toBe('https://maevelle.bd/products/silk-scarf?variant=123#details');

    expect(
      buildCleanShareUrl('/shop?facet=color%3Divory&fbclid=test&utm_campaign=eid'),
    ).toBe('/shop?facet=color%3Divory');

    expect(buildCleanShareUrl('/products/silk-scarf?fbclid=only-tracking')).toBe(
      '/products/silk-scarf',
    );
  });
});
