'use client';

import type { ReactNode } from 'react';
import {
  animate,
  AnimatePresence as MotionAnimatePresence,
  LayoutGroup as MotionLayoutGroup,
  LazyMotion,
  MotionConfig,
  m,
  type AnimationPlaybackControls,
  type Transition,
} from 'motion/react';
import { cx } from '@/components/ui/classnames';
import {
  MAEVELLE_BADGE_POP_SPRING,
  MAEVELLE_COUNTER_ENTER,
  MAEVELLE_COUNTER_EXIT,
  MAEVELLE_REDUCED_TRANSITION,
  RollingCountValue,
  RollingNumber,
  useResolvedFromSkeleton,
  type NumberTransitionMode,
  type RollDirection,
} from './rolling-number';

/**
 * Unified Maevelle Tactile Micro-Motion Grammar
 *
 * - Press feedback: CSS-first asymmetric utilities (`press-cta`, `press-icon`,
 *   `press-chip`, `press-link`, `press-row`, `press-card`) in `styles/theme.css`
 *   (45ms ease-out press-in, 170–200ms composed release, zero JS overhead).
 * - Selection glide: `MAEVELLE_INDICATOR_SPRING` (critically damped, zero overshoot).
 * - Numeric roll: `MAEVELLE_COUNTER_ENTER` / `MAEVELLE_COUNTER_EXIT` via `RollingNumber`.
 * - Disclosure & lists: `MAEVELLE_EASE` / `MAEVELLE_EXIT_EASE` / `MAEVELLE_COLLAPSE_*`.
 * - Reduced motion: `MotionConfig reducedMotion="user"` + `MAEVELLE_REDUCED_TRANSITION`.
 */

/** Matches `--ease-sheet-in` in `styles/theme.css`. */
export const MAEVELLE_EASE = [0.22, 1, 0.36, 1] as const;

/** Matches `--ease-sheet-out` in `styles/theme.css`. */
export const MAEVELLE_EXIT_EASE = [0.4, 0, 1, 1] as const;

/** Calm, critically damped spring (no cartoonish overshoot). */
export const MAEVELLE_SPRING = {
  type: 'spring' as const,
  stiffness: 390,
  damping: 33,
  mass: 0.78,
} satisfies Transition;

/** Velocity-aware, near-critical spring for lightbox zoom/pan/dismiss settles. */
export const MAEVELLE_LIGHTBOX_SPRING = {
  type: 'spring' as const,
  stiffness: 380,
  damping: 35,
  mass: 0.85,
} satisfies Transition;

/** Crisp indicator glide spring for `layoutId` pills, rings, and tabs. */
export const MAEVELLE_INDICATOR_SPRING = {
  type: 'spring' as const,
  stiffness: 430,
  damping: 36,
  mass: 0.72,
} satisfies Transition;

export const MAEVELLE_TOAST_EXIT = {
  duration: 0.19,
  ease: MAEVELLE_EXIT_EASE,
} satisfies Transition;

export const MAEVELLE_ROW_ENTER = {
  duration: 0.24,
  ease: MAEVELLE_EASE,
} satisfies Transition;

export const MAEVELLE_ROW_EXIT = {
  duration: 0.22,
  ease: MAEVELLE_EXIT_EASE,
} satisfies Transition;

export const MAEVELLE_COLLAPSE_ENTER = {
  duration: 0.26,
  ease: MAEVELLE_EASE,
} satisfies Transition;

export const MAEVELLE_COLLAPSE_EXIT = {
  duration: 0.2,
  ease: MAEVELLE_EXIT_EASE,
} satisfies Transition;

export const MAEVELLE_MEDIA_FADE = {
  duration: 0.22,
  ease: MAEVELLE_EASE,
} satisfies Transition;

/**
 * Dynamically imports Motion's `domMax` feature bundle off the critical initial
 * hydration path while unlocking full `layout` and `layoutId` shared-element projection.
 */
const loadMotionFeatures = () => import('./motion-features').then((mod) => mod.domMax);

/**
 * Root storefront motion provider using async `LazyMotion` (`domMax`, strict mode)
 * so the shopper bundle stays lean while enabling shared-element spatial transitions
 * and honoring OS `prefers-reduced-motion` everywhere.
 */
export function StorefrontMotionProvider({ children }: { readonly children: ReactNode }) {
  return (
    <LazyMotion features={loadMotionFeatures} strict>
      <MotionConfig reducedMotion="user" transition={MAEVELLE_ROW_ENTER}>
        {children}
      </MotionConfig>
    </LazyMotion>
  );
}

/**
 * Smooth editorial row enter/collapse wrapper for Bag, Wishlist, and Coupon lists.
 * Clips strictly while animating height so `:focus-visible` rings never clip at rest.
 * Pass `as="li"` when used directly inside semantic `<ul>` / `<ol>` lists.
 */
export function AnimatedListRow({
  children,
  className,
  as = 'div',
}: {
  readonly children: ReactNode;
  readonly className?: string | undefined;
  readonly as?: 'div' | 'li';
}) {
  const Component = as === 'li' ? m.li : m.div;

  return (
    <Component
      animate={{
        opacity: 1,
        height: 'auto',
        scale: 1,
        transitionEnd: { overflow: 'visible' },
      }}
      className={className}
      exit={{
        opacity: 0,
        height: 0,
        scale: 0.985,
        overflow: 'hidden',
        transition: MAEVELLE_ROW_EXIT,
      }}
      initial={{ opacity: 0, height: 0, scale: 0.985, overflow: 'hidden' }}
      layout="position"
      transition={MAEVELLE_ROW_ENTER}
    >
      {children}
    </Component>
  );
}

/**
 * Silky height + opacity collapse wrapper for accordions, disclosures, and conditional panels.
 *
 * - Uses `AnimatePresence initial={false}` so panels already open during SSR render
 *   immediately visible (zero LCP or hydration pop).
 * - Clips `overflow: hidden` strictly while transitioning and restores `overflow: visible`
 *   via `transitionEnd` so `:focus-visible` outlines, shadows, and popovers never clip at rest.
 */
export function MotionCollapse({
  open,
  children,
  id,
  className,
  innerClassName,
}: {
  readonly open: boolean;
  readonly children: ReactNode;
  readonly id?: string | undefined;
  readonly className?: string | undefined;
  readonly innerClassName?: string | undefined;
}) {
  return (
    <MotionAnimatePresence initial={false}>
      {open ? (
        <m.div
          key="motion-collapse-content"
          id={id}
          initial={{ height: 0, opacity: 0, overflow: 'hidden' }}
          animate={{
            height: 'auto',
            opacity: 1,
            transition: MAEVELLE_COLLAPSE_ENTER,
            transitionEnd: { overflow: 'visible' },
          }}
          exit={{
            height: 0,
            opacity: 0,
            overflow: 'hidden',
            transition: MAEVELLE_COLLAPSE_EXIT,
          }}
          className={className}
        >
          {innerClassName ? <div className={innerClassName}>{children}</div> : children}
        </m.div>
      ) : null}
    </MotionAnimatePresence>
  );
}

/**
 * Sibling shared-element indicator layer for tabs, pills, swatches, and active rings.
 * Always mount inside a scoped `<LayoutGroup id="...">` and keep text/labels in a
 * separate element (`relative z-10`) so transforms never distort typography.
 */
export function MotionIndicator({
  layoutId,
  className,
  positionClassName = 'inset-0',
  transition = MAEVELLE_INDICATOR_SPRING,
}: {
  readonly layoutId: string;
  readonly className?: string | undefined;
  /** Positioning utilities (defaults to `'inset-0'`; pass `'inset-x-3 bottom-0.5'` for underlines). */
  readonly positionClassName?: string | undefined;
  readonly transition?: Transition | undefined;
}) {
  return (
    <m.span
      aria-hidden="true"
      className={cx('pointer-events-none absolute', positionClassName, className)}
      layoutId={layoutId}
      transition={transition}
    />
  );
}

/**
 * Subtle rotating wrapper for disclosure chevrons synced to `MAEVELLE_EASE`.
 * Automatically suppresses transform animation under `prefers-reduced-motion: reduce`.
 */
export function MotionChevron({
  open,
  children,
  className,
}: {
  readonly open: boolean;
  readonly children: ReactNode;
  readonly className?: string | undefined;
}) {
  return (
    <m.span
      aria-hidden="true"
      animate={{ rotate: open ? 180 : 0 }}
      className={cx('inline-flex shrink-0 items-center justify-center', className)}
      initial={false}
      transition={{ duration: 0.2, ease: MAEVELLE_EASE }}
    >
      {children}
    </m.span>
  );
}

/**
 * Zero-layout-shift direction-aware numeric swap for quantity steppers and counters.
 * Renders SSR content at full opacity (`initial={false}`) and exposes one clean SR label.
 */
export function MotionCount({
  value,
  numericValue,
  fromSkeleton,
  className,
}: {
  readonly value: string | number;
  readonly numericValue?: number | null | undefined;
  readonly fromSkeleton?: boolean | undefined;
  readonly className?: string | undefined;
}) {
  return (
    <RollingNumber
      className={className}
      fromSkeleton={fromSkeleton}
      numericValue={numericValue}
      value={value}
    />
  );
}

export {
  animate,
  MotionAnimatePresence as AnimatePresence,
  MotionLayoutGroup as LayoutGroup,
  MAEVELLE_BADGE_POP_SPRING,
  MAEVELLE_COUNTER_ENTER,
  MAEVELLE_COUNTER_EXIT,
  MAEVELLE_REDUCED_TRANSITION,
  RollingCountValue,
  RollingNumber,
  useResolvedFromSkeleton,
  m,
  type AnimationPlaybackControls,
  type NumberTransitionMode,
  type RollDirection,
};
