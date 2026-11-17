import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatDeliveryMoney } from './delivery-formatters';

describe('delivery-formatters', () => {
  it('formatDate formats valid ISO dates and handles empty/invalid values', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDate(undefined)).toBe('—');
    expect(formatDate('')).toBe('—');
    expect(formatDate('invalid-date')).toBe('invalid-date');

    const formatted = formatDate('2026-11-17T12:00:00Z');
    expect(formatted).toBeTruthy();
    expect(formatted).not.toBe('—');
  });

  it('formatDateTime formats date and time with hour/minute', () => {
    expect(formatDateTime(null)).toBe('—');
    expect(formatDateTime(undefined)).toBe('—');

    const formatted = formatDateTime('2026-11-17T12:00:00Z');
    expect(formatted).toBeTruthy();
    expect(formatted).not.toBe('—');
  });

  it('formatDeliveryMoney formats BDT currency correctly with symbol', () => {
    expect(formatDeliveryMoney(null)).toBe('0 ৳');
    expect(formatDeliveryMoney(undefined)).toBe('0 ৳');
    expect(formatDeliveryMoney('')).toBe('0 ৳');

    const formatted = formatDeliveryMoney(2500, 'BDT');
    expect(formatted).toContain('2,500');
  });
});
