'use client';

import { type RefObject, useCallback, useEffect, useState } from 'react';
import { cx } from '@/components/ui/classnames';

export type ScrollRailOverflow = {
  readonly left: boolean;
  readonly right: boolean;
};

/**
 * Passively tracks horizontal overflow edges on native `overflow-x: auto` scroll rails.
 *
 * - Never intercepts touch events, wheel events, or native iOS Safari momentum/bounce.
 * - Cleans up `ResizeObserver`, `scroll`, and `resize` listeners reliably on unmount.
 * - Compatible with `ScrollMemoryObserver` `data-scroll-rail` offset restoration.
 */
export function useScrollRailEdges(
  scrollerRef: RefObject<HTMLElement | null>,
  depsKey?: string | number,
  thresholdPx = 4,
): { readonly overflow: ScrollRailOverflow; readonly updateOverflow: () => void } {
  const [overflow, setOverflow] = useState<ScrollRailOverflow>({ left: false, right: false });

  const updateOverflow = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const nextLeft = el.scrollLeft > thresholdPx;
    const nextRight = maxScroll - el.scrollLeft > thresholdPx;
    setOverflow((current) =>
      current.left === nextLeft && current.right === nextRight
        ? current
        : { left: nextLeft, right: nextRight },
    );
  }, [scrollerRef, thresholdPx]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;

    updateOverflow();
    // Re-check once after frame so back-navigation scrollLeft restoration updates fades cleanly.
    const rafId = window.requestAnimationFrame(updateOverflow);
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateOverflow);
    observer?.observe(el);
    el.addEventListener('scroll', updateOverflow, { passive: true });
    window.addEventListener('resize', updateOverflow, { passive: true });

    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      el.removeEventListener('scroll', updateOverflow);
      window.removeEventListener('resize', updateOverflow);
    };
  }, [scrollerRef, updateOverflow, depsKey]);

  return { overflow, updateOverflow };
}

/**
 * Pure GPU-composited (`opacity`) left/right gradient edge masks communicating
 * horizontal scroll depth without intercepting pointer/touch gestures or adding borders.
 */
export function ScrollRailFades({
  overflow,
  leftClassName,
  rightClassName,
  tone = 'surface',
}: {
  readonly overflow: ScrollRailOverflow;
  readonly leftClassName?: string | undefined;
  readonly rightClassName?: string | undefined;
  readonly tone?: 'surface' | 'surface-container-low';
}) {
  const fromLeft =
    tone === 'surface-container-low'
      ? 'from-surface-container-low via-surface-container-low/85'
      : 'from-surface via-surface/85';
  const fromRight =
    tone === 'surface-container-low'
      ? 'from-surface-container-low via-surface-container-low/85'
      : 'from-surface via-surface/85';

  return (
    <>
      <div
        aria-hidden="true"
        data-scroll-fade="left"
        className={cx(
          'pointer-events-none absolute inset-y-0 left-0 z-10 w-8 bg-gradient-to-r to-transparent transition-opacity duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
          fromLeft,
          overflow.left ? 'opacity-100' : 'opacity-0',
          leftClassName,
        )}
      />
      <div
        aria-hidden="true"
        data-scroll-fade="right"
        className={cx(
          'pointer-events-none absolute inset-y-0 right-0 z-10 w-8 bg-gradient-to-l to-transparent transition-opacity duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
          fromRight,
          overflow.right ? 'opacity-100' : 'opacity-0',
          rightClassName,
        )}
      />
    </>
  );
}
