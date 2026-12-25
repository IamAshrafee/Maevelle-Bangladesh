'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef } from 'react';
import {
  shouldAllowSpeculativePreload,
  type NetworkInformationLike,
} from '@/lib/media/preload';

/** Short hover-intent debounce (60–100ms) so fast cursor sweeps never spam prefetch requests. */
export const HOVER_PREFETCH_DELAY_MS = 80;

const MAX_PREFETCHED_HREFS = 120;
const prefetchedHrefs = new Set<string>();

function normalizePrefetchHref(href: string | null | undefined): string | null {
  if (!href) return null;
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith('#') || !trimmed.startsWith('/')) return null;
  return trimmed;
}

function recordPrefetch(href: string): boolean {
  if (prefetchedHrefs.has(href)) return false;
  if (prefetchedHrefs.size >= MAX_PREFETCHED_HREFS) {
    const oldest = prefetchedHrefs.values().next().value;
    if (oldest !== undefined) prefetchedHrefs.delete(oldest);
  }
  prefetchedHrefs.add(href);
  return true;
}

export function prefetchRouteOnIntent(
  router: { prefetch: (href: string) => void },
  href: string | null | undefined,
  options?: {
    readonly navigatorOverride?: { readonly connection?: NetworkInformationLike };
  },
): boolean {
  if (!shouldAllowSpeculativePreload(options?.navigatorOverride)) return false;
  const normalized = normalizePrefetchHref(href);
  if (!normalized || !recordPrefetch(normalized)) return false;
  router.prefetch(normalized);
  return true;
}

/**
 * Disciplined, data-aware intent prefetch hook for product cards, nav links, and
 * search hits.
 *
 * - Debounces mouse hover (`80ms`) so incidental sweeps skip work.
 * - Triggers immediately on keyboard focus or touch `pointerdown`.
 * - Deduplicates across the session and respects `saveData` / `2g` / `slow-2g`.
 */
export function useIntentPrefetch(
  href?: string | null,
  hoverDelayMs: number = HOVER_PREFETCH_DELAY_MS,
) {
  const router = useRouter();
  const timerRef = useRef<number | null>(null);
  const hrefRef = useRef(href);
  hrefRef.current = href;

  const cancelPrefetch = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const prefetchNow = useCallback(
    (targetHref?: string | null) => {
      cancelPrefetch();
      prefetchRouteOnIntent(router, targetHref ?? hrefRef.current);
    },
    [cancelPrefetch, router],
  );

  const schedulePrefetch = useCallback(
    (targetHref?: string | null) => {
      const nextHref = targetHref ?? hrefRef.current;
      const normalized = normalizePrefetchHref(nextHref);
      if (!normalized || prefetchedHrefs.has(normalized)) return;
      if (!shouldAllowSpeculativePreload()) return;
      cancelPrefetch();
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        prefetchRouteOnIntent(router, normalized);
      }, hoverDelayMs);
    },
    [cancelPrefetch, hoverDelayMs, router],
  );

  useEffect(() => cancelPrefetch, [cancelPrefetch]);

  return { schedulePrefetch, prefetchNow, cancelPrefetch };
}

/** Clears the in-memory route prefetch dedupe cache (intended strictly for unit tests). */
export function resetPrefetchCacheForTesting(): void {
  prefetchedHrefs.clear();
}
