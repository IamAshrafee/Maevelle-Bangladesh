'use client';

import type { ReactNode } from 'react';
import {
  AnimatePresence as MotionAnimatePresence,
  LazyMotion,
  MotionConfig,
  domAnimation,
  m,
  type Transition,
} from 'motion/react';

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

/**
 * Root storefront motion provider using `LazyMotion` + `domAnimation` to keep
 * the shopper bundle lean while honoring OS `prefers-reduced-motion` everywhere.
 */
export function StorefrontMotionProvider({ children }: { readonly children: ReactNode }) {
  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion="user" transition={MAEVELLE_ROW_ENTER}>
        {children}
      </MotionConfig>
    </LazyMotion>
  );
}

/**
 * Smooth editorial row enter/collapse wrapper for Bag and Wishlist lists.
 * Clips strictly while animating height so `:focus-visible` rings never clip at rest.
 */
export function AnimatedListRow({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string | undefined;
}) {
  return (
    <m.div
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
    </m.div>
  );
}

export { MotionAnimatePresence as AnimatePresence, m };
