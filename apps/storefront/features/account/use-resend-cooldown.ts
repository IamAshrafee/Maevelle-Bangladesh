'use client';

import { useCallback, useEffect, useState } from 'react';

const COOLDOWN_STORAGE_PREFIX = 'maevelle_auth_resend_until_v1:';
export const DEFAULT_RESEND_COOLDOWN_SECONDS = 60;

function readCooldownEnd(scope: string): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(`${COOLDOWN_STORAGE_PREFIX}${scope}`);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > Date.now() ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeCooldownEnd(scope: string, untilMs: number) {
  if (typeof window === 'undefined') return;
  try {
    if (untilMs > Date.now()) {
      window.localStorage.setItem(`${COOLDOWN_STORAGE_PREFIX}${scope}`, String(untilMs));
    } else {
      window.localStorage.removeItem(`${COOLDOWN_STORAGE_PREFIX}${scope}`);
    }
  } catch {
    // Storage is optional in restricted webviews; server limits remain authoritative.
  }
}

/** Formats wait durations calmly for inline rate-limit and resend feedback. */
export function formatWaitDuration(totalSeconds: number): string {
  const seconds = Math.max(1, Math.ceil(totalSeconds));
  if (seconds < 60) {
    return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  }
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) {
    return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  }
  const hours = Math.ceil(minutes / 60);
  return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}

/**
 * Shared client-side countdown synced to server cooldown/Retry-After hints.
 * Scoped per action + normalized email so fixing a typo unlocks immediate retry.
 * Server-side rate limits remain authoritative.
 */
export function useResendCooldown(scope: 'verification' | 'forgot', email?: string) {
  const normalized = (email ?? '').trim().toLowerCase();
  const storageKey = normalized ? `${scope}:${normalized}` : scope;
  const [untilMs, setUntilMs] = useState<number>(() => readCooldownEnd(storageKey));
  const [now, setNow] = useState<number>(() => Date.now());

  useEffect(() => {
    const stored = readCooldownEnd(storageKey);
    setUntilMs(stored);
    setNow(Date.now());
  }, [storageKey]);

  useEffect(() => {
    if (untilMs <= Date.now()) return;
    const tick = () => {
      const current = Date.now();
      setNow(current);
      if (current >= untilMs) {
        setUntilMs(0);
        writeCooldownEnd(storageKey, 0);
      }
    };
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [storageKey, untilMs]);

  const start = useCallback(
    (seconds: number = DEFAULT_RESEND_COOLDOWN_SECONDS, targetEmail?: string) => {
      const key =
        targetEmail && targetEmail.trim()
          ? `${scope}:${targetEmail.trim().toLowerCase()}`
          : storageKey;
      const safeSeconds = Math.max(1, Math.min(3600, Math.ceil(seconds)));
      const nextUntil = Date.now() + safeSeconds * 1000;
      setNow(Date.now());
      if (key === storageKey) {
        setUntilMs(nextUntil);
      }
      writeCooldownEnd(key, nextUntil);
    },
    [scope, storageKey],
  );

  const clear = useCallback(() => {
    setUntilMs(0);
    writeCooldownEnd(storageKey, 0);
  }, [storageKey]);

  const remainingSeconds = untilMs > now ? Math.ceil((untilMs - now) / 1000) : 0;

  return {
    remainingSeconds,
    coolingDown: remainingSeconds > 0,
    start,
    clear,
  };
}
