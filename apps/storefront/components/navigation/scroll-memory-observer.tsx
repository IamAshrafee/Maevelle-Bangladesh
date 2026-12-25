'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useLayoutEffect, useRef } from 'react';
import {
  buildRouteKey,
  captureScrollAnchor,
  captureScrollRails,
  consumeInPlaceReplaceRouteKey,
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

const SCROLL_SAVE_DEBOUNCE_MS = 150;
const NAVIGATING_AWAY_GUARD_MS = 1500;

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
  const navigatingGuardTimerRef = useRef<number | null>(null);
  const pendingPopStateRef = useRef<{ active: boolean; stateKey: string | null }>({
    active: false,
    stateKey: null,
  });
  const restoreControllerRef = useRef<RestoreController | null>(null);
  const activeRestoreKeyRef = useRef<string | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const bfcacheRestoredRef = useRef(false);
  const keyboardModalityRef = useRef(false);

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
      activeRestoreKeyRef.current = null;
    };

    const clearScrollRaf = () => {
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
    };

    const clearSaveTimer = () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };

    const clearNavigatingGuard = () => {
      if (navigatingGuardTimerRef.current !== null) {
        window.clearTimeout(navigatingGuardTimerRef.current);
        navigatingGuardTimerRef.current = null;
      }
    };

    const markNavigatingAway = () => {
      navigatingAwayRef.current = true;
      clearNavigatingGuard();
      // Self-clear if a capture-phase click is aborted or never commits a route change.
      navigatingGuardTimerRef.current = window.setTimeout(() => {
        navigatingGuardTimerRef.current = null;
        navigatingAwayRef.current = false;
      }, NAVIGATING_AWAY_GUARD_MS);
    };

    const saveSnapshot = (options?: {
      anchorTarget?: EventTarget | null;
      keyboardTriggered?: boolean;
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
          scrollX: window.scrollX,
          viewportWidth: window.innerWidth,
          docHeight: document.documentElement.scrollHeight,
          ...(anchor ? { anchor } : {}),
          ...(options?.keyboardTriggered !== undefined
            ? { keyboardTriggered: options.keyboardTriggered }
            : {}),
          ...(rails ? { rails } : {}),
        },
        { persist: options?.persist !== false },
      );
    };

    const onKeyDownModality = (event: KeyboardEvent) => {
      if (event.key === 'Tab' || event.key === 'Enter' || event.key === ' ') {
        keyboardModalityRef.current = true;
      }
    };

    const onPointerDownModality = () => {
      keyboardModalityRef.current = false;
    };

    const onScroll = () => {
      if (navigatingAwayRef.current || restoreControllerRef.current) return;
      // rAF-throttled in-memory capture guarantees programmatic button navigations
      // always see frame-accurate scrollY/scrollX even before the storage flush fires.
      if (scrollRafRef.current === null) {
        scrollRafRef.current = window.requestAnimationFrame(() => {
          scrollRafRef.current = null;
          if (!restoreControllerRef.current && !navigatingAwayRef.current) {
            saveSnapshot({ persist: false });
          }
        });
      }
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
      clearScrollRaf();
      clearSaveTimer();
      const keyboardTriggered = event.detail === 0 || keyboardModalityRef.current;
      saveSnapshot({ anchorTarget: target, keyboardTriggered, persist: true });
      markNavigatingAway();
    };

    const onPopState = (event: PopStateEvent) => {
      clearScrollRaf();
      clearSaveTimer();
      clearNavigatingGuard();

      const targetKey = readHistoryNavKey(event.state);
      const nextRouteKey = buildRouteKey(window.location.pathname, window.location.search);

      // If this popstate is the trailing browser event for the exact traversal whose
      // React commit already started restoring in useLayoutEffect, do not cancel it.
      if (
        nextRouteKey === currentRouteKeyRef.current &&
        restoreControllerRef.current !== null &&
        targetKey !== null &&
        targetKey === activeRestoreKeyRef.current
      ) {
        pendingPopStateRef.current = { active: false, stateKey: null };
        return;
      }

      const wasRestoring = restoreControllerRef.current !== null;
      cancelActiveRestore();
      // Preserve the departing entry's scroll position so Forward navigation restores it too.
      if (!wasRestoring && currentKeyRef.current && !navigatingAwayRef.current) {
        saveSnapshot({ overrideKey: currentKeyRef.current, persist: true });
      }
      navigatingAwayRef.current = false;

      // Same pathname+search popstate (e.g., Back from a #hash anchor) never triggers
      // useLayoutEffect([pathname, routeKey]). Clear pendingPopState immediately so the
      // next forward navigation is never misclassified as a traverse.
      if (nextRouteKey === currentRouteKeyRef.current) {
        pendingPopStateRef.current = { active: false, stateKey: null };
        if (targetKey) {
          currentKeyRef.current = targetKey;
          setActiveHistoryKey(targetKey);
        }
        return;
      }

      pendingPopStateRef.current = { active: true, stateKey: targetKey };
    };

    const onPageShow = (event: PageTransitionEvent) => {
      clearNavigatingGuard();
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
      clearScrollRaf();
      clearSaveTimer();
      clearNavigatingGuard();
      if (!restoreControllerRef.current && !navigatingAwayRef.current) {
        saveSnapshot({ persist: true });
      } else {
        scrollMemoryStore.flush();
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        clearScrollRaf();
        clearSaveTimer();
        if (!restoreControllerRef.current && !navigatingAwayRef.current) {
          saveSnapshot({ persist: true });
        } else {
          scrollMemoryStore.flush();
        }
      }
    };

    window.addEventListener('keydown', onKeyDownModality, { passive: true, capture: true });
    window.addEventListener('pointerdown', onPointerDownModality, { passive: true, capture: true });
    document.addEventListener('click', onClickCapture, { passive: true, capture: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    // Capture phase ensures our popstate runs strictly before Next.js AppRouter's
    // bubble-phase popstate handler, which can commit a traverse render synchronously
    // before bubble listeners run (which previously caused forward/new-key misclassification).
    window.addEventListener('popstate', onPopState, { passive: true, capture: true });
    window.addEventListener('pageshow', onPageShow, { passive: true });
    window.addEventListener('pagehide', onPageHide, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange, { passive: true });

    return () => {
      cancelActiveRestore();
      clearScrollRaf();
      clearSaveTimer();
      clearNavigatingGuard();
      window.removeEventListener('keydown', onKeyDownModality, { capture: true });
      window.removeEventListener('pointerdown', onPointerDownModality, { capture: true });
      document.removeEventListener('click', onClickCapture, { capture: true });
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('popstate', onPopState, { capture: true });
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
    const departingKey = currentKeyRef.current;
    const wasNavigatingAway = navigatingAwayRef.current;
    prevPathnameRef.current = pathname;
    prevRouteKeyRef.current = routeKey;
    currentRouteKeyRef.current = routeKey;
    navigatingAwayRef.current = false;
    if (navigatingGuardTimerRef.current !== null) {
      window.clearTimeout(navigatingGuardTimerRef.current);
      navigatingGuardTimerRef.current = null;
    }

    if (bfcacheRestoredRef.current) {
      bfcacheRestoredRef.current = false;
      pendingPopStateRef.current = { active: false, stateKey: null };
      return;
    }

    const pop = pendingPopStateRef.current;
    pendingPopStateRef.current = { active: false, stateKey: null };

    // Defense-in-depth for Next.js 16 App Router: fresh forward pushState navigations
    // clear custom history state (`preserveCustomHistoryState: false`), while history
    // traversals restore the saved `__maevelleNavKey`. If a traversal commits before our
    // popstate flag is set, recognize the restored entry key instead of overwriting it.
    const stateNavKey = readHistoryNavKey(window.history.state);
    const matchedTraverseEntry =
      !isInitialLoad &&
      !pop.active &&
      stateNavKey !== null &&
      stateNavKey !== departingKey &&
      prevRouteKey !== routeKey
        ? (() => {
            const candidate = scrollMemoryStore.get(stateNavKey);
            return candidate && candidate.url === routeKey ? candidate : undefined;
          })()
        : undefined;

    const intent = resolveNavigationIntent({
      isPopState: pop.active || matchedTraverseEntry !== undefined,
      isInitialLoad,
      initialNavType: isInitialLoad ? getInitialNavigationType() : 'navigate',
      prevPathname,
      nextPathname: pathname,
      hash: window.location.hash,
    });

    restoreControllerRef.current?.cancel();
    restoreControllerRef.current = null;
    activeRestoreKeyRef.current = null;

    if (intent === 'traverse') {
      const targetKey = pop.stateKey ?? stateNavKey ?? ensureHistoryNavKey();
      currentKeyRef.current = targetKey;
      setActiveHistoryKey(targetKey);
      const saved = matchedTraverseEntry ?? scrollMemoryStore.get(targetKey);
      if (saved && saved.url === routeKey) {
        activeRestoreKeyRef.current = targetKey;
        restoreControllerRef.current = startScrollRestoration(saved, {
          onSettled: () => {
            restoreControllerRef.current = null;
            activeRestoreKeyRef.current = null;
          },
        });
      }
      return;
    }

    // In-place shallow replaces (e.g. PDP variant toggles, invalid query normalization)
    // deliberately keep the same history entry key and scroll position.
    const isInPlaceReplace =
      !isInitialLoad &&
      prevPathname === pathname &&
      consumeInPlaceReplaceRouteKey(routeKey);

    if (isInPlaceReplace) {
      const keptKey = readHistoryNavKey(window.history.state) ?? departingKey ?? ensureHistoryNavKey();
      if (keptKey) {
        currentKeyRef.current = keptKey;
        setActiveHistoryKey(keptKey);
        const existingEntry = scrollMemoryStore.get(keptKey);
        if (existingEntry && existingEntry.url !== routeKey) {
          scrollMemoryStore.set(
            keptKey,
            {
              url: routeKey,
              scrollY: existingEntry.scrollY,
              scrollX: existingEntry.scrollX,
            },
            { persist: false },
          );
        }
      }
      return;
    }

    // Flush the departing entry if a programmatic router.push() bypassed onClickCapture
    // (e.g. search form submit button, checkout CTA, or header shortcut).
    if (!isInitialLoad && !wasNavigatingAway && departingKey && prevRouteKey !== routeKey) {
      const lastKnown = scrollMemoryStore.get(departingKey);
      if (lastKnown && lastKnown.url === prevRouteKey) {
        scrollMemoryStore.flush();
      }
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
