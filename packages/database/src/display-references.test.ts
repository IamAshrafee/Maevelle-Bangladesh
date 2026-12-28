import { describe, expect, it, vi } from 'vitest';
import { normalizeDisplayReference, parseOrderDisplayReference } from '@maevelle/contracts';
import {
  DISPLAY_REFERENCE_ALPHABET,
  DISPLAY_REFERENCE_PREFIXES,
  generateDisplayReference,
  reserveDisplayReference,
} from './display-references.js';

describe('display reference foundation', () => {
  it('generates the specified human-readable alphabet for every entity kind', () => {
    expect(DISPLAY_REFERENCE_ALPHABET).not.toMatch(/[AEIOULSZO0125]/);
    for (const [kind, prefix] of Object.entries(DISPLAY_REFERENCE_PREFIXES)) {
      for (let n = 0; n < 50; n++) {
        const ref = generateDisplayReference(kind as keyof typeof DISPLAY_REFERENCE_PREFIXES);
        expect(ref).toMatch(new RegExp(`^${prefix}-[${DISPLAY_REFERENCE_ALPHABET}]{7}$`));
      }
    }
  });
  it('normalizes case, whitespace and hyphens', () => {
    expect(normalizeDisplayReference(' ord - bcd 346 ')).toBe('ORDBCD346');
    expect(parseOrderDisplayReference(' ord bcdfghj ')).toBe('ORD-BCDFGHJ');
    expect(parseOrderDisplayReference('ORD-2026-000001')).toBeNull();
    expect(parseOrderDisplayReference('CUS-BCDFGHJ')).toBeNull();
    expect(parseOrderDisplayReference('ORD-BCDFGHJKMNPQ')).toBeNull();
  });
  it('retries only reported collisions and fails after a bounded number of attempts', async () => {
    const reserve = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce('reserved');
    await expect(reserveDisplayReference('order', reserve)).resolves.toBe('reserved');
    expect(reserve).toHaveBeenCalledTimes(2);
    const alwaysCollides = vi.fn().mockResolvedValue(null);
    await expect(reserveDisplayReference('order', alwaysCollides)).rejects.toThrow(
      'eight attempts',
    );
    expect(alwaysCollides).toHaveBeenCalledTimes(8);
    const error = new Error('database unavailable');
    const fails = vi.fn().mockRejectedValue(error);
    await expect(reserveDisplayReference('order', fails)).rejects.toBe(error);
    expect(fails).toHaveBeenCalledTimes(1);
  });
});
