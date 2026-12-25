'use client';

import { useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  m,
  useReducedMotion,
  type Transition,
} from 'motion/react';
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

function readDocumentHidden(): boolean {
  return typeof document !== 'undefined' && document.hidden === true;
}

export type RollingNumberProps = {
  /** Formatted display value (e.g. `14`, `"৳3,248"`, `"−৳250"`). */
  readonly value: string | number;
  /** Optional raw numeric magnitude for direction detection (defaults to parsing `value`). */
  readonly numericValue?: number | null | undefined;
  /** Set true on the render immediately resolving from an `InlineTokenSkeleton` to suppress vertical roll. */
  readonly fromSkeleton?: boolean | undefined;
  readonly className?: string | undefined;
  /** Reserved `min-w` utility (e.g. `min-w-[8ch]`) to keep adjacent chrome completely still. */
  readonly minWidthClassName?: string | undefined;
  /** Horizontal alignment inside the clipped grid cell. */
  readonly align?: 'left' | 'center' | 'right' | undefined;
  /** Optional accessible override (defaults to `String(value)`). */
  readonly ariaLabel?: string | undefined;
};

/**
 * Zero-CLS, direction-aware numeric transition primitive.
 *
 * - Never rolls on mount/SSR hydration or first resolution from an `InlineTokenSkeleton`.
 * - Suppresses queued animations while `document.hidden` (safe with cross-tab sync).
 * - Exposes a single clean `sr-only` readout so screen readers never hear duplicate digits.
 * - Automatically collapses vertical travel to an opacity crossfade under `prefers-reduced-motion`.
 */
export function RollingNumber({
  value,
  numericValue,
  fromSkeleton = false,
  className,
  minWidthClassName,
  align = 'center',
  ariaLabel,
}: RollingNumberProps) {
  const prefersReduced = Boolean(useReducedMotion());
  const displayText = String(value);
  const parsedNumeric = numericValue !== undefined ? numericValue : parseNumericValue(value);

  const prevRef = useRef<{
    text: string;
    numeric: number | null;
    direction: RollDirection;
    mode: NumberTransitionMode;
    wasFromSkeleton: boolean;
  }>({
    text: displayText,
    numeric: parsedNumeric,
    direction: 0,
    mode: 'none',
    wasFromSkeleton: fromSkeleton,
  });

  // Compute transition synchronously for the current render so AnimatePresence
  // receives the exact entering/exiting direction before paint.
  const prev = prevRef.current;
  const changed = prev.text !== displayText;
  const isHidden = readDocumentHidden();

  let direction = prev.direction;
  let mode = prev.mode;
  if (changed) {
    mode = resolveNumberTransitionMode({
      hasPrevious: true,
      changed: true,
      isDocumentHidden: isHidden,
      prefersReducedMotion: prefersReduced,
      fromSkeleton: fromSkeleton || prev.wasFromSkeleton,
    });
    direction = mode === 'roll' ? computeRollDirection(prev.numeric, parsedNumeric) : 0;
  }

  useEffect(() => {
    prevRef.current = {
      text: displayText,
      numeric: parsedNumeric,
      direction,
      mode,
      wasFromSkeleton: fromSkeleton,
    };
  }, [displayText, parsedNumeric, direction, mode, fromSkeleton]);

  const shouldRoll = mode === 'roll' && direction !== 0;
  const shouldFade = mode === 'fade' || (mode === 'roll' && direction === 0);
  const enterY = shouldRoll ? (direction > 0 ? '0.38em' : '-0.38em') : 0;
  const exitY = shouldRoll ? (direction > 0 ? '-0.38em' : '0.38em') : 0;

  const alignClass =
    align === 'right'
      ? 'justify-items-end text-right'
      : align === 'left'
        ? 'justify-items-start text-left'
        : 'justify-items-center text-center';

  // Fast path: when tab is hidden or no animation should run on a swap, render quietly without flight.
  const skipAnimation = mode === 'none' && changed;

  return (
    <span
      className={cx(
        'relative inline-grid items-center overflow-hidden py-[0.06em] -my-[0.06em] align-baseline tabular-nums lining-nums leading-[inherit]',
        alignClass,
        minWidthClassName,
        className,
      )}
    >
      <span className="sr-only">{ariaLabel ?? displayText}</span>
      {skipAnimation ? (
        <span aria-hidden="true" className="col-start-1 row-start-1 inline-block whitespace-nowrap">
          {displayText}
        </span>
      ) : (
        <AnimatePresence custom={direction} initial={false} mode="popLayout">
          <m.span
            key={displayText}
            aria-hidden="true"
            custom={direction}
            animate={{ opacity: 1, y: 0 }}
            className="col-start-1 row-start-1 inline-block whitespace-nowrap"
            exit={
              shouldRoll
                ? { opacity: 0, y: exitY, transition: MAEVELLE_COUNTER_EXIT }
                : shouldFade
                  ? { opacity: 0, transition: MAEVELLE_REDUCED_TRANSITION }
                  : { opacity: 0, transition: { duration: 0.01 } }
            }
            initial={
              shouldRoll
                ? { opacity: 0, y: enterY }
                : shouldFade
                  ? { opacity: 0 }
                  : false
            }
            transition={shouldRoll ? MAEVELLE_COUNTER_ENTER : MAEVELLE_REDUCED_TRANSITION}
          >
            {displayText}
          </m.span>
        </AnimatePresence>
      )}
    </span>
  );
}

/**
 * Tiny client leaf that remembers whether an adjacent `InlineTokenSkeleton` was
 * just shown, so the very first committed numeric value crossfades quietly instead
 * of rolling vertically.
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
 * Subtle damped micro-pop + direction-aware rolling count for fixed `CountBadge` pills.
 * Stays strictly inside the badge's existing positioned geometry and skips pop/roll on
 * mount, when `document.hidden`, or when `prefers-reduced-motion: reduce`.
 */
export function RollingCountValue({
  count,
  max = 99,
}: {
  readonly count: number;
  readonly max?: number;
}) {
  const prefersReduced = Boolean(useReducedMotion());
  const prevCountRef = useRef(count);
  const [popKey, setPopKey] = useState(0);

  useEffect(() => {
    const prev = prevCountRef.current;
    prevCountRef.current = count;
    if (prev === count || prefersReduced || readDocumentHidden()) return;
    setPopKey((k) => k + 1);
  }, [count, prefersReduced]);

  const label = count > max ? `${max}+` : String(count);

  return (
    <m.span
      key={popKey}
      animate={{ scale: 1 }}
      className="inline-flex items-center justify-center leading-none"
      initial={popKey === 0 || prefersReduced ? false : { scale: 1.16 }}
      transition={MAEVELLE_BADGE_POP_SPRING}
    >
      <RollingNumber numericValue={count} value={label} />
    </m.span>
  );
}
