import { requestWithDeadline } from '@/lib/api/client/deadline';

export function shopperAuthRequest<T = unknown>(
  path:
    | 'sign-up/email'
    | 'sign-in/email'
    | 'sign-out'
    | 'request-password-reset'
    | 'send-verification-email'
    | 'reset-password'
    | 'verify-email'
    | 'verify-email-code',
  body: Record<string, unknown>,
) {
  return requestWithDeadline<T>(`/api/shopper-auth/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}
