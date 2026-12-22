import { useSyncExternalStore } from 'react';

export type StorefrontToastIcon = 'bag' | 'heart' | 'heart-outline' | 'check' | 'alert';

export type StorefrontToastAction =
  | { readonly label: string; readonly onClick: () => void; readonly href?: never }
  | { readonly label: string; readonly href: string; readonly onClick?: never };

export type StorefrontToastOptions = {
  readonly message: string;
  readonly icon?: StorefrontToastIcon | undefined;
  readonly action?: StorefrontToastAction | undefined;
  readonly durationMs?: number | undefined;
  readonly tone?: 'neutral' | 'danger' | undefined;
};

export type StorefrontToastState = {
  readonly message: string;
  readonly icon: StorefrontToastIcon | undefined;
  readonly action: StorefrontToastAction | undefined;
  readonly tone: 'neutral' | 'danger';
  readonly durationMs: number;
  readonly revision: number;
};

let currentToast: StorefrontToastState | null = null;
let revisionCounter = 0;
let dismissTimer: ReturnType<typeof setTimeout> | null = null;
let remainingMs = 0;
let timerStartedAt = 0;
let paused = false;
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

export function showStorefrontToast(options: StorefrontToastOptions): void {
  if (typeof window === 'undefined') return;
  revisionCounter += 1;
  const durationMs = options.durationMs ?? (options.action ? 4200 : 2600);
  currentToast = {
    message: options.message,
    icon: options.icon,
    action: options.action,
    tone: options.tone ?? 'neutral',
    durationMs,
    revision: revisionCounter,
  };
  paused = false;
  notify();
  scheduleDismiss(durationMs);
}

export function dismissStorefrontToast(): void {
  if (!currentToast) return;
  clearTimer();
  remainingMs = 0;
  paused = false;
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
}

export function resumeStorefrontToast(): void {
  if (!currentToast || !paused) return;
  paused = false;
  scheduleDismiss(remainingMs > 0 ? remainingMs : currentToast.durationMs);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useStorefrontToast(): StorefrontToastState | null {
  return useSyncExternalStore(
    subscribe,
    () => currentToast,
    () => null,
  );
}
