import { useSyncExternalStore } from 'react';

export type StorefrontToastIcon = 'bag' | 'heart' | 'heart-outline' | 'check' | 'alert';

export const DEFAULT_TOAST_DURATION_MS = 2600;
export const ACTION_TOAST_DURATION_MS = 5500;

export type StorefrontToastAction =
  | {
      readonly label: string;
      readonly ariaLabel?: string | undefined;
      readonly onClick: () => void | Promise<unknown>;
      readonly href?: never;
    }
  | {
      readonly label: string;
      readonly ariaLabel?: string | undefined;
      readonly href: string;
      readonly onClick?: never;
    };

export type StorefrontToastOptions = {
  readonly message: string;
  readonly icon?: StorefrontToastIcon | undefined;
  readonly action?: StorefrontToastAction | undefined;
  readonly durationMs?: number | undefined;
  readonly tone?: 'neutral' | 'danger' | undefined;
  readonly dismissible?: boolean | undefined;
};

export type StorefrontToastState = {
  readonly message: string;
  readonly icon: StorefrontToastIcon | undefined;
  readonly action: StorefrontToastAction | undefined;
  readonly actionPending: boolean;
  readonly paused: boolean;
  readonly tone: 'neutral' | 'danger';
  readonly dismissible: boolean;
  readonly durationMs: number;
  readonly revision: number;
};

let currentToast: StorefrontToastState | null = null;
let revisionCounter = 0;
let dismissTimer: ReturnType<typeof setTimeout> | null = null;
let remainingMs = 0;
let timerStartedAt = 0;
let paused = false;
let firedRevision: number | null = null;
const listeners = new Set<() => void>();

let bagDrawerOpener: (() => void) | null = null;

function notify() {
  for (const listener of listeners) listener();
}

function clearTimer() {
  if (dismissTimer) {
    clearTimeout(dismissTimer);
    dismissTimer = null;
  }
}

function scheduleDismiss(delayMs: number) {
  clearTimer();
  remainingMs = delayMs;
  timerStartedAt = Date.now();
  if (paused || delayMs <= 0) return;
  dismissTimer = setTimeout(() => {
    dismissTimer = null;
    remainingMs = 0;
    currentToast = null;
    notify();
  }, delayMs);
}

/** Register the global Bag Drawer opener so toast actions open the drawer in place. */
export function registerBagDrawerOpener(opener: (() => void) | null): void {
  bagDrawerOpener = opener;
}

/** Open the Bag Drawer if registered, otherwise return false so callers can fall back. */
export function tryOpenBagDrawer(): boolean {
  if (!bagDrawerOpener) return false;
  bagDrawerOpener();
  return true;
}

export function showStorefrontToast(options: StorefrontToastOptions): number {
  if (typeof window === 'undefined') return 0;
  revisionCounter += 1;
  const revision = revisionCounter;
  const durationMs =
    options.durationMs ?? (options.action ? ACTION_TOAST_DURATION_MS : DEFAULT_TOAST_DURATION_MS);
  currentToast = {
    message: options.message,
    icon: options.icon,
    action: options.action,
    actionPending: false,
    paused: false,
    tone: options.tone ?? 'neutral',
    dismissible: options.dismissible ?? false,
    durationMs,
    revision,
  };
  firedRevision = null;
  paused = false;
  notify();
  scheduleDismiss(durationMs);
  return revision;
}

export function dismissStorefrontToast(revision?: number): void {
  if (!currentToast) return;
  if (revision !== undefined && currentToast.revision !== revision) return;
  clearTimer();
  remainingMs = 0;
  paused = false;
  firedRevision = null;
  currentToast = null;
  notify();
}

export function pauseStorefrontToast(): void {
  if (!currentToast || paused) return;
  paused = true;
  if (dismissTimer) {
    const elapsed = Date.now() - timerStartedAt;
    remainingMs = Math.max(800, remainingMs - elapsed);
    clearTimer();
  }
  currentToast = { ...currentToast, paused: true };
  notify();
}

export function resumeStorefrontToast(): void {
  if (!currentToast || !paused || currentToast.actionPending) return;
  paused = false;
  currentToast = { ...currentToast, paused: false };
  notify();
  scheduleDismiss(remainingMs > 0 ? remainingMs : currentToast.durationMs);
}

/**
 * Single-fire, idempotent runner for toast action buttons (such as Undo or Retry).
 * - Rapid double-taps cannot execute the action twice for the same toast revision.
 * - Async actions hold the toast open in a pending state without dismissing prematurely.
 * - If the action opens a new toast (e.g. an error or confirmation), that new toast stays visible.
 */
export function triggerStorefrontToastAction(revision: number): void {
  const active = currentToast;
  if (!active || active.revision !== revision) return;
  if (!active.action || !active.action.onClick) return;
  if (firedRevision === revision || active.actionPending) return;

  firedRevision = revision;
  let result: void | Promise<unknown>;
  try {
    result = active.action.onClick();
  } catch {
    if (currentToast?.revision === revision) {
      showStorefrontToast({
        message: "Couldn't complete that action. Please try again.",
        icon: 'alert',
        tone: 'danger',
      });
    }
    return;
  }

  if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
    if (currentToast?.revision === revision) {
      pauseStorefrontToast();
      currentToast = { ...currentToast, actionPending: true };
      notify();
    }
    Promise.resolve(result).then(
      () => {
        if (currentToast?.revision === revision) {
          dismissStorefrontToast(revision);
        }
      },
      () => {
        if (currentToast?.revision === revision) {
          showStorefrontToast({
            message: "Couldn't complete that action. Please try again.",
            icon: 'alert',
            tone: 'danger',
          });
        }
      },
    );
    return;
  }

  // Synchronous action: dismiss unless the callback itself presented a replacement toast.
  if (currentToast?.revision === revision) {
    dismissStorefrontToast(revision);
  }
}

export function getStorefrontToastSnapshot(): StorefrontToastState | null {
  return currentToast;
}

/** Test-only helper to clear timers and state cleanly between unit tests. */
export function resetStorefrontToastForTests(): void {
  clearTimer();
  remainingMs = 0;
  timerStartedAt = 0;
  paused = false;
  firedRevision = null;
  currentToast = null;
  notify();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useStorefrontToast(): StorefrontToastState | null {
  return useSyncExternalStore(subscribe, getStorefrontToastSnapshot, () => null);
}
