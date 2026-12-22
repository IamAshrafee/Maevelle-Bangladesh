'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent, MouseEvent, PointerEvent } from 'react';

export type LauncherDragPhase = 'idle' | 'holding' | 'dragging';

export type VerticalBounds = {
  minY: number;
  maxY: number;
  trackHeight: number;
};

type StoredPosition = {
  y: number;
  hadLegacyX: boolean;
};

export const STORAGE_KEY = 'maevelle-chat-position';
export const HOLD_FEEDBACK_DELAY_MS = 120;
export const HOLD_MS = 350;
export const MOVE_CANCEL_THRESHOLD_PX = 10;
export const KEYBOARD_STEP_PX = 32;
export const VIEWPORT_TOP_MARGIN_PX = 12;
export const VIEWPORT_BOTTOM_MARGIN_PX = 12;
const CLICK_SUPPRESSION_MS = 400;

export function parseStoredVerticalOffset(raw: string | null): StoredPosition | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const record = parsed as Record<string, unknown>;
    if (typeof record.y !== 'number' || !Number.isFinite(record.y)) return null;
    return {
      y: record.y,
      hadLegacyX: 'x' in record,
    };
  } catch {
    return null;
  }
}

export function computeVerticalBounds(
  elementHeight: number,
  viewportHeight: number,
  bottomClearance = 0,
): VerticalBounds {
  const safeHeight = Math.max(0, elementHeight);
  const safeViewport = Math.max(0, viewportHeight);
  const safeBottom = Math.max(VIEWPORT_BOTTOM_MARGIN_PX, Number.isFinite(bottomClearance) ? bottomClearance : 0);
  const minY = VIEWPORT_TOP_MARGIN_PX;
  const maxY = Math.max(minY, safeViewport - safeHeight - safeBottom);
  return {
    minY,
    maxY,
    trackHeight: maxY - minY + safeHeight,
  };
}

export function clampVerticalPosition(y: number, bounds: VerticalBounds): number {
  if (!Number.isFinite(y)) return bounds.minY;
  return Math.round(Math.max(bounds.minY, Math.min(y, bounds.maxY)));
}

export function nextKeyboardVerticalOffset(
  currentY: number,
  key: string,
  bounds: VerticalBounds,
): number | null {
  if (key === 'ArrowUp') {
    return clampVerticalPosition(currentY - KEYBOARD_STEP_PX, bounds);
  }
  if (key === 'ArrowDown') {
    return clampVerticalPosition(currentY + KEYBOARD_STEP_PX, bounds);
  }
  return null;
}

function readBottomClearance(): number {
  if (typeof window === 'undefined') return 0;
  const raw = window
    .getComputedStyle(document.documentElement)
    .getPropertyValue('--storefront-bottom-clearance');
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function measureBounds(element: HTMLElement): VerticalBounds {
  const height = element.offsetHeight || element.getBoundingClientRect().height || 140;
  return computeVerticalBounds(height, window.innerHeight, readBottomClearance());
}

function triggerHapticFeedback(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(18);
    }
  } catch {
    /* Haptic feedback is optional. */
  }
}

type ActiveGesture = {
  pointerId: number;
  startX: number;
  startY: number;
  originY: number;
  bounds: VerticalBounds;
  active: boolean;
  feedbackTimer: ReturnType<typeof setTimeout> | null;
  holdTimer: ReturnType<typeof setTimeout> | null;
};

type BodyStyleSnapshot = {
  cursor: string;
  userSelect: string;
  webkitUserSelect: string;
};

export function useChatLauncherPosition({ disabled = false }: { disabled?: boolean } = {}) {
  const [preferredY, setPreferredY] = useState<number | null>(null);
  const [bounds, setBounds] = useState<VerticalBounds | null>(null);
  const [phase, setPhase] = useState<LauncherDragPhase>('idle');
  const [announcement, setAnnouncement] = useState('');

  const elementRef = useRef<HTMLButtonElement | null>(null);
  const gestureRef = useRef<ActiveGesture | null>(null);
  const suppressClickUntilRef = useRef(0);
  const bodyStylesRef = useRef<BodyStyleSnapshot | null>(null);

  const saveY = useCallback((value: number) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ y: Math.round(value) }));
    } catch {
      /* Storage is optional. */
    }
  }, []);

  const restoreBodyStyles = useCallback(() => {
    const previous = bodyStylesRef.current;
    if (!previous || typeof document === 'undefined') return;
    document.body.style.cursor = previous.cursor;
    document.body.style.userSelect = previous.userSelect;
    document.body.style.setProperty('-webkit-user-select', previous.webkitUserSelect);
    bodyStylesRef.current = null;
  }, []);

  const applyDragBodyStyles = useCallback(() => {
    if (bodyStylesRef.current || typeof document === 'undefined') return;
    bodyStylesRef.current = {
      cursor: document.body.style.cursor,
      userSelect: document.body.style.userSelect,
      webkitUserSelect: document.body.style.getPropertyValue('-webkit-user-select'),
    };
    document.body.style.cursor = 'ns-resize';
    document.body.style.userSelect = 'none';
    document.body.style.setProperty('-webkit-user-select', 'none');
  }, []);

  const releaseCapture = useCallback((pointerId: number) => {
    const element = elementRef.current;
    if (!element) return;
    try {
      if (element.hasPointerCapture(pointerId)) {
        element.releasePointerCapture(pointerId);
      }
    } catch {
      /* Ignore browsers that already released capture. */
    }
  }, []);

  const cancelGesture = useCallback(
    (suppressClick = false) => {
      const current = gestureRef.current;
      if (current) {
        if (current.feedbackTimer !== null) clearTimeout(current.feedbackTimer);
        if (current.holdTimer !== null) clearTimeout(current.holdTimer);
        releaseCapture(current.pointerId);
        if (suppressClick || current.active) {
          suppressClickUntilRef.current = performance.now() + CLICK_SUPPRESSION_MS;
        }
        gestureRef.current = null;
      }
      restoreBodyStyles();
      setPhase('idle');
    },
    [releaseCapture, restoreBodyStyles],
  );

  // Hydrate saved vertical offset (migrating legacy { x, y } by ignoring x) and keep bounds fresh.
  useEffect(() => {
    const element = elementRef.current;
    if (!element) return;

    const updateBounds = () => {
      const next = measureBounds(element);
      setBounds((current) =>
        current &&
        current.minY === next.minY &&
        current.maxY === next.maxY &&
        current.trackHeight === next.trackHeight
          ? current
          : next,
      );
    };

    try {
      const stored = parseStoredVerticalOffset(localStorage.getItem(STORAGE_KEY));
      const initialBounds = measureBounds(element);
      setBounds(initialBounds);
      if (stored) {
        const clamped = clampVerticalPosition(stored.y, initialBounds);
        setPreferredY(stored.y);
        if (stored.hadLegacyX) {
          saveY(clamped);
        }
      }
    } catch {
      /* Storage is optional. */
      updateBounds();
    }

    const observer =
      typeof MutationObserver === 'undefined'
        ? null
        : new MutationObserver(() => {
            updateBounds();
          });
    observer?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style'],
    });

    window.addEventListener('resize', updateBounds);
    window.addEventListener('orientationchange', updateBounds);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateBounds);
      window.removeEventListener('orientationchange', updateBounds);
      cancelGesture(false);
    };
  }, [cancelGesture, saveY]);

  // Cancel any in-progress hold or drag immediately if the launcher becomes hidden/disabled (e.g. chat opened).
  useEffect(() => {
    if (disabled) {
      cancelGesture(false);
    }
  }, [disabled, cancelGesture]);

  // Cancel active gestures if window loses focus or tab becomes hidden.
  useEffect(() => {
    if (phase === 'idle') return;
    const onBlur = () => cancelGesture(false);
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') cancelGesture(false);
    };
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [phase, cancelGesture]);

  // Prevent page scrolling on touch devices while actively dragging vertically.
  useEffect(() => {
    if (phase !== 'dragging') return;
    const preventScroll = (event: TouchEvent) => {
      if (event.cancelable) event.preventDefault();
    };
    window.addEventListener('touchmove', preventScroll, { passive: false });
    return () => {
      window.removeEventListener('touchmove', preventScroll);
    };
  }, [phase]);

  const shouldSuppressClick = useCallback(() => {
    if (performance.now() < suppressClickUntilRef.current) {
      suppressClickUntilRef.current = 0;
      return true;
    }
    return false;
  }, []);

  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      if (disabled || !event.isPrimary || event.button !== 0) return;
      cancelGesture(false);
      suppressClickUntilRef.current = 0;

      const element = event.currentTarget;
      const rect = element.getBoundingClientRect();
      const nextBounds = measureBounds(element);
      setBounds(nextBounds);

      const gesture: ActiveGesture = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originY: rect.top,
        bounds: nextBounds,
        active: false,
        feedbackTimer: null,
        holdTimer: null,
      };

      gesture.feedbackTimer = setTimeout(() => {
        if (gestureRef.current !== gesture || gesture.active) return;
        setPhase('holding');
      }, HOLD_FEEDBACK_DELAY_MS);

      gesture.holdTimer = setTimeout(() => {
        if (gestureRef.current !== gesture) return;
        gesture.active = true;
        gesture.feedbackTimer = null;
        gesture.holdTimer = null;
        suppressClickUntilRef.current = performance.now() + 60_000;
        applyDragBodyStyles();
        triggerHapticFeedback();
        setPreferredY(clampVerticalPosition(gesture.originY, gesture.bounds));
        setAnnouncement('Drag mode active. Slide up or down along the right edge to reposition.');
        setPhase('dragging');
      }, HOLD_MS);

      gestureRef.current = gesture;

      try {
        element.setPointerCapture(event.pointerId);
      } catch {
        /* Some synthetic/older browsers do not support capture here. */
      }
    },
    [applyDragBodyStyles, cancelGesture, disabled],
  );

  const onPointerMove = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      const current = gestureRef.current;
      if (!current || current.pointerId !== event.pointerId) return;

      const dx = event.clientX - current.startX;
      const dy = event.clientY - current.startY;

      if (!current.active) {
        if (Math.hypot(dx, dy) > MOVE_CANCEL_THRESHOLD_PX) {
          cancelGesture(true);
        }
        return;
      }

      // Strictly vertical movement: ignore horizontal delta so the tab never leaves the right edge.
      const nextY = clampVerticalPosition(current.originY + dy, current.bounds);
      setPreferredY(nextY);
    },
    [cancelGesture],
  );

  const finishPointer = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      const current = gestureRef.current;
      if (!current || current.pointerId !== event.pointerId) return;

      if (current.feedbackTimer !== null) clearTimeout(current.feedbackTimer);
      if (current.holdTimer !== null) clearTimeout(current.holdTimer);
      releaseCapture(current.pointerId);
      restoreBodyStyles();

      if (current.active) {
        suppressClickUntilRef.current = performance.now() + CLICK_SUPPRESSION_MS;
        if (event.type !== 'pointercancel') {
          const freshBounds = measureBounds(event.currentTarget);
          const nextY = clampVerticalPosition(
            current.originY + (event.clientY - current.startY),
            freshBounds,
          );
          setBounds(freshBounds);
          setPreferredY(nextY);
          saveY(nextY);
          if (Math.abs(nextY - current.originY) >= 4) {
            setAnnouncement('Chat button position updated.');
          }
        }
      }

      gestureRef.current = null;
      setPhase('idle');
    },
    [releaseCapture, restoreBodyStyles, saveY],
  );

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>) => {
      if (disabled) return;
      if (event.key === 'Enter' || event.key === ' ') {
        suppressClickUntilRef.current = 0;
        return;
      }
      const nextBounds = measureBounds(event.currentTarget);
      const currentY = event.currentTarget.getBoundingClientRect().top;
      const nextY = nextKeyboardVerticalOffset(currentY, event.key, nextBounds);
      if (nextY === null) return;

      event.preventDefault();
      setBounds(nextBounds);
      setPreferredY(nextY);
      saveY(nextY);
      setAnnouncement('Chat button position updated.');
    },
    [disabled, saveY],
  );

  const onContextMenu = useCallback((event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
  }, []);

  const onDragStart = useCallback((event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
  }, []);

  const clampedY =
    preferredY !== null && bounds !== null ? clampVerticalPosition(preferredY, bounds) : null;

  return {
    elementRef,
    y: clampedY,
    bounds,
    phase,
    announcement,
    shouldSuppressClick,
    onPointerDown,
    onPointerMove,
    finishPointer,
    onKeyDown,
    onContextMenu,
    onDragStart,
  };
}
