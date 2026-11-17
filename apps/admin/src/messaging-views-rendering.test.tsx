import React from 'react';
import { describe, expect, it } from 'vitest';
import {
  formatDateSeparator,
  formatDateTime,
  formatFileSize,
  formatLocalDateTime,
  formatMoney,
  getFollowUpPresets,
  isSameDay,
} from '../components/messaging/format';

describe('Messaging Format Helpers & Presets', () => {
  it('formats local date-time strings properly for datetime-local input', () => {
    const date = new Date(2026, 9, 25, 14, 30, 0); // Oct 25, 2026 14:30
    const formatted = formatLocalDateTime(date);
    expect(formatted).toBe('2026-10-25T14:30');
  });

  it('generates 4 quick follow-up presets with valid local timestamps', () => {
    const presets = getFollowUpPresets();
    expect(presets).toHaveLength(4);
    expect(presets.map((p) => p.label)).toEqual([
      'In 1 hour',
      'Tomorrow 10 AM',
      'In 2 days',
      'Next Monday',
    ]);
    presets.forEach((preset) => {
      expect(preset.value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
      expect(new Date(preset.value).getTime()).toBeGreaterThan(Date.now());
    });
  });

  it('formats BDT currency with tabular decimal precision', () => {
    const result = formatMoney('1450.50', 'BDT');
    expect(result).toContain('1,450.50');
  });

  it('identifies same calendar days regardless of hours', () => {
    const date1 = new Date(2026, 10, 18, 9, 0, 0);
    const date2 = new Date(2026, 10, 18, 21, 30, 0);
    const date3 = new Date(2026, 10, 19, 9, 0, 0);
    expect(isSameDay(date1, date2)).toBe(true);
    expect(isSameDay(date1, date3)).toBe(false);
  });
});
