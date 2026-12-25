'use client';

import { useEffect } from 'react';

const PRESS_TARGET_SELECTOR = [
  'button:not(:disabled):not([aria-disabled="true"])',
  'a[href]:not([aria-disabled="true"])',
  '[role="button"]:not([aria-disabled="true"])',
  '[role="menuitemradio"]:not([aria-disabled="true"])',
  '[role="radio"]:not([aria-disabled="true"])',
  '[role="tab"]:not([aria-disabled="true"])',
  'summary',
  '[data-pressable]:not([aria-disabled="true"])',
].join(',');

const TEXT_INPUT_SELECTOR = 'input, textarea, select, [contenteditable="true"]';

/** Distance (px) beyond which a touch pointer is treated as a scroll/swipe, not a tap. */
const SCROLL_CANCEL_DISTANCE_PX = 8;

/** Small arm delay (ms) on touch so scroll-start flickers don't flash pressed states. */
const TOUCH_ARM_DELAY_MS = 24;

/** Minimum visible beat (ms) for a valid quick tap so the eye registers feedback cleanly. */
const MIN_PRESS_VISIBLE_MS = 95;

type ActivePress = {
  element: HTMLElement;
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  armedAt: number | null;
  canceled: boolean;
  armTimer: number | null;
  releaseTimer: number | null;
};

function resolvePressTarget(rawTarget: EventTarget | null): HTMLElement | null {
  if (!(rawTarget instanceof Element)) return null;
  if (rawTarget.closest(TEXT_INPUT_SELECTOR)) return null;
  const candidate = rawTarget.closest<HTMLElement>(PRESS_TARGET_SELECTOR);
  if (!candidate) return null;
  if (
    candidate.hasAttribute('disabled') ||
    candidate.getAttribute('aria-disabled') === 'true'
  ) {
    return null;
  }
  return candidate;
}

/**
 * Single delegated observer driving `[data-pressed="true"]` for immediate,
 * quick-tap-reliable feedback across the storefront without scroll flicker
 * or per-component event listener overhead.
 */
export function TouchPressObserver() {
  useEffect(() => {
    let active: ActivePress | null = null;
    const releaseTimers = new Set<number>();

    const clearArmTimer = (state: ActivePress) => {
      if (state.armTimer !== null) {
        window.clearTimeout(state.armTimer);
        state.armTimer = null;
      }
    };

    const unmark = (element: HTMLElement) => {
      delete element.dataset.pressed;
    };

    const cancelActive = () => {
      if (!active) return;
      const state = active;
      active = null;
      state.canceled = true;
      clearArmTimer(state);
      if (state.releaseTimer !== null) {
        window.clearTimeout(state.releaseTimer);
        releaseTimers.delete(state.releaseTimer);
        state.releaseTimer = null;
      }
      unmark(state.element);
    };

    const arm = (state: ActivePress) => {
      if (state.canceled) return;
      state.armTimer = null;
      state.armedAt = performance.now();
      state.element.dataset.pressed = 'true';
    };

    const onPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0) return;
      cancelActive();

      const element = resolvePressTarget(event.target);
      if (!element) return;

      const state: ActivePress = {
        element,
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        startX: event.clientX,
        startY: event.clientY,
        armedAt: null,
        canceled: false,
        armTimer: null,
        releaseTimer: null,
      };
      active = state;

      if (event.pointerType === 'touch') {
        state.armTimer = window.setTimeout(() => {
          if (active === state) arm(state);
        }, TOUCH_ARM_DELAY_MS);
      } else {
        arm(state);
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!active || event.pointerId !== active.pointerId) return;
      if (active.pointerType !== 'touch') return;
      const dx = event.clientX - active.startX;
      const dy = event.clientY - active.startY;
      if (Math.hypot(dx, dy) > SCROLL_CANCEL_DISTANCE_PX) {
        cancelActive();
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      if (!active || event.pointerId !== active.pointerId) return;
      const state = active;
      active = null;

      clearArmTimer(state);
      if (state.canceled) {
        unmark(state.element);
        return;
      }

      // Ultra-fast valid touch tap lifted before armTimer fired: show it briefly now.
      if (state.armedAt === null) {
        arm(state);
      }

      const elapsed = performance.now() - (state.armedAt ?? performance.now());
      const remaining = Math.max(0, MIN_PRESS_VISIBLE_MS - elapsed);

      if (remaining === 0) {
        unmark(state.element);
        return;
      }

      const timer = window.setTimeout(() => {
        releaseTimers.delete(timer);
        if (state.element.isConnected && active?.element !== state.element) {
          unmark(state.element);
        }
      }, remaining);
      state.releaseTimer = timer;
      releaseTimers.add(timer);
    };

    const onScroll = () => {
      if (active && active.pointerType === 'touch') {
        cancelActive();
      }
    };

    document.addEventListener('pointerdown', onPointerDown, { passive: true, capture: true });
    document.addEventListener('pointermove', onPointerMove, { passive: true, capture: true });
    document.addEventListener('pointerup', onPointerUp, { passive: true, capture: true });
    document.addEventListener('pointercancel', cancelActive, { passive: true, capture: true });
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    window.addEventListener('blur', cancelActive, { passive: true });

    return () => {
      cancelActive();
      for (const timer of releaseTimers) window.clearTimeout(timer);
      releaseTimers.clear();
      document.removeEventListener('pointerdown', onPointerDown, { capture: true });
      document.removeEventListener('pointermove', onPointerMove, { capture: true });
      document.removeEventListener('pointerup', onPointerUp, { capture: true });
      document.removeEventListener('pointercancel', cancelActive, { capture: true });
      window.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('blur', cancelActive);
    };
  }, []);

  return null;
}
