'use client';

import { useEffect, useRef, useState } from 'react';
import { cx } from '@/components/ui/classnames';

export type ActivityBarProps = {
  /** Whether a background refresh or mutation is currently running. */
  readonly active: boolean;
  /** Optional accessible announcement spoken while active. */
  readonly activeLabel?: string | undefined;
  /** Optional extra classes for positioning overrides. */
  readonly className?: string | undefined;
  /** Optional accessible announcement spoken when an active cycle finishes cleanly. */
  readonly doneLabel?: string | undefined;
  /** Edge of the relative parent container to pin the hairline progress bar to. */
  readonly placement?: 'bottom' | 'top' | undefined;
};

/**
 * Zero-layout-shift hairline trickle progress bar used internally by the single global
 * `<NavigationProgress />` top loading bar. Feature surfaces (pages, cards, sheets) should
 * use `<TopProgressActivity />` from `@/components/navigation/navigation-progress-store`
 * instead of rendering duplicate local progress bars.
 */
export function ActivityBar({
  active,
  activeLabel = 'Checking latest updates…',
  className,
  doneLabel = 'Updated.',
  placement = 'bottom',
}: ActivityBarProps) {
  const wasActiveRef = useRef(false);
  const [phase, setPhase] = useState<'idle' | 'running' | 'complete' | 'fading'>(() =>
    active ? 'running' : 'idle',
  );
  const [progress, setProgress] = useState<number>(() => (active ? 0.14 : 0));

  useEffect(() => {
    if (active) {
      wasActiveRef.current = true;
      setPhase('running');
      setProgress(0.14);

      const frame = window.requestAnimationFrame(() => {
        setProgress(0.32);
      });

      const interval = window.setInterval(() => {
        setProgress((current) => {
          if (current >= 0.92) return current;
          const remaining = 0.94 - current;
          return Math.min(0.92, current + Math.max(0.015, remaining * 0.24));
        });
      }, 280);

      return () => {
        window.cancelAnimationFrame(frame);
        window.clearInterval(interval);
      };
    }

    if (!wasActiveRef.current) return;
    wasActiveRef.current = false;
    setPhase('complete');
    setProgress(1);

    // Hold briefly at 100%, fade out while still full width, then silently reset.
    const fadeTimer = window.setTimeout(() => {
      setPhase('fading');
    }, 180);
    const resetTimer = window.setTimeout(() => {
      setPhase('idle');
      setProgress(0);
    }, 500);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(resetTimer);
    };
  }, [active]);

  const visible = phase === 'running' || phase === 'complete';

  return (
    <>
      <div
        aria-hidden="true"
        className={cx(
          'pointer-events-none absolute inset-x-0 h-[2.5px] overflow-hidden transition-opacity duration-300 ease-out',
          placement === 'top' ? 'top-0' : '-bottom-px',
          visible ? 'bg-primary/10 opacity-100' : 'opacity-0',
          className,
        )}
      >
        <div
          className={cx(
            'activity-bar-fill relative h-full w-full rounded-full transition-[transform,opacity]',
            phase === 'running' &&
              'activity-bar-fill-running duration-350 ease-[cubic-bezier(0.22,1,0.36,1)]',
            (phase === 'complete' || phase === 'fading') && 'duration-200 ease-out',
            phase === 'idle' ? 'opacity-0' : 'opacity-100',
          )}
          style={{ transform: `scaleX(${progress})` }}
        >
          {/* Subtle luminous leading tip while progressing so the eye tracks advancement clearly */}
          {phase === 'running' && (
            <span className="absolute right-0 top-0 h-full w-10 rounded-full bg-gradient-to-r from-transparent to-white/65" />
          )}
        </div>
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {phase === 'running' ? activeLabel : phase === 'complete' ? doneLabel : ''}
      </span>
    </>
  );
}
