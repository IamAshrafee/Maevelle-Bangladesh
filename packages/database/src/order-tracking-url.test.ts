import { describe, expect, it } from 'vitest';
import { buildOrderTrackingUrl } from './order-tracking-url.js';

describe('buildOrderTrackingUrl', () => {
  it('prefills only orderNumber and never exposes phone or signature parameters', () => {
    const url = buildOrderTrackingUrl('https://maevelle.bd/', 'MV-2026-1001');
    expect(url).toBe('https://maevelle.bd/orders/track?orderNumber=MV-2026-1001');
    const parsed = new URL(url);
    expect([...parsed.searchParams.keys()]).toEqual(['orderNumber']);
  });

  it('strips leading #, trims whitespace, and encodes special characters', () => {
    expect(buildOrderTrackingUrl('https://maevelle.bd///', '  #MV 2026/01  ')).toBe(
      'https://maevelle.bd/orders/track?orderNumber=MV+2026%2F01',
    );
  });

  it('falls back to the base tracking path when orderNumber is missing or blank', () => {
    expect(buildOrderTrackingUrl('https://maevelle.bd/', '   ')).toBe(
      'https://maevelle.bd/orders/track',
    );
    expect(buildOrderTrackingUrl('https://maevelle.bd', null)).toBe(
      'https://maevelle.bd/orders/track',
    );
  });
});
