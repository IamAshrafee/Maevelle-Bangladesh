import { requestWithDeadline } from '@/lib/api/client/deadline';

export function profileRequest<T>(
  partition: string,
  path = '',
  options: { method?: 'PATCH' | 'POST' | 'DELETE'; data?: object; signal?: AbortSignal } = {},
) {
  return requestWithDeadline<T>('/api/storefront/v1/account/profile' + path, {
    cache: 'no-store',
    ...(options.signal ? { signal: options.signal } : {}),
    headers: {
      'x-shopper-partition': partition,
      ...(options.method ? { 'content-type': 'application/json' } : {}),
    },
    ...(options.method ? { method: options.method, body: JSON.stringify(options.data ?? {}) } : {}),
  });
}

export function profileDate(value: string) {
  return new Intl.DateTimeFormat('en-BD', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Dhaka',
  }).format(new Date(value));
}
