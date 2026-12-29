import { orderStatusLabel } from '@/features/checkout/placement-labels';

export const accountPath = '/account';
export const ordersPath = '/account/orders';
export const addressesPath = '/account/addresses';
export const profilePath = '/account/profile';

export function profileConfirmationHref(requestId: unknown) {
  return typeof requestId === 'string' &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(requestId)
    ? `${profilePath}/email?request=${requestId}`
    : undefined;
}

const detailPath = /^\/account\/orders\/[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const localOrigin = 'https://storefront.invalid';

export function orderFilters(reference: unknown, status: unknown) {
  return {
    reference: typeof reference === 'string' ? reference.trim().slice(0, 64) : '',
    status: typeof status === 'string' && Object.hasOwn(orderStatusLabel, status) ? status : '',
  };
}

export function orderHistoryHref(reference: unknown, status: unknown) {
  const filters = orderFilters(reference, status);
  const query = new URLSearchParams();
  if (filters.reference) query.set('reference', filters.reference);
  if (filters.status) query.set('status', filters.status);
  return query.size ? `${ordersPath}?${query}` : ordersPath;
}

const storefrontBrowsePaths = /^\/(?:shop|cart|wishlist|new-arrivals|sale|search)(?:\/)?$/i;
const storefrontPrefixPaths = /^\/(?:products|categories|collections)\/[^/?#\\]+/i;

function parseLocalAccountUrl(value: unknown) {
  if (
    typeof value !== 'string' ||
    value.length > 2048 ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    /[\\\p{Cc}]/u.test(value)
  )
    return;
  try {
    const url = new URL(value, localOrigin);
    const rawPath = value.split(/[?#]/u, 1)[0];
    if (url.origin === localOrigin && url.pathname === rawPath && !url.hash) return url;
  } catch {
    return;
  }
}

export function safeOrderHistoryReturn(value: unknown) {
  const url = parseLocalAccountUrl(value);
  if (url?.pathname === ordersPath)
    return orderHistoryHref(url.searchParams.get('reference'), url.searchParams.get('status'));
}

export function orderDetailHref(id: string, options: { history?: string; payment?: boolean } = {}) {
  const pathname = `${ordersPath}/${encodeURIComponent(id)}`;
  const query = new URLSearchParams();
  const history = safeOrderHistoryReturn(options.history);
  if (history && history !== ordersPath) query.set('from', history);
  if (options.payment) query.set('view', 'payment');
  return query.size ? `${pathname}?${query}` : pathname;
}

export function safeAccountReturn(value: unknown) {
  const url = parseLocalAccountUrl(value);
  if (!url) return;
  if (url.pathname === '/checkout') return '/checkout';
  if (url.pathname === accountPath) return accountPath;
  if (url.pathname === profilePath) return profilePath;
  if (url.pathname === profilePath + '/email')
    return profileConfirmationHref(url.searchParams.get('request'));
  if (url.pathname === addressesPath)
    return url.searchParams.get('view') === 'add' ? `${addressesPath}?view=add` : addressesPath;
  if (url.pathname === ordersPath) return safeOrderHistoryReturn(value);
  if (detailPath.test(url.pathname)) {
    const history = safeOrderHistoryReturn(url.searchParams.get('from'));
    return orderDetailHref(url.pathname.slice(ordersPath.length + 1), {
      ...(history ? { history } : {}),
      payment: url.searchParams.get('view') === 'payment',
    });
  }
  if (
    (storefrontBrowsePaths.test(url.pathname) || storefrontPrefixPaths.test(url.pathname)) &&
    !url.pathname.includes('..')
  ) {
    return url.pathname;
  }
}
