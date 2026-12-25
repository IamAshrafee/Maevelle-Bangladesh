'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { ActivityBar } from '@/components/ui/activity-bar';

/** Debounce before showing navigation chrome so instant/cached navigations never flash. */
const NAV_FEEDBACK_DELAY_MS = 135;

/** Safety cap so aborted or blocked navigations never leave progress stuck. */
const NAV_SAFETY_TIMEOUT_MS = 8000;

function isInternalNavigationLink(anchor: HTMLAnchorElement): boolean {
  const href = anchor.getAttribute('href');
  if (!href || href.startsWith('#')) return false;
  if (anchor.hasAttribute('download')) return false;
  const target = anchor.getAttribute('target');
  if (target && target !== '_self') return false;

  try {
    const nextUrl = new URL(anchor.href, window.location.href);
    if (nextUrl.origin !== window.location.origin) return false;
    if (nextUrl.protocol !== 'http:' && nextUrl.protocol !== 'https:') return false;
    const currentUrl = new URL(window.location.href);
    // Same document + same query (or hash-only jump) doesn't trigger a route load.
    if (nextUrl.pathname === currentUrl.pathname && nextUrl.search === currentUrl.search) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function NavigationProgressInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname}?${searchParams.toString()}`;

  const [active, setActive] = useState(false);
  const debounceTimer = useRef<number | null>(null);
  const safetyTimer = useRef<number | null>(null);
  const pendingAnchor = useRef<HTMLAnchorElement | null>(null);

  const clearPendingState = () => {
    if (debounceTimer.current !== null) {
      window.clearTimeout(debounceTimer.current);
      debounceTimer.current = null;
    }
    if (safetyTimer.current !== null) {
      window.clearTimeout(safetyTimer.current);
      safetyTimer.current = null;
    }
    if (pendingAnchor.current) {
      delete pendingAnchor.current.dataset.navPending;
      pendingAnchor.current = null;
    }
    setActive(false);
  };

  // Clear immediately whenever the active route/query finishes updating.
  useEffect(() => {
    clearPendingState();
  }, [routeKey]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest<HTMLAnchorElement>('a[href]');
      if (!anchor || !isInternalNavigationLink(anchor)) return;

      clearPendingState();
      pendingAnchor.current = anchor;

      debounceTimer.current = window.setTimeout(() => {
        debounceTimer.current = null;
        if (pendingAnchor.current?.isConnected) {
          pendingAnchor.current.dataset.navPending = 'true';
        }
        setActive(true);
      }, NAV_FEEDBACK_DELAY_MS);

      safetyTimer.current = window.setTimeout(() => {
        safetyTimer.current = null;
        clearPendingState();
      }, NAV_SAFETY_TIMEOUT_MS);
    };

    const onPageHide = () => clearPendingState();

    document.addEventListener('click', onClick, { passive: true, capture: true });
    window.addEventListener('pagehide', onPageHide, { passive: true });
    return () => {
      clearPendingState();
      document.removeEventListener('click', onClick, { capture: true });
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[70]">
      <ActivityBar active={active} activeLabel="Loading page…" doneLabel="" placement="top" />
    </div>
  );
}

/**
 * Global debounced top progress bar reusing ActivityBar.
 * Wrapped in Suspense for App Router `useSearchParams()` compatibility.
 */
export function NavigationProgress() {
  return (
    <Suspense fallback={null}>
      <NavigationProgressInner />
    </Suspense>
  );
}
