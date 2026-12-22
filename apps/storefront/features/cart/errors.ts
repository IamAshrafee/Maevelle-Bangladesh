import { StorefrontClientApiError } from '@/lib/api/client/http';
import type { CartIssue } from './types';

/** These are local coordination failures, never fabricated backend response codes. */
export class CartCoordinationError extends Error {
  constructor(
    public readonly code: 'OWNER_TRANSITION' | 'REVIEW_REQUIRED' | 'PERSISTENCE_UNAVAILABLE',
    message: string,
  ) {
    super(message);
  }
}
export function cartIssue(error: unknown, now: number, submitted = false): CartIssue {
  const code =
    error instanceof StorefrontClientApiError || error instanceof CartCoordinationError
      ? error.code
      : 'NETWORK_UNAVAILABLE';
  const retryAt =
    error instanceof StorefrontClientApiError && error.retryAfterSeconds !== null
      ? now + error.retryAfterSeconds * 1000
      : 0;
  if (code === 'ACCOUNT_CART_NOT_READY')
    return {
      code,
      message: 'Your account just updated. Refresh your bag to continue.',
      recovery: 'refresh',
      retryAt,
    };
  if (
    ['SESSION_EXPIRED', 'INVALID_SESSION', 'UNAUTHENTICATED', 'SHOPPER_SESSION_REQUIRED'].includes(
      code,
    )
  )
    return {
      code,
      message: 'Please sign in again to see your bag. Your saved items are safe.',
      recovery: 'sign-in',
      retryAt,
    };
  if (code === 'WISHLIST_CHANGED')
    return {
      code,
      message: 'Your wishlist just updated. Refresh to see your latest saved items.',
      recovery: 'review',
      retryAt,
    };
  if (code === 'CART_CONTEXT_LIMIT')
    return {
      code,
      message: 'Too many old bags are saved in this browser. Start a fresh bag to continue.',
      recovery: 'review',
      retryAt,
    };
  if (code === 'CART_CONTEXT_REQUIRED')
    return {
      code,
      message: 'You have more than one saved bag. Pick the one you want to use.',
      recovery: 'select',
      retryAt,
    };
  if (
    [
      'STALE_VERSION',
      'MERGE_STALE',
      'MERGE_REVIEW_REQUIRED',
      'OWNER_CHANGED',
      'IDEMPOTENCY_CONFLICT',
      'INTENT_EXPIRED',
      'CONFLICT',
    ].includes(code)
  )
    return {
      code,
      message: 'Your bag was updated elsewhere. Check it before trying again.',
      recovery: 'review',
      retryAt,
    };
  if (code === 'RATE_LIMITED')
    return {
      code,
      message: 'Too many tries at once. Please wait a few seconds and try again.',
      recovery: submitted ? 'same-intent' : 'wait',
      retryAt,
    };
  if (['SESSION_ESTABLISHMENT_REQUIRED', 'OWNER_CONTEXT_REQUIRED'].includes(code))
    return {
      code,
      message: 'Please refresh your bag before trying again.',
      recovery: 'review',
      retryAt,
    };
  if (['INTENT_KEY_REQUIRED', 'INVALID_REQUEST'].includes(code))
    return {
      code,
      message: 'Could not complete that request. Please refresh and try again.',
      recovery: 'review',
      retryAt,
    };
  if (code === 'PERSISTENCE_UNAVAILABLE')
    return {
      code,
      message: 'Please allow cookies in your browser so we can save your bag.',
      recovery: 'review',
      retryAt,
    };
  if (code === 'UNAVAILABLE')
    return {
      code,
      message: "That's all we have in stock right now.",
      recovery: 'refresh',
      retryAt,
    };
  if (code === 'INSUFFICIENT_STOCK')
    return {
      code,
      message: 'Only a few left in stock. Please try a smaller quantity.',
      recovery: 'refresh',
      retryAt,
    };
  if (code === 'LIMIT_EXCEEDED')
    return {
      code,
      message: "You've reached the maximum allowed for this item.",
      recovery: 'refresh',
      retryAt,
    };
  if (code === 'UNPRICED')
    return {
      code,
      message: "This option isn't ready to order right now.",
      recovery: 'refresh',
      retryAt,
    };
  if (code === 'INVALID_CONFIGURATION')
    return {
      code,
      message: 'Please pick an option (like size or color) first.',
      recovery: 'refresh',
      retryAt,
    };
  if (code === 'NOT_FOUND')
    return {
      code,
      message: "We couldn't find that item or code.",
      recovery: 'refresh',
      retryAt,
    };
  if (code === 'VALIDATION_FAILED')
    return {
      code,
      message: 'Something looked wrong. Please try again.',
      recovery: 'refresh',
      retryAt,
    };
  const uncertain =
    submitted &&
    (!(error instanceof StorefrontClientApiError) ||
      error.status >= 500 ||
      code === 'INVALID_RESPONSE');
  if (uncertain)
    return {
      code,
      message: 'Connection dropped. Check your bag first so nothing gets added twice.',
      recovery: 'same-intent',
      retryAt,
    };
  return {
    code,
    message: error instanceof Error ? error.message : 'Something went wrong. Please try again.',
    recovery: 'refresh',
    retryAt,
  };
}
export function isUncertain(error: unknown): boolean {
  return (
    !(error instanceof StorefrontClientApiError) ||
    error.status >= 500 ||
    error.code === 'INVALID_RESPONSE'
  );
}

const unavailableOwnerCodes = new Set([
  'ACCOUNT_CART_NOT_READY',
  'SESSION_EXPIRED',
  'INVALID_SESSION',
  'UNAUTHENTICATED',
  'SHOPPER_SESSION_REQUIRED',
  'INVALID_OWNERSHIP',
  'OWNER_CHANGED',
  'OWNER_TRANSITION',
  'SESSION_ESTABLISHMENT_REQUIRED',
  'CART_CONTEXT_LIMIT',
]);
/** Authority loss has one classification for reads, fresh writes and recovery attempts. */
export function cartOwnerUnavailable(code: string): boolean {
  return unavailableOwnerCodes.has(code);
}

const transientIssueCodes = new Set([
  'UNAVAILABLE',
  'UNPRICED',
  'LIMIT_EXCEEDED',
  'NOT_FOUND',
  'INVALID_CONFIGURATION',
  'VALIDATION_FAILED',
  'INSUFFICIENT_STOCK',
]);

/**
 * Action-level rejections where the shopper's bag session is healthy and no write
 * outcome is uncertain. Surface these as compact auto-dismissing warnings instead
 * of persistent blocking recovery banners.
 */
export function isTransientCartIssue(issue: CartIssue | null | undefined): boolean {
  if (!issue) return false;
  if (
    issue.recovery === 'same-intent' ||
    issue.recovery === 'sign-in' ||
    issue.recovery === 'select'
  ) {
    return false;
  }
  if (issue.recovery === 'wait') return true;
  return transientIssueCodes.has(issue.code);
}
