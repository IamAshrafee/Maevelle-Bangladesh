'use client';

import Link from 'next/link';
import { type FocusEvent, type PointerEvent as ReactPointerEvent, useRef } from 'react';
import {
  AnimatePresence,
  MAEVELLE_SPRING,
  MAEVELLE_TOAST_EXIT,
  m,
} from '@/components/motion/storefront-motion';
import { cx } from '@/components/ui/classnames';
import { liquidGlassClassName } from '@/components/ui/liquid-glass';
import {
  AlertCircleIcon,
  CheckIcon,
  CloseIcon,
  HeartIcon,
  ShoppingBagIcon,
} from '@/components/ui/icons';
import { Spinner } from '@/components/ui/spinner';
import {
  dismissStorefrontToast,
  pauseStorefrontToast,
  resumeStorefrontToast,
  triggerStorefrontToastAction,
  type StorefrontToastIcon,
  type StorefrontToastState,
  useStorefrontToast,
} from './storefront-toast';

const SWIPE_DISMISS_DISTANCE_PX = 36;
const SWIPE_DISMISS_VELOCITY_PX_PER_MS = 0.42;

function ToastIcon({ icon }: { icon: StorefrontToastIcon }) {
  switch (icon) {
    case 'heart':
      return <HeartIcon aria-hidden="true" filled size={14} />;
    case 'heart-outline':
      return <HeartIcon aria-hidden="true" size={14} />;
    case 'bag':
      return <ShoppingBagIcon aria-hidden="true" size={14} />;
    case 'check':
      return <CheckIcon aria-hidden="true" size={14} />;
    case 'alert':
      return <AlertCircleIcon aria-hidden="true" size={14} />;
  }
}

function ToastCard({ toast }: { toast: StorefrontToastState }) {
  const cardRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startY: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
    offsetY: number;
    moved: boolean;
  } | null>(null);

  const isDanger = toast.tone === 'danger';
  const showDismiss = toast.dismissible;
  const showCountdown = !toast.actionPending && toast.durationMs > 0;

  const handleBlurCapture = (event: FocusEvent<HTMLDivElement>) => {
    const nextTarget = event.relatedTarget as Node | null;
    if (!nextTarget || !event.currentTarget.contains(nextTarget)) {
      resumeStorefrontToast();
    }
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (toast.actionPending || event.button !== 0 || !event.isPrimary) return;
    const target = event.target;
    if (target instanceof Element && target.closest('button, a')) {
      pauseStorefrontToast();
      return;
    }
    pauseStorefrontToast();
    const now = performance.now();
    dragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      lastY: event.clientY,
      lastTime: now,
      velocityY: 0,
      offsetY: 0,
      moved: false,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore capture errors on synthetic events.
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const el = cardRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !el) return;

    const rawDeltaY = event.clientY - drag.startY;
    if (!drag.moved && Math.abs(rawDeltaY) < 6) return;
    drag.moved = true;

    // 1:1 downward tracking, gentle rubber-band resistance upward.
    const offsetY = rawDeltaY >= 0 ? rawDeltaY : -Math.sqrt(Math.abs(rawDeltaY)) * 2.2;
    const now = performance.now();
    const dt = Math.max(1, now - drag.lastTime);
    drag.velocityY = (event.clientY - drag.lastY) / dt;
    drag.lastY = event.clientY;
    drag.lastTime = now;
    drag.offsetY = offsetY;

    el.style.transition = 'none';
    el.style.transform = `translate3d(0, ${offsetY}px, 0)`;
    if (offsetY > 0) {
      el.style.opacity = String(Math.max(0.35, 1 - offsetY / 110));
    }
  };

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const drag = dragRef.current;
    const el = cardRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;

    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore release errors.
    }

    const shouldDismiss =
      !cancelled &&
      drag.moved &&
      (drag.offsetY >= SWIPE_DISMISS_DISTANCE_PX ||
        (drag.offsetY > 12 && drag.velocityY >= SWIPE_DISMISS_VELOCITY_PX_PER_MS));

    if (shouldDismiss) {
      dismissStorefrontToast(toast.revision);
      return;
    }

    if (el && drag.moved) {
      el.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease-out';
      el.style.transform = '';
      el.style.opacity = '';
      window.setTimeout(() => {
        if (el.isConnected) {
          el.style.transition = '';
        }
      }, 240);
    }
    resumeStorefrontToast();
  };

  return (
    <m.div
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 14, scale: 0.96, transition: MAEVELLE_TOAST_EXIT }}
      initial={{ opacity: 0, y: 18, scale: 0.96 }}
      layout="position"
      transition={MAEVELLE_SPRING}
    >
      <div
        className={cx(
          'pointer-events-auto inline-flex max-w-[min(92vw,28rem)] flex-col overflow-hidden rounded-2xl touch-pan-x',
          isDanger
            ? 'border border-danger/25 bg-error-container/96 text-on-error-container shadow-floating backdrop-blur-md'
            : liquidGlassClassName('popover', 'text-on-surface'),
        )}
        onBlurCapture={handleBlurCapture}
        onFocusCapture={pauseStorefrontToast}
        onMouseEnter={pauseStorefrontToast}
        onMouseLeave={resumeStorefrontToast}
        onPointerCancel={(event) => finishDrag(event, true)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(event) => finishDrag(event, false)}
        ref={cardRef}
      >
        <div
          className={cx(
            'flex items-center gap-2.5 pl-2.5 font-label-md text-body-sm font-medium',
            toast.action || showDismiss ? 'py-2 pr-2' : 'py-2.5 pr-4',
          )}
        >
          {toast.icon ? (
            <span
              className={cx(
                'flex size-7 shrink-0 items-center justify-center rounded-full',
                isDanger
                  ? 'bg-on-error-container/10 text-on-error-container'
                  : 'bg-surface-container-low text-primary',
              )}
            >
              <ToastIcon icon={toast.icon} />
            </span>
          ) : null}

          <span className="line-clamp-2 min-w-0 leading-snug text-current">{toast.message}</span>

          {toast.action ? (
            toast.action.href ? (
              <Link
                aria-label={toast.action.ariaLabel}
                className={cx(
                  'ml-1 inline-flex min-h-8 shrink-0 select-none items-center justify-center rounded-full px-3 text-label-md font-semibold press-chip focus-visible:outline-2 focus-visible:outline-offset-2 pointer-coarse:min-h-9',
                  isDanger
                    ? 'bg-on-error-container/12 text-on-error-container hover:bg-on-error-container/20 focus-visible:outline-focus'
                    : 'bg-primary-fixed/75 text-primary hover:bg-primary-fixed focus-visible:outline-focus',
                )}
                href={toast.action.href}
                onClick={() => dismissStorefrontToast(toast.revision)}
              >
                {toast.action.label}
              </Link>
            ) : (
              <button
                aria-busy={toast.actionPending || undefined}
                aria-label={toast.action.ariaLabel}
                className={cx(
                  'relative ml-1 inline-flex min-h-8 shrink-0 cursor-pointer select-none items-center justify-center rounded-full px-3 text-label-md font-semibold press-chip focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-wait pointer-coarse:min-h-9',
                  isDanger
                    ? 'bg-on-error-container/12 text-on-error-container hover:bg-on-error-container/20 focus-visible:outline-focus'
                    : 'bg-primary-fixed/75 text-primary hover:bg-primary-fixed focus-visible:outline-focus',
                )}
                disabled={toast.actionPending}
                onClick={() => triggerStorefrontToastAction(toast.revision)}
                type="button"
              >
                <span className={toast.actionPending ? 'invisible' : undefined}>
                  {toast.action.label}
                </span>
                {toast.actionPending ? (
                  <span className="absolute inset-0 flex items-center justify-center">
                    <Spinner aria-hidden="true" className="size-3.5" />
                  </span>
                ) : null}
              </button>
            )
          ) : null}

          {showDismiss ? (
            <button
              aria-label="Dismiss notification"
              className={cx(
                'inline-flex size-7 shrink-0 cursor-pointer select-none items-center justify-center rounded-full press-icon focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus pointer-coarse:size-8',
                isDanger
                  ? 'text-on-error-container/70 hover:bg-on-error-container/10 hover:text-on-error-container'
                  : 'text-on-surface-variant/75 hover:bg-surface-container hover:text-on-surface',
              )}
              disabled={toast.actionPending}
              onClick={() => dismissStorefrontToast(toast.revision)}
              type="button"
            >
              <CloseIcon size={13} />
            </button>
          ) : null}
        </div>

        {/* Subtle hairline countdown progress bar matching Maevelle's ActivityBar aesthetic */}
        {showCountdown ? (
          <div
            aria-hidden="true"
            className={cx(
              'h-[2px] w-full overflow-hidden',
              isDanger ? 'bg-danger/10' : 'bg-border-subtle/70',
            )}
          >
            <div
              className={cx(
                'toast-countdown-bar h-full w-full',
                isDanger ? 'bg-danger/55' : 'bg-primary/70',
              )}
              key={toast.revision}
              style={{
                animationDuration: `${toast.durationMs}ms`,
                animationPlayState: toast.paused ? 'paused' : 'running',
              }}
            />
          </div>
        ) : null}
      </div>
    </m.div>
  );
}

export function StorefrontToastViewport() {
  const toast = useStorefrontToast();
  const isDanger = toast?.tone === 'danger';

  return (
    <div
      aria-atomic="true"
      aria-live={isDanger ? 'assertive' : 'polite'}
      className="pointer-events-none fixed inset-x-0 bottom-[calc(max(var(--storefront-bottom-clearance,calc(env(safe-area-inset-bottom,0px)+5.25rem)),var(--storefront-keyboard-offset,0px))+0.625rem)] z-[60] flex justify-center px-4 lg:bottom-6"
      role={isDanger ? 'alert' : 'status'}
    >
      <AnimatePresence initial={false} mode="popLayout">
        {toast ? <ToastCard key={toast.revision} toast={toast} /> : null}
      </AnimatePresence>
    </div>
  );
}
