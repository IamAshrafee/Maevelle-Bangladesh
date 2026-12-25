'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityBar } from '@/components/ui/activity-bar';
import {
  DEFAULT_LOADING_DELAY_MS,
  DEFAULT_MIN_DISPLAY_MS,
  useDelayedLoading,
} from '@/components/ui/delayed-loading';
import {
  getServerTopProgressSnapshot,
  hasTopProgressActivity,
  subscribeTopProgressActivity,
} from './navigation-progress-store';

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

  const [navPending, setNavPending] = useState(false);
  const hasBackgroundActivity = useSyncExternalStore(
    subscribeTopProgressActivity,
    hasTopProgressActivity,
    getServerTopProgressSnapshot,
  );
  const navActive = useDelayedLoading(navPending, {
    delayMs: DEFAULT_LOADING_DELAY_MS,
    minDisplayMs: DEFAULT_MIN_DISPLAY_MS,
  });
  const activityActive = useDelayedLoading(hasBackgroundActivity, {
    delayMs: DEFAULT_LOADING_DELAY_MS,
    minDisplayMs: DEFAULT_MIN_DISPLAY_MS,
  });
  const safetyTimer = useRef<number | null>(null);
  const pendingTarget = useRef<HTMLElement | null>(null);

  const clearPendingState = () => {
    if (safetyTimer.current !== null) {
      window.clearTimeout(safetyTimer.current);
      safetyTimer.current = null;
    }
    if (pendingTarget.current) {
      delete pendingTarget.current.dataset.navPending;
      pendingTarget.current = null;
    }
    setNavPending(false);
  };

  // Clear pending route state immediately whenever the active route/query finishes updating.
  useEffect(() => {
    clearPendingState();
  }, [routeKey]);

  // Apply subtle target dimming only after the anti-flash threshold actually crosses.
  useEffect(() => {
    const target = pendingTarget.current;
    if (!target) return;
    if (navActive && navPending && target.isConnected) {
      target.dataset.navPending = 'true';
    } else if (!navPending) {
      delete target.dataset.navPending;
    }
  }, [navActive, navPending]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      let anchor = target.closest<HTMLAnchorElement>('a[href]');
      let dimTarget: HTMLElement | null = anchor;

      // Support clickable cards (e.g. ProductCard) that route via article.onClick.
      if (!anchor && !target.closest('button, input, select, textarea, [role="button"]')) {
        const card = target.closest<HTMLElement>('[data-product-id], [data-scroll-anchor]');
        if (card) {
          anchor = card.querySelector<HTMLAnchorElement>('a[href]');
          dimTarget = card;
        }
      } else if (anchor) {
        // When tapping the transparent overlay link inside a product card, dim the card itself
        // so the pending cue is actually visible instead of fading an empty anchor.
        const card = anchor.closest<HTMLElement>('[data-product-id], [data-scroll-anchor]');
        if (card && anchor.getAttribute('aria-hidden') === 'true') {
          dimTarget = card;
        }
      }

      if (!anchor || !dimTarget || !isInternalNavigationLink(anchor)) return;

      clearPendingState();
      pendingTarget.current = dimTarget;
      setNavPending(true);

      safetyTimer.current = window.setTimeout(() => {
        safetyTimer.current = null;
        clearPendingState();
      }, NAV_SAFETY_TIMEOUT_MS);
    };

    const onPageHide = () => {
      clearPendingState();
    };

    document.addEventListener('click', onClick, { passive: true, capture: true });
    window.addEventListener('pagehide', onPageHide, { passive: true });
    return () => {
      clearPendingState();
      document.removeEventListener('click', onClick, { capture: true });
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  const active = navActive || activityActive;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[70]">
      <ActivityBar
        active={active}
        activeLabel={navActive ? 'Loading page…' : ''}
        doneLabel=""
        placement="top"
      />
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
