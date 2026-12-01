import { requestWithDeadline } from '@/lib/api/client/deadline';

export function shopperAuthRequest(
  path:
    | 'sign-up/email'
    | 'sign-in/email'
    | 'sign-out'
    | 'request-password-reset'
    | 'send-verification-email'
    | 'reset-password'
    | 'verify-email',
  body: Record<string, unknown>,
) {
  return requestWithDeadline(`/api/shopper-auth/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}
