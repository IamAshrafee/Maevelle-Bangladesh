'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useLayoutEffect, useRef } from 'react';
import {
  buildRouteKey,
  captureScrollAnchor,
  captureScrollRails,
  ensureHistoryNavKey,
  getInitialNavigationType,
  readHistoryNavKey,
  resolveNavigationIntent,
  SCROLL_RESTORED_EVENT,
  scrollMemoryStore,
  setActiveHistoryKey,
  startScrollRestoration,
  type RestoreController,
} from '@/lib/navigation/scroll-memory';

const SCROLL_SAVE_DEBOUNCE_MS = 180;

function isInternalNavigationAnchor(anchor: HTMLAnchorElement): boolean {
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
    if (nextUrl.pathname === currentUrl.pathname && nextUrl.search === currentUrl.search) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function isProductCardNavigationClick(target: Element): boolean {
  if (target.closest('button, input, select, textarea, [role="button"], a[href]')) return false;
  return Boolean(target.closest('[data-scroll-anchor], [data-product-id]'));
}

function ScrollMemoryObserverInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  const routeKey = buildRouteKey(pathname, search);

  const isFirstCommitRef = useRef(true);
  const prevPathnameRef = useRef<string | null>(null);
  const prevRouteKeyRef = useRef<string | null>(null);
  const currentKeyRef = useRef<string | null>(null);
  const currentRouteKeyRef = useRef(routeKey);
  const navigatingAwayRef = useRef(false);
  const pendingPopStateRef = useRef<{ active: boolean; stateKey: string | null }>({
    active: false,
    stateKey: null,
  });
  const restoreControllerRef = useRef<RestoreController | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const bfcacheRestoredRef = useRef(false);

  // Take over scroll restoration cleanly so browser auto-restore never clamps
  // early on Suspense/loading skeletons during Next.js soft navigations.
  useEffect(() => {
    const previous = window.history.scrollRestoration;
    try {
      window.history.scrollRestoration = 'manual';
    } catch {
      // Ignore restricted environments.
    }

    const cancelActiveRestore = () => {
      restoreControllerRef.current?.cancel();
      restoreControllerRef.current = null;
    };

    const clearSaveTimer = () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };

    const saveSnapshot = (options?: {
      anchorTarget?: EventTarget | null;
      persist?: boolean;
      overrideKey?: string;
    }) => {
      const key = options?.overrideKey ?? currentKeyRef.current ?? ensureHistoryNavKey();
      if (!key) return;
      if (!options?.overrideKey) {
        currentKeyRef.current = key;
        setActiveHistoryKey(key);
      }
      const anchor =
        options?.anchorTarget !== undefined ? captureScrollAnchor(options.anchorTarget) : undefined;
      const rails = captureScrollRails();
      scrollMemoryStore.set(
        key,
        {
          url: currentRouteKeyRef.current,
          scrollY: window.scrollY,
          ...(anchor ? { anchor } : {}),
          ...(rails ? { rails } : {}),
        },
        { persist: options?.persist !== false },
      );
    };

    const onScroll = () => {
      if (navigatingAwayRef.current) return;
      clearSaveTimer();
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        if (!restoreControllerRef.current && !navigatingAwayRef.current) {
          saveSnapshot({ persist: true });
        }
      }, SCROLL_SAVE_DEBOUNCE_MS);
    };

    const onClickCapture = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target;
      if (!(target instanceof Element)) return;

      const anchorEl = target.closest<HTMLAnchorElement>('a[href]');
      const shouldCapture =
        (anchorEl && isInternalNavigationAnchor(anchorEl)) ||
        isProductCardNavigationClick(target);
      if (!shouldCapture) return;

      cancelActiveRestore();
      clearSaveTimer();
      saveSnapshot({ anchorTarget: target, persist: true });
      navigatingAwayRef.current = true;
    };

    const onPopState = (event: PopStateEvent) => {
      clearSaveTimer();
      const wasRestoring = restoreControllerRef.current !== null;
      cancelActiveRestore();
      // Preserve the departing entry's scroll position so Forward navigation restores it too.
      if (!wasRestoring && currentKeyRef.current && !navigatingAwayRef.current) {
        saveSnapshot({ overrideKey: currentKeyRef.current, persist: true });
      }
      navigatingAwayRef.current = false;
      const targetKey = readHistoryNavKey(event.state);
      pendingPopStateRef.current = { active: true, stateKey: targetKey };
    };

    const onPageShow = (event: PageTransitionEvent) => {
      navigatingAwayRef.current = false;
      if (event.persisted) {
        // Native browser bfcache restored the exact DOM and scroll position;
        // do not fight the browser snapshot or iOS swipe-back gesture.
        bfcacheRestoredRef.current = true;
        cancelActiveRestore();
        const key = readHistoryNavKey(window.history.state);
        if (key) {
          currentKeyRef.current = key;
          setActiveHistoryKey(key);
        }
        window.dispatchEvent(
          new CustomEvent(SCROLL_RESTORED_EVENT, { detail: { scrollY: window.scrollY } }),
        );
      }
    };

    const onPageHide = () => {
      clearSaveTimer();
      if (!restoreControllerRef.current && !navigatingAwayRef.current) {
        saveSnapshot({ persist: true });
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        clearSaveTimer();
        if (!restoreControllerRef.current && !navigatingAwayRef.current) {
          saveSnapshot({ persist: true });
        }
      }
    };

    document.addEventListener('click', onClickCapture, { passive: true, capture: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('popstate', onPopState, { passive: true });
    window.addEventListener('pageshow', onPageShow, { passive: true });
    window.addEventListener('pagehide', onPageHide, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange, { passive: true });

    return () => {
      cancelActiveRestore();
      clearSaveTimer();
      document.removeEventListener('click', onClickCapture, { capture: true });
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      try {
        window.history.scrollRestoration = previous;
      } catch {
        // Ignore restricted environments.
      }
    };
  }, []);

  // Pre-paint restoration on Back/Forward and clean scroll-to-top on forward pathname changes.
  useLayoutEffect(() => {
    const isInitialLoad = isFirstCommitRef.current;
    isFirstCommitRef.current = false;

    const prevPathname = prevPathnameRef.current;
    const prevRouteKey = prevRouteKeyRef.current;
    prevPathnameRef.current = pathname;
    prevRouteKeyRef.current = routeKey;
    currentRouteKeyRef.current = routeKey;
    navigatingAwayRef.current = false;

    if (bfcacheRestoredRef.current) {
      bfcacheRestoredRef.current = false;
      pendingPopStateRef.current = { active: false, stateKey: null };
      return;
    }

    const pop = pendingPopStateRef.current;
    pendingPopStateRef.current = { active: false, stateKey: null };

    const intent = resolveNavigationIntent({
      isPopState: pop.active,
      isInitialLoad,
      initialNavType: isInitialLoad ? getInitialNavigationType() : 'navigate',
      prevPathname,
      nextPathname: pathname,
      hash: window.location.hash,
    });

    restoreControllerRef.current?.cancel();
    restoreControllerRef.current = null;

    if (intent === 'traverse') {
      const targetKey = pop.stateKey ?? ensureHistoryNavKey();
      currentKeyRef.current = targetKey;
      setActiveHistoryKey(targetKey);
      const saved = scrollMemoryStore.get(targetKey);
      if (saved && saved.url === routeKey) {
        restoreControllerRef.current = startScrollRestoration(saved, {
          onSettled: () => {
            restoreControllerRef.current = null;
          },
        });
      }
      return;
    }

    // Next.js copies the previous entry's custom `history.state` on pushState.
    // Force a fresh key whenever a non-initial navigation moves to a new routeKey
    // so multi-hop visits to the same URL never overwrite each other.
    const existingEntry = scrollMemoryStore.get(readHistoryNavKey(window.history.state));
    const shouldForceNewKey =
      !isInitialLoad &&
      (prevRouteKey !== routeKey || (existingEntry !== undefined && existingEntry.url !== routeKey));
    const nextKey = ensureHistoryNavKey(window.history, { forceNew: shouldForceNewKey });
    currentKeyRef.current = nextKey;
    setActiveHistoryKey(nextKey);

    if (intent === 'forward' && !isInitialLoad && window.scrollY > 0) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      window.dispatchEvent(new CustomEvent(SCROLL_RESTORED_EVENT, { detail: { scrollY: 0 } }));
    }
  }, [pathname, routeKey]);

  return null;
}

/**
 * Global storefront scroll memory & back-navigation continuity observer.
 * Wrapped in Suspense for App Router `useSearchParams()` compatibility.
 */
export function ScrollMemoryObserver() {
  return (
    <Suspense fallback={null}>
      <ScrollMemoryObserverInner />
    </Suspense>
  );
}
