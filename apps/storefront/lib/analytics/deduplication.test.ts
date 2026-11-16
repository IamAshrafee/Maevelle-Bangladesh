import { beforeEach, expect, it } from 'vitest';
import { deduplicateEventId, resetDeduplicationCache } from './deduplication';

beforeEach(resetDeduplicationCache);

it('suppresses repeats of one event per destination without suppressing future actions', () => {
  expect(deduplicateEventId('meta:one')).toBe(true);
  expect(deduplicateEventId('meta:one')).toBe(false);
  expect(deduplicateEventId('ga4:one')).toBe(true);
  expect(deduplicateEventId('meta:two')).toBe(true);
});

it('bounds recently observed event IDs', () => {
  for (let index = 0; index < 501; index += 1) deduplicateEventId(String(index));
  expect(deduplicateEventId('500')).toBe(false);
  expect(deduplicateEventId('0')).toBe(true);
});
