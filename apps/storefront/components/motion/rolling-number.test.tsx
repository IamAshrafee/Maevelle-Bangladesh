import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  MAEVELLE_BADGE_POP_SPRING,
  MAEVELLE_COUNTER_ENTER,
  MAEVELLE_COUNTER_EXIT,
  RollingCountValue,
  RollingNumber,
  computeRollDirection,
  parseNumericValue,
  resolveNumberTransitionMode,
} from './rolling-number';
import { StorefrontMotionProvider } from './storefront-motion';

describe('RollingNumber pure numeric & motion guard helpers', () => {
  it('parses numbers, formatted BDT currency, minus signs, and Bangla digits', () => {
    expect(parseNumericValue(14)).toBe(14);
    expect(parseNumericValue(0)).toBe(0);
    expect(parseNumericValue('৳3,248')).toBe(3248);
    expect(parseNumericValue('−৳250.50')).toBe(-250.5);
    expect(parseNumericValue('৳৩,২৪৮')).toBe(3248);
    expect(parseNumericValue('১৪')).toBe(14);
    expect(parseNumericValue('Unavailable')).toBeNull();
    expect(parseNumericValue(Number.NaN)).toBeNull();
  });

  it('detects upward/downward/neutral roll direction accurately', () => {
    expect(computeRollDirection(14, 15)).toBe(1);
    expect(computeRollDirection(3248, 3480)).toBe(1);
    expect(computeRollDirection(15, 14)).toBe(-1);
    expect(computeRollDirection(3480, 3248)).toBe(-1);
    expect(computeRollDirection(14, 14)).toBe(0);
    expect(computeRollDirection(null, 14)).toBe(0);
    expect(computeRollDirection(14, null)).toBe(0);
  });

  it('blocks rolls on mount, hidden tabs, unchanged values, skeleton resolves, and reduced motion', () => {
    expect(
      resolveNumberTransitionMode({
        hasPrevious: false,
        changed: true,
        isDocumentHidden: false,
        prefersReducedMotion: false,
      }),
    ).toBe('none');

    expect(
      resolveNumberTransitionMode({
        hasPrevious: true,
        changed: false,
        isDocumentHidden: false,
        prefersReducedMotion: false,
      }),
    ).toBe('none');

    expect(
      resolveNumberTransitionMode({
        hasPrevious: true,
        changed: true,
        isDocumentHidden: true,
        prefersReducedMotion: false,
      }),
    ).toBe('none');

    expect(
      resolveNumberTransitionMode({
        hasPrevious: true,
        changed: true,
        isDocumentHidden: false,
        prefersReducedMotion: false,
        fromSkeleton: true,
      }),
    ).toBe('fade');

    expect(
      resolveNumberTransitionMode({
        hasPrevious: true,
        changed: true,
        isDocumentHidden: false,
        prefersReducedMotion: true,
      }),
    ).toBe('fade');

    expect(
      resolveNumberTransitionMode({
        hasPrevious: true,
        changed: true,
        isDocumentHidden: false,
        prefersReducedMotion: false,
      }),
    ).toBe('roll');
  });

  it('uses fast, critically damped counter and badge pop motion tokens', () => {
    expect(MAEVELLE_COUNTER_ENTER.duration).toBeLessThanOrEqual(0.22);
    expect(MAEVELLE_COUNTER_EXIT.duration).toBeLessThanOrEqual(0.14);
    const ratio =
      MAEVELLE_BADGE_POP_SPRING.damping /
      (2 * Math.sqrt(MAEVELLE_BADGE_POP_SPRING.stiffness * MAEVELLE_BADGE_POP_SPRING.mass));
    expect(ratio).toBeGreaterThanOrEqual(0.9);
  });
});

describe('RollingNumber & RollingCountValue SSR output', () => {
  it('renders a single accessible sr-only readout with GPU translate3d digit reels', () => {
    const html = renderToStaticMarkup(
      <StorefrontMotionProvider>
        <RollingNumber align="right" minWidthClassName="min-w-[8ch]" value="৳3,248" />
      </StorefrontMotionProvider>,
    );

    expect(html).toContain('tabular-nums');
    expect(html).toContain('min-w-[8ch]');
    expect(html).toContain('<span class="sr-only">৳3,248</span>');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('translate3d(0, -30%, 0)'); // 3
    expect(html).toContain('translate3d(0, -20%, 0)'); // 2
    expect(html).toContain('translate3d(0, -40%, 0)'); // 4
    expect(html).toContain('translate3d(0, -80%, 0)'); // 8
    expect(html).toContain('motion-reduce:transition-none');
  });

  it('clamps RollingCountValue display above max while keeping rolling digit reel SSR clean', () => {
    const html = renderToStaticMarkup(
      <StorefrontMotionProvider>
        <RollingCountValue count={120} max={99} />
      </StorefrontMotionProvider>,
    );

    expect(html).toContain('<span class="sr-only">99+</span>');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('translate3d(0, -90%, 0)');
  });

  it('sizes digit reels to the active glyph instead of 1ch and supports proportional + strikethrough modes', () => {
    const html = renderToStaticMarkup(
      <StorefrontMotionProvider>
        <RollingNumber align="left" numerals="proportional" strikethrough value="৳1,950" />
      </StorefrontMotionProvider>,
    );

    expect(html).not.toContain('w-[1ch]');
    expect(html).toContain('proportional-nums');
    expect(html).toContain('overflow-y-clip');
    expect(html).toContain('invisible inline-block');
    expect(html).toContain('bg-current');
  });
});
