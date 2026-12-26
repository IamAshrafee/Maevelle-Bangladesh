import { StorefrontClientApiError } from '@/lib/api/client/http';
import type { ReviewIssue } from './foundation-types';
export function reviewIssue(error: unknown, now = Date.now()): ReviewIssue {
  const messages: Record<number, string> = {
    400: 'This selection could not be sent. Check the product or bag again.',
    401: 'Your session has expired. Sign in again, or explicitly start a new guest review.',
    403: 'This request could not be authorized. Reload Maevelle before trying again.',
    404: 'This review is unavailable to the current shopper. Return to your bag or product.',
    409: 'Your selection or review changed. Restore it and review the current selection.',
    410: 'This review is no longer editable. Return to your product or bag to start again.',
    413: 'This selection is too large. Review your bag before continuing.',
    415: 'This request could not be sent. Reload Maevelle before trying again.',
    422: 'This product or complete bag is not currently eligible. Check your selection.',
    429: 'Please wait before trying this same request again.',
    503: 'Checkout reviews are currently unavailable. Your bag has not been changed.',
  };
  if (error instanceof StorefrontClientApiError) {
    const codeMessages: Partial<Record<string, string>> = {
      DRAFT_LIMIT:
        'You have too many open checkouts right now. Start fresh from your bag to continue.',
      GUEST_CONTEXT_LIMIT:
        'Too many checkout sessions are open in this browser. Start fresh to clear them and continue.',
      IDEMPOTENCY_CONFLICT:
        'Your previous checkout request is still being processed. Wait a moment, then check status or start fresh.',
      OWNER_CHANGED:
        'Your account session changed in another tab. Refresh to continue with your current account.',
      CHECKOUT_COMMITTED:
        'This order has already been placed. Refresh to view your confirmation.',
      ORIGIN_REJECTED:
        'This request could not be verified. Reload the page in your browser and try again.',
      SHOPPER_SESSION_REQUIRED:
        'Sign in to continue with this checkout.',
      POLICY_BLOCKED:
        'Checkout is currently paused for this order. Your bag is saved.',
    };
    return {
      message:
        codeMessages[error.code] ??
        messages[error.status] ??
        'We could not check the review. Retry this same request.',
      retryable: error.status >= 500 || error.status === 429,
      retryAt: now + Math.min(3600, Math.max(0, error.retryAfterSeconds ?? 0)) * 1000,
      code: error.code,
    };
  }
  return {
    message: 'The result is uncertain. Retry to check the same review; your bag is unchanged.',
    retryable: true,
    retryAt: now,
    code: 'UNKNOWN_OUTCOME',
  };
}
