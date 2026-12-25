'use client';

import { useEffect, useSyncExternalStore } from 'react';
import {
  computeKeyboardViewportState,
  isEditableTextElement,
} from '@/lib/forms/mobile-form-utils';

const KEYBOARD_OPEN_ATTR = 'keyboardOpen';
const KEYBOARD_OFFSET_PROP = '--storefront-keyboard-offset';

let currentOpen = false;
let currentHeight = 0;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function setKeyboardSnapshot(open: boolean, height: number): void {
  const root = typeof document === 'undefined' ? null : document.documentElement;
  if (root) {
    if (open) {
      root.dataset[KEYBOARD_OPEN_ATTR] = 'true';
      root.style.setProperty(KEYBOARD_OFFSET_PROP, `${height}px`);
    } else {
      delete root.dataset[KEYBOARD_OPEN_ATTR];
      root.style.setProperty(KEYBOARD_OFFSET_PROP, '0px');
    }
  }

  if (currentOpen !== open || currentHeight !== height) {
    currentOpen = open;
    currentHeight = height;
    notify();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Hydration-safe subscription to mobile soft-keyboard visibility.
 * Always returns `false` during SSR and initial hydration.
 */
export function useKeyboardOpen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => currentOpen,
    () => false,
  );
}

/**
 * Single root observer syncing `window.visualViewport` keyboard state to
 * `<html data-keyboard-open="true">` and `--storefront-keyboard-offset` without
 * per-pixel React re-renders or ScrollMemory/history side effects.
 */
export function KeyboardViewportObserver() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;

    let frame = 0;
    let blurTimer: number | null = null;

    const sync = () => {
      const next = computeKeyboardViewportState({
        layoutHeight: window.innerHeight,
        visualHeight: viewport.height,
        offsetTop: viewport.offsetTop,
        scale: viewport.scale,
      });

      const activeIsEditable = isEditableTextElement(document.activeElement);
      // Treat keyboard as open only when viewport actually shrank significantly.
      // This avoids hiding bottom chrome during desktop/hardware-keyboard focus
      // while reacting immediately to Android Back-button keyboard dismissal.
      if (next.open && (activeIsEditable || next.height > 160)) {
        setKeyboardSnapshot(true, next.height);
      } else if (!next.open) {
        setKeyboardSnapshot(false, 0);
      }
    };

    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    };

    const onFocusOut = () => {
      if (blurTimer !== null) window.clearTimeout(blurTimer);
      // Brief grace period avoids chrome flicker when jumping between adjacent fields.
      blurTimer = window.setTimeout(() => {
        blurTimer = null;
        if (!isEditableTextElement(document.activeElement)) {
          schedule();
        }
      }, 90);
    };

    sync();
    viewport.addEventListener('resize', schedule, { passive: true });
    viewport.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('orientationchange', schedule, { passive: true });
    window.addEventListener('pageshow', schedule, { passive: true });
    document.addEventListener('focusin', schedule, { passive: true });
    document.addEventListener('focusout', onFocusOut, { passive: true });

    return () => {
      cancelAnimationFrame(frame);
      if (blurTimer !== null) window.clearTimeout(blurTimer);
      viewport.removeEventListener('resize', schedule);
      viewport.removeEventListener('scroll', schedule);
      window.removeEventListener('orientationchange', schedule);
      window.removeEventListener('pageshow', schedule);
      document.removeEventListener('focusin', schedule);
      document.removeEventListener('focusout', onFocusOut);
      setKeyboardSnapshot(false, 0);
    };
  }, []);

  return null;
}
