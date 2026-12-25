'use client';

import { type ReactNode, useEffect, useRef, useState } from 'react';
import { cx } from '@/components/ui/classnames';

/** Default wait before revealing a loading skeleton so fast/cached transitions never flash. */
export const DEFAULT_LOADING_DELAY_MS = 180;

/** Minimum visible hold once a skeleton appears so it never snaps in and out for one frame. */
export const DEFAULT_MIN_DISPLAY_MS = 250;

export interface DelayedLoadingOptions {
  /** Milliseconds to wait before showing loading UI (default: 180ms). */
  readonly delayMs?: number | undefined;
  /** Minimum milliseconds to keep loading UI visible once revealed (default: 250ms). */
  readonly minDisplayMs?: number | undefined;
}

/**
 * SSR-safe anti-flash hook for loading indicators and skeletons.
 *
 * - Returns `false` during SSR and until `active` stays `true` longer than `delayMs`.
 * - Once visible, stays `true` for at least `minDisplayMs` so slow responses settle calmly
 *   instead of popping in for a single frame and snapping away.
 */
export function useDelayedLoading(
  active: boolean,
  options?: DelayedLoadingOptions,
): boolean {
  const delayMs = options?.delayMs ?? DEFAULT_LOADING_DELAY_MS;
  const minDisplayMs = options?.minDisplayMs ?? DEFAULT_MIN_DISPLAY_MS;

  const [visible, setVisible] = useState(false);
  const shownAtRef = useRef<number | null>(null);
  const showTimerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const clearShow = () => {
      if (showTimerRef.current !== null) {
        window.clearTimeout(showTimerRef.current);
        showTimerRef.current = null;
      }
    };
    const clearHide = () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    };

    if (active) {
      clearHide();
      if (visible || shownAtRef.current !== null) {
        return;
      }
      showTimerRef.current = window.setTimeout(() => {
        showTimerRef.current = null;
        shownAtRef.current = Date.now();
        setVisible(true);
      }, delayMs);
      return () => {
        clearShow();
      };
    }

    clearShow();
    if (!visible && shownAtRef.current === null) {
      return;
    }

    const elapsed = shownAtRef.current === null ? minDisplayMs : Date.now() - shownAtRef.current;
    const remaining = Math.max(0, minDisplayMs - elapsed);

    if (remaining === 0) {
      shownAtRef.current = null;
      setVisible(false);
      return;
    }

    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null;
      shownAtRef.current = null;
      setVisible(false);
    }, remaining);

    return () => {
      clearHide();
    };
  }, [active, delayMs, minDisplayMs, visible]);

  useEffect(() => {
    return () => {
      if (showTimerRef.current !== null) window.clearTimeout(showTimerRef.current);
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    };
  }, []);

  return visible;
}

export interface DelayedFallbackProps extends DelayedLoadingOptions {
  readonly children: ReactNode;
  readonly className?: string | undefined;
  /** Optional minimum height class to preserve vertical rhythm before the fallback appears. */
  readonly placeholderClassName?: string | undefined;
}

/**
 * Delays rendering cold-load skeletons until a route or async boundary exceeds
 * the anti-flash threshold (`180ms` by default). Fast cache hits and prefetched
 * routes transition directly to final content with zero skeleton flash.
 */
export function DelayedFallback({
  children,
  className,
  delayMs = DEFAULT_LOADING_DELAY_MS,
  minDisplayMs = DEFAULT_MIN_DISPLAY_MS,
  placeholderClassName,
}: DelayedFallbackProps) {
  const showFallback = useDelayedLoading(true, { delayMs, minDisplayMs });

  if (!showFallback) {
    return placeholderClassName ? (
      <div aria-hidden="true" className={placeholderClassName} />
    ) : null;
  }

  return (
    <div
      className={cx(
        'animate-in fade-in duration-150 ease-out motion-reduce:animate-none',
        className,
      )}
    >
      {children}
    </div>
  );
}
