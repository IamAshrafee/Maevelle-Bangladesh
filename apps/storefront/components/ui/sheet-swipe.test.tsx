import { describe, expect, it } from 'vitest';
import { shouldDismissSheetSwipe } from './sheet-swipe';

describe('sheet handle dismissal', () => {
  it('requires a deliberate downward swipe', () => {
    expect(shouldDismissSheetSwipe(10, 80)).toBe(true);
    expect(shouldDismissSheetSwipe(0, 63)).toBe(false);
    expect(shouldDismissSheetSwipe(60, 80)).toBe(false);
    expect(shouldDismissSheetSwipe(0, -100)).toBe(false);
  });
});
