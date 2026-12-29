import { describe, expect, it } from 'vitest';
import { formatWaitDuration } from './use-resend-cooldown';

describe('formatWaitDuration', () => {
  it('formats seconds, minutes, and hours cleanly for rate-limit feedback', () => {
    expect(formatWaitDuration(0)).toBe('1 second');
    expect(formatWaitDuration(1)).toBe('1 second');
    expect(formatWaitDuration(45)).toBe('45 seconds');
    expect(formatWaitDuration(60)).toBe('1 minute');
    expect(formatWaitDuration(61)).toBe('2 minutes');
    expect(formatWaitDuration(1800)).toBe('30 minutes');
    expect(formatWaitDuration(3600)).toBe('1 hour');
    expect(formatWaitDuration(3601)).toBe('2 hours');
  });
});
