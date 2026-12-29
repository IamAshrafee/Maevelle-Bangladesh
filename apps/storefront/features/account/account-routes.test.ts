import { describe, expect, it } from 'vitest';
import {
  orderDetailHref,
  orderHistoryHref,
  safeAccountReturn,
  safeOrderHistoryReturn,
} from './account-routes';

const orderId = '0196d333-5f9e-7000-8000-062d8b66af00';

describe('shopper account navigation', () => {
  it('preserves an order detail return and approved filters through sign-in', () => {
    const history = orderHistoryHref(' ORD-2026-0012 ', 'CONFIRMED');
    expect(history).toBe('/account/orders?reference=ORD-2026-0012&status=CONFIRMED');
    const detail = orderDetailHref(orderId, { history, payment: true });
    const url = new URL(detail, 'https://storefront.invalid');
    expect(url.searchParams.get('from')).toBe(history);
    expect(url.searchParams.get('view')).toBe('payment');
    expect(safeAccountReturn(detail)).toBe(detail);
    expect(safeAccountReturn('/account/addresses?view=add')).toBe('/account/addresses?view=add');
  });

  it('preserves only the request ID in profile email confirmation returns', () => {
    expect(safeAccountReturn('/account/profile')).toBe('/account/profile');
    expect(safeAccountReturn(`/account/profile/email?request=${orderId}&token=secret`)).toBe(
      `/account/profile/email?request=${orderId}`,
    );
    expect(safeAccountReturn('/account/profile/email?request=invalid')).toBeUndefined();
  });

  it('preserves safe storefront browse paths through sign-in while blocking unsafe paths', () => {
    expect(safeAccountReturn('/products/silk-jamdani-scarf')).toBe('/products/silk-jamdani-scarf');
    expect(safeAccountReturn('/categories/fine-jewelry/pearls')).toBe('/categories/fine-jewelry/pearls');
    expect(safeAccountReturn('/cart')).toBe('/cart');
    expect(safeAccountReturn('/wishlist')).toBe('/wishlist');
    expect(safeAccountReturn('/shop')).toBe('/shop');
    expect(safeAccountReturn('/products/../admin')).toBeUndefined();
    expect(safeAccountReturn('/products/foo#bar')).toBeUndefined();
  });

  it('drops unknown query fields and malformed or nested external return links', () => {
    for (const destination of [
      'https://storefront.invalid/account/orders',
      '//evil.test/account',
      '/account/orders/../addresses',
      '/account/orders/%2e%2e/addresses',
      '/account\\orders',
      '/account/orders#customer',
      '/account/reset-password',
      '/account/orders/not-an-id',
    ])
      expect(safeAccountReturn(destination), destination).toBeUndefined();
    expect(safeOrderHistoryReturn('/account/orders?reference=A&status=BOGUS&extra=1')).toBe(
      '/account/orders?reference=A',
    );
    expect(safeAccountReturn(`/account/orders/${orderId}?from=%2F%2Fevil.test&order=other`)).toBe(
      `/account/orders/${orderId}`,
    );
  });
});
