'use client';

import { useEffect, useId, useRef, useState } from 'react';

const activeTokens = new Set<string>();
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

/** Register an in-flight background task with the single global top loading bar. */
export function beginTopProgressActivity(token: string): void {
  if (activeTokens.has(token)) return;
  activeTokens.add(token);
  notifyListeners();
}

/** Release a previously registered background task from the global top loading bar. */
export function endTopProgressActivity(token: string): void {
  if (!activeTokens.delete(token)) return;
  notifyListeners();
}

export function subscribeTopProgressActivity(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function hasTopProgressActivity(): boolean {
  return activeTokens.size > 0;
}

export function getServerTopProgressSnapshot(): boolean {
  return false;
}

export type TopProgressActivityProps = {
  /** Whether this surface currently has an in-flight refresh or mutation. */
  readonly active: boolean;
  /** Accessible status message announced while active. */
  readonly activeLabel?: string | undefined;
  /** Accessible status message announced briefly after completing. */
  readonly doneLabel?: string | undefined;
};

/**
 * Headless bridge that drives the single global `<NavigationProgress />` top loading bar
 * without rendering any duplicate local progress bars inside headers, cards, or sheets.
 * Emits only a polite screen-reader status announcement.
 */
export function TopProgressActivity({
  active,
  activeLabel = 'Checking latest updates…',
  doneLabel = 'Updated.',
}: TopProgressActivityProps) {
  const token = useId();
  const wasActiveRef = useRef(false);
  const [recentlyDone, setRecentlyDone] = useState(false);

  useEffect(() => {
    if (!active) return;
    beginTopProgressActivity(token);
    return () => {
      endTopProgressActivity(token);
    };
  }, [active, token]);

  useEffect(() => {
    if (active) {
      wasActiveRef.current = true;
      setRecentlyDone(false);
      return;
    }

    if (!wasActiveRef.current) return;
    wasActiveRef.current = false;
    setRecentlyDone(true);

    const timer = window.setTimeout(() => {
      setRecentlyDone(false);
    }, 500);
    return () => {
      window.clearTimeout(timer);
    };
  }, [active]);

  const announcement = active ? activeLabel : recentlyDone ? doneLabel : '';

  return (
    <span className="sr-only" role="status" aria-live="polite">
      {announcement}
    </span>
  );
}
