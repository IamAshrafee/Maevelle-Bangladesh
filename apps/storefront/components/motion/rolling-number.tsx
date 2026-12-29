'use client';

import { useEffect, useRef, useState } from 'react';
import { type Transition } from 'motion/react';
import { cx } from '@/components/ui/classnames';

/** Shared ease curves kept local to avoid circular imports with storefront-motion.tsx. */
const COUNTER_EASE = [0.22, 1, 0.36, 1] as const;
const COUNTER_EXIT_EASE = [0.4, 0, 1, 1] as const;

export const MAEVELLE_COUNTER_ENTER = {
  duration: 0.18,
  ease: COUNTER_EASE,
} satisfies Transition;

export const MAEVELLE_COUNTER_EXIT = {
  duration: 0.11,
  ease: COUNTER_EXIT_EASE,
} satisfies Transition;

export const MAEVELLE_REDUCED_TRANSITION = {
  duration: 0.12,
  ease: COUNTER_EASE,
} satisfies Transition;

export const MAEVELLE_BADGE_POP_SPRING = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 36,
  mass: 0.65,
} satisfies Transition;

export type RollDirection = -1 | 0 | 1;
export type NumberTransitionMode = 'none' | 'fade' | 'roll';

const BANGLA_DIGIT_OFFSET = 0x09e6;

function normalizeNumericDigits(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code >= BANGLA_DIGIT_OFFSET && code <= BANGLA_DIGIT_OFFSET + 9) {
      out += String(code - BANGLA_DIGIT_OFFSET);
    } else {
      out += raw[i];
    }
  }
  return out;
}

/**
 * Extracts a numeric value from plain numbers or formatted currency strings
 * (e.g. `14`, `"৳3,248"`, `"−৳250.50"`, `"৳৩,২৪৮"`).
 * Returns `null` when no parseable numeric magnitude is present.
 */
export function parseNumericValue(input: string | number): number | null {
  if (typeof input === 'number') {
    return Number.isFinite(input) ? input : null;
  }
  const normalized = normalizeNumericDigits(input)
    .replace(/\u2212/g, '-') // Unicode minus sign → ASCII hyphen-minus
    .replace(/,/g, '')
    .trim();
  // Match optional sign even when a currency symbol sits between sign and digits (e.g. "−৳250.50").
  const match = normalized.match(/(-)?(?:\s*[^\d\s-])*\s*(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const parsed = Number.parseFloat(`${match[1] ?? ''}${match[2]}`);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Computes vertical roll direction between two committed numeric values:
 * - `1`: increased (new value enters from below, old exits upward)
 * - `-1`: decreased (new value enters from above, old exits downward)
 * - `0`: unchanged or non-numeric
 */
export function computeRollDirection(
  prevNumeric: number | null,
  nextNumeric: number | null,
): RollDirection {
  if (prevNumeric === null || nextNumeric === null || prevNumeric === nextNumeric) {
    return 0;
  }
  return nextNumeric > prevNumeric ? 1 : -1;
}

/**
 * Determines how a number display should transition on update:
 * - `'none'`: initial mount, unchanged value, or backgrounded tab (prevents wake storms).
 * - `'fade'`: resolving out of an `InlineTokenSkeleton` or when reduced motion is active.
 * - `'roll'`: committed value → new committed value while tab is visible.
 */
export function resolveNumberTransitionMode(params: {
  readonly hasPrevious: boolean;
  readonly changed: boolean;
  readonly isDocumentHidden: boolean;
  readonly prefersReducedMotion: boolean;
  readonly fromSkeleton?: boolean;
}): NumberTransitionMode {
  if (!params.hasPrevious || !params.changed || params.isDocumentHidden) {
    return 'none';
  }
  if (params.fromSkeleton || params.prefersReducedMotion) {
    return 'fade';
  }
  return 'roll';
}

export type RollingNumberProps = {
  /** Formatted display value (e.g. `14`, `"৳3,248"`, `"−৳250"`). */
  readonly value: string | number;
  /** Optional raw numeric magnitude kept for API compatibility. */
  readonly numericValue?: number | null | undefined;
  /** Kept for API compatibility; single-node updates never roll or flash. */
  readonly fromSkeleton?: boolean | undefined;
  readonly className?: string | undefined;
  /** Reserved `min-w` utility (e.g. `min-w-[8ch]`) to keep adjacent chrome completely still. */
  readonly minWidthClassName?: string | undefined;
  /** Horizontal alignment inside the reserved readout box. */
  readonly align?: 'left' | 'center' | 'right' | undefined;
  /** Numeral width mode: `'tabular'` prevents horizontal jitter in columns/steppers;
   * `'proportional'` gives standalone display prices tighter, natural digit spacing. */
  readonly numerals?: 'tabular' | 'proportional' | undefined;
  /** Draws a continuous strikethrough across the visible reel (native CSS `line-through`
   * on an ancestor does not propagate into `inline-flex` boxes). */
  readonly strikethrough?: boolean | undefined;
  /** Optional accessible override (defaults to visible text). */
  readonly ariaLabel?: string | undefined;
};

const LATIN_DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
const BANGLA_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const;

type ReelPart =
  | { readonly kind: 'digit'; readonly key: string; readonly digit: number; readonly bangla: boolean }
  | { readonly kind: 'static'; readonly key: string; readonly char: string };

/**
 * Splits a formatted display string into right-aligned keyed parts so changing
 * digit count (e.g. `9` → `10` or `৳950` → `৳1,900`) keeps existing place-value
 * reels mounted and smoothly rolling in place instead of remounting.
 */
function splitIntoReelParts(text: string): ReelPart[] {
  const parts: ReelPart[] = [];
  let digitPlace = 0;
  let staticIndex = 0;

  for (let i = text.length - 1; i >= 0; i--) {
    const char = text[i]!;
    const code = char.charCodeAt(0);
    if (code >= 48 && code <= 57) {
      parts.push({ kind: 'digit', key: `d-${digitPlace++}`, digit: code - 48, bangla: false });
    } else if (code >= BANGLA_DIGIT_OFFSET && code <= BANGLA_DIGIT_OFFSET + 9) {
      parts.push({
        kind: 'digit',
        key: `d-${digitPlace++}`,
        digit: code - BANGLA_DIGIT_OFFSET,
        bangla: true,
      });
    } else {
      parts.push({ kind: 'static', key: `s-${staticIndex++}-${char}`, char });
    }
  }

  parts.reverse();
  return parts;
}

/**
 * Zero-CLS, zero-ghosting vertical odometer reel for prices, totals, steppers, and counts.
 *
 * - Each digit uses a single GPU-composited `translate3d` reel of 0–9 (or ০–৯).
 * - Zero `AnimatePresence` or `key={value}` remounts: rapid taps smoothly interrupt
 *   and retarget mid-flight with zero overlapping/ghosting DOM nodes.
 * - Zero bounce: uses calm critically damped `cubic-bezier(0.22, 1, 0.36, 1)`.
 * - Zero second-flicker: if server confirmation matches the optimistic value,
 *   the transform does not change and no animation runs.
 * - Respects `prefers-reduced-motion: reduce` via `motion-reduce:transition-none`.
 */
export function RollingNumber({
  value,
  fromSkeleton = false,
  className,
  minWidthClassName,
  align = 'center',
  numerals = 'tabular',
  strikethrough = false,
  ariaLabel,
}: RollingNumberProps) {
  const displayText = String(value);
  const parts = splitIntoReelParts(displayText);

  const alignClass =
    align === 'right'
      ? 'justify-end text-right'
      : align === 'left'
        ? 'justify-start text-left'
        : 'justify-center text-center';

  const numeralClass =
    numerals === 'proportional' ? 'proportional-nums lining-nums' : 'tabular-nums lining-nums';

  return (
    <span
      className={cx(
        'relative inline-flex items-center align-baseline leading-[1.15]',
        numeralClass,
        alignClass,
        minWidthClassName,
        className,
      )}
    >
      <span className="sr-only">{ariaLabel ?? displayText}</span>
      <span
        aria-hidden="true"
        className="relative inline-flex h-[1.15em] select-none items-start overflow-x-visible overflow-y-clip leading-[1.15em]"
      >
        {parts.map((part) => {
          if (part.kind === 'static') {
            return (
              <span key={part.key} className="inline-block h-[1.15em] whitespace-pre leading-[1.15em]">
                {part.char}
              </span>
            );
          }

          const strip = part.bangla ? BANGLA_DIGITS : LATIN_DIGITS;
          const activeGlyph = strip[part.digit]!;
          return (
            <span
              key={part.key}
              className="relative inline-block h-[1.15em] overflow-x-visible overflow-y-clip leading-[1.15em]"
            >
              {/* Invisible active-digit sizer locks column width to the glyph's exact
                  rendered advance (respecting font-variant-numeric, letter-spacing, weight,
                  and Latin/Bangla metrics) instead of `1ch` which ignores negative tracking
                  and inflates narrow/Bangla digits. */}
              <span className="invisible inline-block h-[1.15em] leading-[1.15em]">
                {activeGlyph}
              </span>
              <span
                className={cx(
                  'absolute inset-x-0 top-0 flex flex-col items-center will-change-transform',
                  fromSkeleton
                    ? 'transition-none'
                    : 'transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
                )}
                style={{ transform: `translate3d(0, -${part.digit * 10}%, 0)` }}
              >
                {strip.map((glyph) => (
                  <span key={glyph} className="block h-[1.15em] text-center leading-[1.15em]">
                    {glyph}
                  </span>
                ))}
              </span>
            </span>
          );
        })}
        {strikethrough ? (
          <span className="pointer-events-none absolute inset-x-0 top-[53%] h-[max(1px,0.07em)] -translate-y-1/2 bg-current" />
        ) : null}
      </span>
    </span>
  );
}

/**
 * Tiny client leaf that remembers whether an adjacent `InlineTokenSkeleton` was
 * just shown, so the very first committed numeric value lands cleanly without rolling.
 */
export function useResolvedFromSkeleton(loading: boolean): boolean {
  const wasLoadingRef = useRef(loading);
  const [justResolved, setJustResolved] = useState(false);

  useEffect(() => {
    if (loading) {
      wasLoadingRef.current = true;
      setJustResolved(false);
      return;
    }
    if (wasLoadingRef.current) {
      wasLoadingRef.current = false;
      setJustResolved(true);
      const timer = window.setTimeout(() => setJustResolved(false), 260);
      return () => window.clearTimeout(timer);
    }
  }, [loading]);

  return justResolved;
}

/**
 * Smooth rolling count readout for fixed `CountBadge` pills.
 * Reuses the zero-ghosting odometer reel directly with zero remounting or scale bounce.
 */
export function RollingCountValue({
  count,
  max = 99,
}: {
  readonly count: number;
  readonly max?: number;
}) {
  const label = count > max ? `${max}+` : String(count);

  return (
    <span className="inline-flex items-center justify-center leading-none">
      <RollingNumber numericValue={count} value={label} />
    </span>
  );
}
