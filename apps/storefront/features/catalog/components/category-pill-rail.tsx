'use client';

import Link from 'next/link';
import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useId, useRef, useState } from 'react';
import { LayoutGroup, MotionIndicator, m } from '@/components/motion/storefront-motion';
import { cx } from '@/components/ui/classnames';
import { ArrowRightIcon, ChevronLeftIcon, ChevronRightIcon } from '@/components/ui/icons';
import { useIntentPrefetch } from '@/lib/navigation/intent-prefetch';
import { readRestoredRailOffset, wasRailRecentlyRestored } from '@/lib/navigation/scroll-memory';

export type PillRailItem = {
  readonly active?: boolean;
  readonly href: string;
  readonly key: string;
  readonly label: string;
  readonly quiet?: boolean;
  readonly trailingArrow?: boolean;
};

export function CategoryPillRail({
  ariaLabel,
  centered = false,
  className,
  items,
}: {
  readonly ariaLabel: string;
  readonly centered?: boolean;
  readonly className?: string;
  readonly items: readonly PillRailItem[];
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const { schedulePrefetch, prefetchNow, cancelPrefetch } = useIntentPrefetch();
  const dragStateRef = useRef({ active: false, dragged: false, startX: 0, startScrollLeft: 0 });
  const [overflow, setOverflow] = useState({ left: false, right: false });
  const [isDragging, setIsDragging] = useState(false);

  const updateOverflow = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setOverflow({
      left: el.scrollLeft > 4,
      right: maxScroll - el.scrollLeft > 4,
    });
  }, []);

  const railId = `category-rail:${ariaLabel}`;
  const railGroupId = useId();

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;

    // Respect back-navigation rail restoration before attempting auto-centering.
    const restoredOffset = readRestoredRailOffset(railId);
    if (restoredOffset !== undefined) {
      el.scrollLeft = restoredOffset;
    } else if (!wasRailRecentlyRestored(railId)) {
      // Keep the active pill visible horizontally without touching vertical scroll.
      const activeEl = el.querySelector<HTMLElement>('[aria-current="page"]');
      if (activeEl) {
        const targetLeft = activeEl.offsetLeft - (el.clientWidth - activeEl.offsetWidth) / 2;
        const clamped = Math.max(0, Math.min(targetLeft, el.scrollWidth - el.clientWidth));
        if (Math.abs(clamped - el.scrollLeft) > 8) {
          el.scrollTo({ left: clamped, behavior: 'auto' });
        }
      }
    }

    updateOverflow();
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateOverflow);
    observer?.observe(el);
    el.addEventListener('scroll', updateOverflow, { passive: true });
    window.addEventListener('resize', updateOverflow, { passive: true });
    return () => {
      observer?.disconnect();
      el.removeEventListener('scroll', updateOverflow);
      window.removeEventListener('resize', updateOverflow);
    };
  }, [items, railId, updateOverflow]);

  const scrollByDirection = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({
      left: Math.max(200, Math.round(el.clientWidth * 0.65)) * direction,
      behavior: reduced ? 'auto' : 'smooth',
    });
  };

  // Allow mouse users to click-and-drag the pill rail horizontally.
  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    const el = scrollerRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    dragStateRef.current = {
      active: true,
      dragged: false,
      startX: event.clientX,
      startScrollLeft: el.scrollLeft,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    const el = scrollerRef.current;
    if (!state.active || !el) return;
    const deltaX = event.clientX - state.startX;
    if (!state.dragged && Math.abs(deltaX) > 6) {
      state.dragged = true;
      setIsDragging(true);
    }
    if (state.dragged) {
      el.scrollLeft = state.startScrollLeft - deltaX;
    }
  };

  const endDrag = () => {
    if (!dragStateRef.current.active) return;
    dragStateRef.current.active = false;
    setIsDragging(false);
    // Keep dragged flag through the current click tick, then reset.
    if (dragStateRef.current.dragged) {
      window.setTimeout(() => {
        dragStateRef.current.dragged = false;
      }, 0);
    }
  };

  if (!items.length) return null;

  return (
    <nav aria-label={ariaLabel} className={cx('relative min-w-0', className)}>
      {/* Edge fade masks communicate horizontal scroll affordance without borders. */}
      <div
        aria-hidden="true"
        className={cx(
          'pointer-events-none absolute inset-y-0 -left-gutter z-10 w-12 bg-gradient-to-r from-surface via-surface/85 to-transparent transition-opacity duration-150 md:left-0 md:w-14',
          overflow.left ? 'opacity-100' : 'opacity-0',
        )}
      />
      <div
        aria-hidden="true"
        className={cx(
          'pointer-events-none absolute inset-y-0 -right-gutter z-10 w-12 bg-gradient-to-l from-surface via-surface/85 to-transparent transition-opacity duration-150 md:right-0 md:w-14',
          overflow.right ? 'opacity-100' : 'opacity-0',
        )}
      />

      {/* Quiet desktop overflow chevrons */}
      {overflow.left && (
        <button
          aria-label="Scroll categories left"
          className="absolute left-0 top-1/2 z-20 hidden size-8 -translate-y-1/2 cursor-pointer select-none items-center justify-center rounded-full bg-surface-container-lowest/95 text-on-surface shadow-floating press-icon hover:bg-surface-container hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus md:flex"
          onClick={() => scrollByDirection(-1)}
          type="button"
        >
          <ChevronLeftIcon size={16} />
        </button>
      )}
      {overflow.right && (
        <button
          aria-label="Scroll categories right"
          className="absolute right-0 top-1/2 z-20 hidden size-8 -translate-y-1/2 cursor-pointer select-none items-center justify-center rounded-full bg-surface-container-lowest/95 text-on-surface shadow-floating press-icon hover:bg-surface-container hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus md:flex"
          onClick={() => scrollByDirection(1)}
          type="button"
        >
          <ChevronRightIcon size={16} />
        </button>
      )}

      <LayoutGroup id={`${railGroupId}-${railId}`}>
        <m.div
          className={cx(
            '-mx-gutter flex items-center gap-2 overflow-x-auto px-gutter py-1 no-scrollbar scroll-px-gutter md:mx-0 md:px-0 md:scroll-px-0',
            (overflow.left || overflow.right) && 'md:cursor-grab',
            isDragging && 'md:cursor-grabbing select-none',
            centered && 'md:mx-auto md:w-fit md:max-w-full',
          )}
          layoutScroll
          onClickCapture={(event) => {
            if (dragStateRef.current.dragged) {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
          onPointerCancel={endDrag}
          onPointerDown={handlePointerDown}
          onPointerLeave={endDrag}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          data-scroll-rail={railId}
          ref={scrollerRef}
        >
          {items.map((item) => (
            <Link
              aria-current={item.active ? 'page' : undefined}
              className={cx(
                'relative inline-flex min-h-9 shrink-0 touch-manipulation items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 py-1.5 text-label-md font-semibold pointer-coarse:min-h-10 press-chip',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus select-none',
                item.active
                  ? 'text-white'
                  : item.quiet
                    ? 'bg-transparent text-on-surface-variant hover:bg-surface-container-low hover:text-primary'
                    : 'bg-surface-container-low text-on-surface hover:bg-surface-container',
              )}
              draggable={false}
              href={item.href}
              key={item.key}
              prefetch={false}
              onPointerEnter={(event) => {
                if (event.pointerType === 'mouse' && !item.active) {
                  schedulePrefetch(item.href);
                }
              }}
              onPointerLeave={cancelPrefetch}
              onPointerDown={(event) => {
                if (event.pointerType !== 'mouse' && !item.active) {
                  prefetchNow(item.href);
                }
              }}
              onFocus={() => {
                if (!item.active) prefetchNow(item.href);
              }}
            >
              {item.active ? (
                <MotionIndicator
                  className="rounded-full bg-primary shadow-xs"
                  layoutId="category-rail-active-pill"
                />
              ) : null}
              <span className="relative z-10 inline-flex items-center gap-1.5">
                <span>{item.label}</span>
                {item.trailingArrow && (
                  <ArrowRightIcon aria-hidden="true" className="text-current" size={14} />
                )}
              </span>
            </Link>
          ))}
        </m.div>
      </LayoutGroup>
    </nav>
  );
}
