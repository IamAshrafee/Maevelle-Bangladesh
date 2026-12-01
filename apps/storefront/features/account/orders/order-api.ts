import { requestWithDeadline } from '@/lib/api/client/deadline';
import { StorefrontClientApiError } from '@/lib/api/client/http';

export const ordersPath = '/account/orders';
export const ordersApi = '/api/storefront/v1/account/orders';

export function readShopperOrders<T>(path: string, partition: string, signal: AbortSignal) {
  return requestWithDeadline<T>(path, {
    cache: 'no-store',
    signal,
    headers: { 'x-shopper-partition': partition },
  });
}

export function isOrderSessionError(error: unknown) {
  return (
    error instanceof StorefrontClientApiError &&
    (error.status === 401 || ['SHOPPER_SCOPE_CHANGED', 'OWNER_CHANGED'].includes(error.code))
  );
}

export const formatOrderDate = (value: string) =>
  new Intl.DateTimeFormat('en-BD', { dateStyle: 'medium', timeZone: 'Asia/Dhaka' }).format(
    new Date(value),
  );

export function safeOrdersReturn(value: unknown) {
  if (typeof value !== 'string' || !value.startsWith(ordersPath) || value.includes('\\'))
    return undefined;
  try {
    const url = new URL(value, 'https://storefront.invalid');
    if (
      url.origin !== 'https://storefront.invalid' ||
      !/^\/account\/orders(?:\/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})?$/i.test(url.pathname)
    )
      return undefined;
    return url.pathname + url.search;
  } catch {
    return undefined;
  }
}
