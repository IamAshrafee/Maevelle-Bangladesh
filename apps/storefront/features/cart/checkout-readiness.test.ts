import { describe, expect, it } from 'vitest';
import type { CartView } from './types';
import { cartCheckoutBlocker, firstProblemLineIndex } from './checkout-readiness';

const ready = {
  lines: [
    { id: 'a', availability: 'AVAILABLE' },
    { id: 'b', availability: 'UNAVAILABLE' },
  ],
  commerceReview: { merchandiseReady: true, issues: [] },
} as unknown as CartView;

describe('shared bag checkout readiness', () => {
  const base = {
    cart: ready,
    busy: false,
    refreshing: false,
    hasIssue: false,
    checkoutPending: false,
  };
  it('uses the same recovery, refresh, and pending priorities for each surface', () => {
    expect(cartCheckoutBlocker(base)).toBeUndefined();
    expect(cartCheckoutBlocker({ ...base, hasIssue: true })).toBe(
      'Check the bag message before checkout.',
    );
    expect(
      cartCheckoutBlocker({ ...base, hasIssue: true, busy: true, refreshing: true }),
    ).toContain('Checking your bag');
    expect(cartCheckoutBlocker({ ...base, checkoutPending: true })).toBe('Preparing checkout…');
  });
  it('finds a reported problem or falls back to the unavailable line', () => {
    expect(firstProblemLineIndex(ready)).toBe(1);
    expect(
      firstProblemLineIndex({
        ...ready,
        commerceReview: {
          ...ready.commerceReview!,
          issues: [{ code: 'UNPRICED', lineId: 'a', action: 'REPLACE_OR_REMOVE' }],
        },
      }),
    ).toBe(0);
    expect(firstProblemLineIndex(null)).toBe(-1);
  });
});
