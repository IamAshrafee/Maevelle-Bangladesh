'use client';

import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { cx } from '@/components/ui/classnames';
import { IconButton } from '@/components/ui/icon-button';
import { CloseIcon } from '@/components/ui/icons';
import { acquireScrollLock } from '@/components/ui/scroll-lock';
import { computeKeyboardViewportState } from '@/lib/forms/mobile-form-utils';
import {
  applySheetRubberBand,
  computeBackdropProgress,
  computeDragVelocity,
  computeExitDurationMs,
  type DragSample,
  recordDragSample,
  SHEET_DRAG_ACTIVATION_PX,
  SHEET_EASE_OUT,
  SHEET_EASE_SPRING,
  SHEET_EXIT_DURATION_MS,
  SHEET_REDUCED_MOTION_EXIT_MS,
  SHEET_SETTLE_DURATION_MS,
  shouldDismissSheet,
  shouldHandoffScrollToDrag,
} from '@/components/ui/sheet-physics';

/** Tracks mounted sheets so Escape closes only the topmost stacked sheet. */
const openSheetStack: string[] = [];

export type BottomSheetDesktopVariant = 'bottom' | 'side' | 'center';
export type BottomSheetSize = 'sm' | 'md' | 'lg' | 'xl';

export interface BottomSheetProps {
  /** Optional DOM id assigned to the dialog element. */
  id?: string | undefined;
  /** Optional id for the visible heading element used for aria-labelledby. */
  headingId?: string | undefined;
  /** Whether the bottom sheet is open. */
  isOpen: boolean;
  /** Callback fired when the bottom sheet requests to close. */
  onClose: () => void;
  /** Title displayed in the sheet header, or an accessibility label. */
  title?: ReactNode;
  /** Optional subtitle displayed below the title in the header. */
  subtitle?: ReactNode;
  /** Optional custom header element that replaces the default title/subtitle header. */
  header?: ReactNode;
  /** Optional sticky/pinned footer element rendered above the bottom safe area. */
  footer?: ReactNode;
  /** Whether to display the top rounded drag handle bar. Defaults to true. */
  showHandle?: boolean;
  /** Whether to display the close icon button in the header. Defaults to true. */
  showCloseButton?: boolean;
  /** Explicit accessible label for the dialog if title is complex or custom. */
  ariaLabel?: string;
  /** Accessible description id when custom content provides description outside subtitle. */
  ariaDescribedBy?: string | undefined;
  /** Optional custom class name for the sheet surface container. */
  className?: string;
  /** Optional custom class name for the header container. */
  headerClassName?: string;
  /** Optional custom class name for the scrollable content area. */
  contentClassName?: string;
  /** Optional custom class name for the sticky footer container. */
  footerClassName?: string;
  /** Width preset for the sheet/dialog surface. Defaults to 'lg'. */
  size?: BottomSheetSize;
  /** Desktop layout mode: bottom sheet (default), right side drawer (lg+), or centered dialog (md+). */
  desktopVariant?: BottomSheetDesktopVariant;
  /** Disables dismissal via backdrop tap, Escape, and drag gesture (e.g., while saving). */
  dismissDisabled?: boolean;
  /** Whether tapping the scrim backdrop dismisses the sheet. Defaults to true. */
  dismissOnBackdropClick?: boolean;
  /** Whether pressing browser Back/Forward closes the sheet automatically. Defaults to true. */
  closeOnPopState?: boolean;
  /** Optional element ref to receive initial focus on open (defaults to the dialog surface). */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Fallback element id to restore focus to if the original trigger is gone. */
  fallbackFocusId?: string | undefined;
  /** Fallback CSS selector to restore focus to if the original trigger is gone. */
  fallbackFocusSelector?: string | undefined;
  /** Optional aria-busy attribute for pending async workflows inside the sheet. */
  ariaBusy?: boolean | undefined;
  /** Optional ref to access the rendered dialog surface element. */
  surfaceRef?: RefObject<HTMLElement | null>;
  /** Sheet content. */
  children: ReactNode;
}

const SIZE_CLASSES: Record<BottomSheetSize, string> = {
  sm: 'sm:max-w-md',
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-2xl',
  xl: 'sm:max-w-4xl',
};

const CENTER_DESKTOP_SIZE_CLASSES: Record<BottomSheetSize, string> = {
  sm: 'md:max-w-md',
  md: 'md:max-w-lg',
  lg: 'md:max-w-xl',
  xl: 'md:max-w-[min(57.5rem,calc(100%-2rem))]',
};

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  '[tabindex]:not([tabindex="-1"]):not([disabled])',
].join(',');

const INTERACTIVE_DRAG_IGNORE = 'button, a, input, select, textarea, label, [data-sheet-no-drag]';

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function readLiveTranslateY(element: HTMLElement): number {
  if (typeof window === 'undefined') return 0;
  const transform = window.getComputedStyle(element).transform;
  if (!transform || transform === 'none') return 0;
  if (typeof DOMMatrixReadOnly !== 'undefined') {
    return new DOMMatrixReadOnly(transform).m42;
  }
  const match = transform.match(/matrix\([^,]+,[^,]+,[^,]+,[^,]+,[^,]+,\s*([-\d.]+)\)/);
  return match ? Number.parseFloat(match[1] ?? '0') || 0 : 0;
}

function isHorizontalScrollBlocked(
  target: EventTarget | null,
  scrollContainer: HTMLElement,
  deltaX: number,
  deltaY: number,
): boolean {
  if (!(target instanceof Element)) return false;
  if (Math.abs(deltaX) <= Math.abs(deltaY)) return false;
  let current: Element | null = target;
  while (current && current !== scrollContainer) {
    if (current instanceof HTMLElement && current.scrollWidth > current.clientWidth + 2) {
      const style = window.getComputedStyle(current);
      if (style.overflowX === 'auto' || style.overflowX === 'scroll') {
        return true;
      }
    }
    current = current.parentElement;
  }
  return false;
}

function clearPressedDescendants(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>('[data-pressed="true"]').forEach((element) => {
    delete element.dataset.pressed;
  });
}

function isBottomSheetActive(variant: BottomSheetDesktopVariant): boolean {
  if (typeof window === 'undefined') return true;
  if (variant === 'side') return !window.matchMedia('(min-width: 1024px)').matches;
  if (variant === 'center') return !window.matchMedia('(min-width: 768px)').matches;
  return true;
}

/**
 * Native iOS-minimal gestural Bottom Sheet & responsive Dialog/Drawer primitive.
 *
 * - Mobile / touch: bottom-anchored sheet with 1:1 finger tracking (zero React re-renders
 *   during drag), velocity + distance flick dismissal, elastic upward rubber-banding with a
 *   bottom overscroll skirt, drag-linked backdrop dimming, generous 44px grabber hit zone,
 *   header drag, and seamless scroll-to-drag handoff inside scrollable content.
 * - Desktop: configurable bottom sheet (`'bottom'`), right-hand side drawer (`'side'`),
 *   or refined centered dialog (`'center'`).
 * - Accessibility & safety: ref-counted ScrollMemory-safe scroll lock (no `body { position: fixed }`),
 *   visualViewport keyboard sizing, Escape stacking, Tab focus trap, focus restoration,
 *   popstate auto-close without mutating history state, and reduced-motion fade fallback.
 */
export function BottomSheet({
  id,
  headingId,
  isOpen,
  onClose,
  title,
  subtitle,
  header,
  footer,
  showHandle = true,
  showCloseButton = true,
  ariaLabel,
  ariaDescribedBy,
  className,
  headerClassName,
  contentClassName,
  footerClassName,
  size = 'lg',
  desktopVariant = 'bottom',
  dismissDisabled = false,
  dismissOnBackdropClick = true,
  closeOnPopState = true,
  initialFocusRef,
  fallbackFocusId,
  fallbackFocusSelector,
  ariaBusy,
  surfaceRef: externalSurfaceRef,
  children,
}: BottomSheetProps) {
  const [isMounted, setIsMounted] = useState(false);
  const [dataState, setDataState] = useState<'closed' | 'open'>('closed');

  const internalSurfaceRef = useRef<HTMLElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const previousActiveElementRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const dismissDisabledRef = useRef(dismissDisabled);
  const desktopVariantRef = useRef(desktopVariant);
  const dragDismissingRef = useRef(false);
  const settleTimerRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const activePointerDragRef = useRef<{
    pointerId: number;
    originY: number;
    baseOffsetY: number;
    offsetY: number;
    sheetHeight: number;
    samples: DragSample[];
    moved: boolean;
  } | null>(null);
  const generatedTitleId = useId();
  const titleId = headingId ?? generatedTitleId;
  const subtitleId = `${titleId}-subtitle`;

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    dismissDisabledRef.current = dismissDisabled;
  }, [dismissDisabled]);
  useEffect(() => {
    desktopVariantRef.current = desktopVariant;
  }, [desktopVariant]);

  const setSurfaceNode = useCallback(
    (node: HTMLElement | null) => {
      internalSurfaceRef.current = node;
      if (externalSurfaceRef) {
        (externalSurfaceRef as MutableRefObject<HTMLElement | null>).current = node;
      }
    },
    [externalSurfaceRef],
  );

  const clearSettleTimer = useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  }, []);

  const clearInlineMotion = useCallback(() => {
    const surface = internalSurfaceRef.current;
    const backdrop = backdropRef.current;
    if (surface) {
      surface.style.transition = '';
      surface.style.transform = '';
      surface.style.opacity = '';
    }
    if (backdrop) {
      backdrop.style.transition = '';
      backdrop.style.opacity = '';
    }
  }, []);

  const applyDragVisual = useCallback((offsetY: number, sheetHeight: number) => {
    const surface = internalSurfaceRef.current;
    const backdrop = backdropRef.current;
    const reduced = prefersReducedMotion();
    if (surface) {
      surface.style.transition = 'none';
      if (reduced) {
        surface.style.opacity = String(computeBackdropProgress(offsetY, sheetHeight));
        surface.style.transform = 'none';
      } else {
        surface.style.transform = `translate3d(0, ${offsetY}px, 0)`;
      }
    }
    if (backdrop) {
      backdrop.style.transition = 'none';
      backdrop.style.opacity = String(computeBackdropProgress(offsetY, sheetHeight));
    }
  }, []);

  const finishDragGesture = useCallback(
    (offsetY: number, sheetHeight: number, samples: readonly DragSample[], cancelled = false) => {
      const surface = internalSurfaceRef.current;
      const backdrop = backdropRef.current;
      const reduced = prefersReducedMotion();
      const velocityY = cancelled ? 0 : computeDragVelocity(samples);

      const dismiss =
        !cancelled &&
        !dismissDisabledRef.current &&
        shouldDismissSheet({ offsetY, velocityY, sheetHeight });

      clearSettleTimer();

      if (dismiss) {
        const duration = computeExitDurationMs({
          offsetY,
          sheetHeight,
          velocityY,
          reducedMotion: reduced,
        });
        dragDismissingRef.current = true;
        if (surface) {
          surface.style.transition = reduced
            ? `opacity ${duration}ms ease-out`
            : `transform ${duration}ms ${SHEET_EASE_OUT}`;
          if (reduced) {
            surface.style.opacity = '0';
          } else {
            surface.style.transform = 'translate3d(0, 100%, 0)';
          }
        }
        if (backdrop) {
          backdrop.style.transition = `opacity ${Math.min(200, duration)}ms ${SHEET_EASE_OUT}`;
          backdrop.style.opacity = '0';
        }
        onCloseRef.current();
        return;
      }

      if (surface) {
        if (reduced) {
          surface.style.transition = 'opacity 150ms ease-out';
          surface.style.opacity = '1';
          surface.style.transform = '';
        } else {
          surface.style.transition = `transform ${SHEET_SETTLE_DURATION_MS}ms ${SHEET_EASE_SPRING}`;
          surface.style.transform = 'translate3d(0, 0px, 0)';
        }
      }
      if (backdrop) {
        backdrop.style.transition = `opacity ${SHEET_SETTLE_DURATION_MS}ms ${SHEET_EASE_SPRING}`;
        backdrop.style.opacity = '1';
      }

      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null;
        clearInlineMotion();
      }, SHEET_SETTLE_DURATION_MS + 40);
    },
    [clearInlineMotion, clearSettleTimer],
  );

  // Restore focus cleanly once a sheet closes, without stealing focus from a newer open sheet.
  const restoreFocus = useCallback(() => {
    const previous = previousActiveElementRef.current;
    previousActiveElementRef.current = null;
    queueMicrotask(() => {
      if (openSheetStack.length > 0 || document.querySelector('dialog[open]')) return;
      if (
        previous &&
        previous !== document.body &&
        previous !== document.documentElement &&
        previous.isConnected &&
        previous.getClientRects().length > 0 &&
        !previous.matches(':disabled')
      ) {
        previous.focus({ preventScroll: true });
        return;
      }
      if (fallbackFocusId) {
        const el = document.getElementById(fallbackFocusId);
        if (el && el.getClientRects().length > 0) {
          el.focus({ preventScroll: true });
          return;
        }
      }
      if (fallbackFocusSelector) {
        const el = [...document.querySelectorAll<HTMLElement>(fallbackFocusSelector)].find(
          (candidate) => candidate.getClientRects().length > 0,
        );
        el?.focus({ preventScroll: true });
      }
    });
  }, [fallbackFocusId, fallbackFocusSelector]);

  // Coordinate open/close animation lifecycle
  useEffect(() => {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }

    if (isOpen) {
      dragDismissingRef.current = false;
      clearSettleTimer();
      previousActiveElementRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setIsMounted(true);

      const frame = requestAnimationFrame(() => {
        if (internalSurfaceRef.current) {
          clearInlineMotion();
          void internalSurfaceRef.current.offsetHeight;
        }
        setDataState('open');
      });

      return () => cancelAnimationFrame(frame);
    }

    setDataState('closed');
    if (!dragDismissingRef.current) {
      clearInlineMotion();
    }

    const duration = prefersReducedMotion()
      ? SHEET_REDUCED_MOTION_EXIT_MS + 30
      : SHEET_EXIT_DURATION_MS + 60;
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null;
      dragDismissingRef.current = false;
      clearInlineMotion();
      setIsMounted(false);
    }, duration);

    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, [clearInlineMotion, clearSettleTimer, isOpen]);

  // Restore focus as soon as the sheet starts closing (not delayed by exit transition).
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (wasOpenRef.current && !isOpen) {
      restoreFocus();
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, restoreFocus]);

  // Unmount cleanly if parent removes the component while open.
  useEffect(() => {
    return () => {
      clearSettleTimer();
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
      if (wasOpenRef.current) {
        restoreFocus();
      }
    };
  }, [clearSettleTimer, restoreFocus]);

  // Handle unmounting once CSS exit transition finishes
  const handleTransitionEnd = (e: React.TransitionEvent<HTMLElement>) => {
    if (e.target !== internalSurfaceRef.current) return;
    if (e.propertyName !== 'transform' && e.propertyName !== 'opacity') return;
    if (isOpen) return;
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    dragDismissingRef.current = false;
    clearInlineMotion();
    setIsMounted(false);
  };

  // Ref-counted ScrollMemory-safe body lock + initial focus
  useEffect(() => {
    if (!isMounted) return;
    const releaseLock = acquireScrollLock(titleId);

    const frame = requestAnimationFrame(() => {
      const target = initialFocusRef?.current ?? internalSurfaceRef.current;
      if (target && !internalSurfaceRef.current?.contains(document.activeElement)) {
        target.focus({ preventScroll: true });
      }
    });

    return () => {
      cancelAnimationFrame(frame);
      releaseLock();
    };
  }, [initialFocusRef, isMounted, titleId]);

  // Dynamic visualViewport sizing for mobile keyboards & Safari/IAB toolbars
  useEffect(() => {
    const viewport = window.visualViewport;
    const container = viewportRef.current;
    if (!isMounted || !viewport || !container) return;

    let frame = 0;
    let blurTimer: number | null = null;

    const syncViewport = () => {
      if (Math.abs(viewport.scale - 1) > 0.01) {
        container.style.height = '';
        container.style.top = '';
        delete container.dataset.keyboardOpen;
        return;
      }
      container.style.height = `${viewport.height}px`;
      container.style.top = `${viewport.offsetTop}px`;
      const keyboard = computeKeyboardViewportState({
        layoutHeight: window.innerHeight,
        visualHeight: viewport.height,
        offsetTop: viewport.offsetTop,
        scale: viewport.scale,
      });
      if (keyboard.open) {
        container.dataset.keyboardOpen = 'true';
      } else {
        delete container.dataset.keyboardOpen;
      }
    };

    const scheduleSync = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(syncViewport);
    };

    const onFocusOut = () => {
      if (blurTimer !== null) window.clearTimeout(blurTimer);
      blurTimer = window.setTimeout(scheduleSync, 120);
    };

    syncViewport();
    viewport.addEventListener('resize', scheduleSync, { passive: true });
    viewport.addEventListener('scroll', scheduleSync, { passive: true });
    window.addEventListener('orientationchange', scheduleSync, { passive: true });
    container.addEventListener('focusout', onFocusOut, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      if (blurTimer !== null) window.clearTimeout(blurTimer);
      viewport.removeEventListener('resize', scheduleSync);
      viewport.removeEventListener('scroll', scheduleSync);
      window.removeEventListener('orientationchange', scheduleSync);
      container.removeEventListener('focusout', onFocusOut);
      container.style.height = '';
      container.style.top = '';
      delete container.dataset.keyboardOpen;
    };
  }, [isMounted]);

  // Ensure focused inputs inside the scrollable sheet remain visible above the keyboard & footer
  useEffect(() => {
    const scrollEl = contentRef.current;
    if (!isMounted || !scrollEl) return;

    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (
        !(target instanceof HTMLElement) ||
        !target.matches('input, textarea, select, [contenteditable="true"]')
      ) {
        return;
      }
      window.setTimeout(() => {
        if (!target.isConnected) return;
        target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      }, 220);
    };

    scrollEl.addEventListener('focusin', onFocusIn);
    return () => scrollEl.removeEventListener('focusin', onFocusIn);
  }, [isMounted]);

  // Track stacked sheets: Escape closes only topmost; popstate closes cleanly without mutating history.
  useEffect(() => {
    if (!isMounted) return;
    openSheetStack.push(titleId);

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !dismissDisabledRef.current &&
        !document.querySelector('dialog[open]') &&
        openSheetStack[openSheetStack.length - 1] === titleId
      ) {
        e.preventDefault();
        onCloseRef.current();
      }
    };

    const handlePopState = () => {
      if (closeOnPopState && !dismissDisabledRef.current) {
        onCloseRef.current();
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    if (closeOnPopState) {
      window.addEventListener('popstate', handlePopState, { passive: true });
    }

    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
      if (closeOnPopState) {
        window.removeEventListener('popstate', handlePopState);
      }
      const index = openSheetStack.lastIndexOf(titleId);
      if (index >= 0) openSheetStack.splice(index, 1);
    };
  }, [closeOnPopState, isMounted, titleId]);

  // Seamless native touch scroll-to-drag handoff & iOS Safari backdrop scroll-bleed prevention
  useEffect(() => {
    const container = viewportRef.current;
    if (!isMounted || !container) return;

    const state = {
      active: false,
      dragging: false,
      startedInScroll: false,
      startX: 0,
      startY: 0,
      lastY: 0,
      topReachedY: null as number | null,
      dragOriginY: 0,
      baseOffsetY: 0,
      offsetY: 0,
      sheetHeight: 1,
      samples: [] as DragSample[],
    };

    const resetTouchState = () => {
      state.active = false;
      state.dragging = false;
      state.startedInScroll = false;
      state.topReachedY = null;
      state.offsetY = 0;
      state.baseOffsetY = 0;
      state.samples = [];
    };

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) return;
      const touch = event.touches[0]!;
      const surface = internalSurfaceRef.current;
      const scrollEl = contentRef.current;
      if (!surface) return;

      const target = event.target;
      const inScroll = Boolean(scrollEl && target instanceof Node && scrollEl.contains(target));
      state.active = true;
      state.dragging = false;
      state.startedInScroll = inScroll;
      state.startX = touch.clientX;
      state.startY = touch.clientY;
      state.lastY = touch.clientY;
      state.topReachedY =
        inScroll && scrollEl && scrollEl.scrollTop <= 1 ? touch.clientY : null;
      state.sheetHeight = Math.max(1, surface.getBoundingClientRect().height);
      state.samples = [];
      state.offsetY = 0;
      state.baseOffsetY = 0;
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!state.active || event.touches.length !== 1) return;
      const touch = event.touches[0]!;
      const surface = internalSurfaceRef.current;
      const scrollEl = contentRef.current;
      if (!surface) return;

      // Always block iOS Safari background rubber-banding outside the scrollable body.
      if (!state.startedInScroll || !scrollEl) {
        if (event.cancelable) event.preventDefault();
        return;
      }

      if (dismissDisabledRef.current || !isBottomSheetActive(desktopVariantRef.current)) {
        return;
      }

      const target = event.target;
      if (
        !state.dragging &&
        target instanceof Element &&
        target.closest('input[type="range"], [data-sheet-no-drag]')
      ) {
        return;
      }

      const deltaX = touch.clientX - state.startX;
      const deltaY = touch.clientY - state.startY;
      const movingDown = touch.clientY > state.lastY;
      state.lastY = touch.clientY;

      if (!state.dragging) {
        if (isHorizontalScrollBlocked(target, scrollEl, deltaX, deltaY)) {
          state.active = false;
          return;
        }

        // Handle smooth mid-gesture handoff when scrolling back to scrollTop = 0.
        if (scrollEl.scrollTop <= 1) {
          if (state.topReachedY === null && movingDown) {
            state.topReachedY = touch.clientY;
          }
        } else {
          state.topReachedY = null;
          return;
        }

        const pulledSinceTop =
          state.topReachedY !== null ? touch.clientY - state.topReachedY : deltaY;

        if (
          pulledSinceTop >= SHEET_DRAG_ACTIVATION_PX &&
          shouldHandoffScrollToDrag({
            scrollTop: scrollEl.scrollTop,
            deltaY: pulledSinceTop,
            deltaX,
            alreadyDragging: false,
          })
        ) {
          clearSettleTimer();
          clearPressedDescendants(surface);
          state.dragging = true;
          state.baseOffsetY = readLiveTranslateY(surface);
          state.dragOriginY = touch.clientY;
          state.offsetY = state.baseOffsetY;
          state.samples = [{ y: touch.clientY, t: event.timeStamp || performance.now() }];
          if (event.cancelable) event.preventDefault();
        }
        return;
      }

      if (event.cancelable) event.preventDefault();
      const rawDeltaY = state.baseOffsetY + (touch.clientY - state.dragOriginY);
      const nextOffsetY = applySheetRubberBand(rawDeltaY);
      state.offsetY = nextOffsetY;
      recordDragSample(state.samples, touch.clientY, event.timeStamp || performance.now());
      applyDragVisual(nextOffsetY, state.sheetHeight);
    };

    const onTouchEnd = (cancelled: boolean) => {
      if (state.dragging) {
        finishDragGesture(state.offsetY, state.sheetHeight, state.samples, cancelled);
      }
      resetTouchState();
    };

    const handleTouchEnd = () => onTouchEnd(false);
    const handleTouchCancel = () => onTouchEnd(true);

    container.addEventListener('touchstart', onTouchStart, { passive: true });
    container.addEventListener('touchmove', onTouchMove, { passive: false });
    container.addEventListener('touchend', handleTouchEnd, { passive: true });
    container.addEventListener('touchcancel', handleTouchCancel, { passive: true });

    return () => {
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', handleTouchEnd);
      container.removeEventListener('touchcancel', handleTouchCancel);
    };
  }, [applyDragVisual, clearSettleTimer, finishDragGesture, isMounted]);

  // Tab focus trap within sheet dialog
  const handleKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Tab') return;
    const root = internalSurfaceRef.current;
    if (!root) return;

    const focusables = [...root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
      (element) => element.getClientRects().length > 0,
    );

    if (focusables.length === 0) {
      e.preventDefault();
      root.focus({ preventScroll: true });
      return;
    }

    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;

    if (e.shiftKey) {
      if (document.activeElement === first || document.activeElement === root) {
        e.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  // Pointer drag handlers for the top grab handle & header bar (mouse, touch, stylus)
  const handleChromePointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || !e.isPrimary) return;
    if (dismissDisabled || !isBottomSheetActive(desktopVariant)) return;

    const target = e.target;
    if (target instanceof Element && target.closest(INTERACTIVE_DRAG_IGNORE)) {
      return;
    }

    const surface = internalSurfaceRef.current;
    if (!surface) return;

    clearSettleTimer();
    clearPressedDescendants(surface);

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // pointer capture fallback
    }

    const baseOffsetY = readLiveTranslateY(surface);
    activePointerDragRef.current = {
      pointerId: e.pointerId,
      originY: e.clientY,
      baseOffsetY,
      offsetY: baseOffsetY,
      sheetHeight: Math.max(1, surface.getBoundingClientRect().height),
      samples: [{ y: e.clientY, t: e.timeStamp || performance.now() }],
      moved: false,
    };
  };

  const handleChromePointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = activePointerDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    const rawDeltaY = drag.baseOffsetY + (e.clientY - drag.originY);
    if (!drag.moved && Math.abs(e.clientY - drag.originY) < SHEET_DRAG_ACTIVATION_PX) {
      return;
    }
    drag.moved = true;
    const nextOffsetY = applySheetRubberBand(rawDeltaY);
    drag.offsetY = nextOffsetY;
    recordDragSample(drag.samples, e.clientY, e.timeStamp || performance.now());
    applyDragVisual(nextOffsetY, drag.sheetHeight);
  };

  const handleChromePointerEnd = (e: ReactPointerEvent<HTMLElement>, cancelled: boolean) => {
    const drag = activePointerDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    activePointerDragRef.current = null;

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore release errors
    }

    if (drag.moved) {
      finishDragGesture(drag.offsetY, drag.sheetHeight, drag.samples, cancelled);
    }
  };

  if (!isMounted || typeof document === 'undefined') {
    return null;
  }

  const hasLinkedTitle = Boolean(title);
  const effectiveAriaLabel = !hasLinkedTitle ? (ariaLabel ?? 'Bottom sheet dialog') : undefined;
  const effectiveDescribedBy = ariaDescribedBy ?? (subtitle ? subtitleId : undefined);
  const isSideDesktop = desktopVariant === 'side';
  const isCenterDesktop = desktopVariant === 'center';

  const handleBackdropClick = () => {
    if (!dismissDisabled && dismissOnBackdropClick) {
      onClose();
    }
  };

  return createPortal(
    <div
      className={cx(
        'fixed inset-0 z-50 flex flex-col justify-end overscroll-none pointer-events-none',
        isSideDesktop && 'lg:flex-row lg:justify-end',
        isCenterDesktop && 'md:items-center md:justify-center md:p-6',
      )}
      ref={viewportRef}
    >
      {/* Decoupled Scrim Backdrop: fades opacity smoothly in lockstep with drag progress */}
      <div
        aria-hidden="true"
        className="pointer-events-auto fixed inset-0 bg-scrim bottom-sheet-backdrop"
        data-state={dataState}
        onClick={handleBackdropClick}
        ref={backdropRef}
      />

      {/* Sheet Surface: bottom sheet on mobile, optional side drawer (lg+) or centered dialog (md+) */}
      <section
        aria-busy={ariaBusy || undefined}
        aria-describedby={effectiveDescribedBy}
        aria-label={effectiveAriaLabel}
        aria-labelledby={hasLinkedTitle ? titleId : undefined}
        aria-modal="true"
        className={cx(
          'pointer-events-auto relative z-10 mx-auto flex max-h-[92%] w-full flex-col rounded-t-3xl border-t border-border/40 bg-surface-container-lowest shadow-modal outline-none bottom-sheet-surface',
          // Bottom overscroll skirt prevents any gap peeking underneath when rubber-banding upward.
          'after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-16 after:bg-surface-container-lowest',
          SIZE_CLASSES[size],
          isSideDesktop &&
            'lg:mx-0 lg:h-full lg:max-h-full lg:max-w-md lg:rounded-none lg:border-t-0 lg:border-l lg:border-border-subtle lg:after:hidden',
          isCenterDesktop &&
            cx(
              'md:my-auto md:max-h-[88dvh] md:w-full md:rounded-3xl md:border md:border-border/60 md:after:hidden',
              CENTER_DESKTOP_SIZE_CLASSES[size],
            ),
          className,
        )}
        data-desktop={desktopVariant === 'bottom' ? undefined : desktopVariant}
        data-state={dataState}
        id={id}
        onKeyDown={handleKeyDown}
        onTransitionEnd={handleTransitionEnd}
        ref={setSurfaceNode}
        role="dialog"
        tabIndex={-1}
      >
        {/* Top Grab Handle Bar: subtle visual pill backed by a generous 44px touch zone */}
        {showHandle && (
          <div
            aria-hidden="true"
            className={cx(
              'relative z-0 flex h-11 w-full shrink-0 cursor-grab touch-none select-none items-start justify-center pt-2.5 active:cursor-grabbing',
              Boolean(header || title) && '-mb-3',
              isSideDesktop && 'lg:hidden',
              isCenterDesktop && 'md:hidden',
            )}
            data-sheet-handle=""
            onPointerCancel={(e) => handleChromePointerEnd(e, true)}
            onPointerDown={handleChromePointerDown}
            onPointerMove={handleChromePointerMove}
            onPointerUp={(e) => handleChromePointerEnd(e, false)}
          >
            <div className="h-1 w-10 rounded-full bg-outline-variant/90" />
          </div>
        )}

        {/* Sheet Header (always draggable on mobile even when inner content is scrolled) */}
        {header ? (
          <div
            className={cx(
              'relative z-10 shrink-0',
              !isSideDesktop && !isCenterDesktop && 'touch-none',
              isSideDesktop && 'max-lg:touch-none',
              isCenterDesktop && 'max-md:touch-none',
            )}
            data-sheet-header=""
            onPointerCancel={(e) => handleChromePointerEnd(e, true)}
            onPointerDown={handleChromePointerDown}
            onPointerMove={handleChromePointerMove}
            onPointerUp={(e) => handleChromePointerEnd(e, false)}
          >
            {header}
          </div>
        ) : title ? (
          <header
            className={cx(
              'relative z-10 flex shrink-0 items-center justify-between gap-3 border-b border-border-subtle/80 px-4 py-3 sm:px-6',
              !isSideDesktop && !isCenterDesktop && 'touch-none select-none',
              isSideDesktop && 'max-lg:touch-none max-lg:select-none',
              isCenterDesktop && 'max-md:touch-none max-md:select-none',
              headerClassName,
            )}
            data-sheet-header=""
            onPointerCancel={(e) => handleChromePointerEnd(e, true)}
            onPointerDown={handleChromePointerDown}
            onPointerMove={handleChromePointerMove}
            onPointerUp={(e) => handleChromePointerEnd(e, false)}
          >
            <div className="min-w-0 flex-1">
              <h2
                className="font-serif text-headline-lg-mobile font-semibold leading-tight text-on-surface text-balance sm:text-2xl"
                id={titleId}
              >
                {title}
              </h2>
              {subtitle ? (
                <div
                  className="mt-0.5 min-h-[1.125rem] text-caption leading-snug tabular-nums text-on-surface-variant"
                  id={subtitleId}
                >
                  {subtitle}
                </div>
              ) : null}
            </div>
            {showCloseButton && (
              <IconButton
                aria-label={`Close ${typeof title === 'string' ? title : 'dialog'}`}
                disabled={dismissDisabled}
                onClick={onClose}
                size="sm"
                variant="ghost"
              >
                <CloseIcon size={20} />
              </IconButton>
            )}
          </header>
        ) : null}

        {/* Scrollable Content Body */}
        <div
          className={cx(
            'min-h-0 flex-1 overflow-y-auto overscroll-y-contain bg-surface-container-lowest',
            !footer &&
              (isCenterDesktop
                ? 'pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] md:pb-6'
                : 'pb-[max(1.25rem,env(safe-area-inset-bottom,0px))]'),
            isCenterDesktop && !footer && 'md:rounded-b-3xl',
            !header && !title && 'rounded-t-3xl',
            contentClassName,
          )}
          data-sheet-scroll=""
          ref={contentRef}
        >
          {children}
        </div>

        {/* Pinned Sticky Footer */}
        {footer && (
          <footer
            className={cx(
              'shrink-0 border-t border-border-subtle/80 bg-surface-container-lowest px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom,0px))] sm:px-6',
              isCenterDesktop && 'md:rounded-b-3xl md:pb-4',
              footerClassName,
            )}
          >
            {footer}
          </footer>
        )}
      </section>
    </div>,
    document.body,
  );
}
