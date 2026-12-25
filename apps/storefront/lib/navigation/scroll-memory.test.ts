import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SCROLL_MEMORY_HISTORY_KEY,
  SCROLL_MEMORY_MAX_ENTRIES,
  SCROLL_MEMORY_STORAGE_KEY,
  SCROLL_RESTORED_EVENT,
  computeAnchorTargetY,
  consumeInPlaceReplaceRouteKey,
  createScrollMemoryStore,
  ensureHistoryNavKey,
  isDocumentTallEnough,
  isExactGeometryMatch,
  isUserScrollKey,
  replaceHistoryUrlPreservingNavKey,
  resolveNavigationIntent,
  startScrollRestoration,
  type ScrollMemoryStorageLike,
} from './scroll-memory';

function createMemoryStorage(): ScrollMemoryStorageLike & { dump(): string | null } {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
    dump: () => data.get(SCROLL_MEMORY_STORAGE_KEY) ?? null,
  };
}

describe('createScrollMemoryStore', () => {
  it('enforces LRU eviction at the configured maxEntries cap', () => {
    const storage = createMemoryStorage();
    const store = createScrollMemoryStore({ maxEntries: 3, storage: () => storage });

    store.set('k1', { url: '/shop', scrollY: 100 });
    store.set('k2', { url: '/products/a', scrollY: 200 });
    store.set('k3', { url: '/products/b', scrollY: 300 });
    // Touch k1 so k2 becomes the least recently used entry.
    expect(store.get('k1')?.scrollY).toBe(100);

    store.set('k4', { url: '/products/c', scrollY: 400 });

    expect(store.size()).toBe(3);
    expect(store.get('k2')).toBeUndefined();
    expect(store.get('k1')?.scrollY).toBe(100);
    expect(store.get('k3')?.scrollY).toBe(300);
    expect(store.get('k4')?.scrollY).toBe(400);
  });

  it('isolates multi-hop visits to the same URL via unique history entry keys', () => {
    const storage = createMemoryStorage();
    const store = createScrollMemoryStore({ storage: () => storage });

    store.set('hop-1', {
      url: '/shop',
      scrollY: 1840,
      anchor: { id: 'product:p42', offsetTop: 190 },
    });
    store.set('hop-2', {
      url: '/products/a',
      scrollY: 960,
      anchor: { id: 'product:p99', offsetTop: 140 },
    });
    store.set('hop-3', {
      url: '/shop',
      scrollY: 320,
      anchor: { id: 'product:p4', offsetTop: 220 },
    });

    expect(store.get('hop-1')).toMatchObject({
      url: '/shop',
      scrollY: 1840,
      anchor: { id: 'product:p42', offsetTop: 190 },
    });
    expect(store.get('hop-2')).toMatchObject({
      url: '/products/a',
      scrollY: 960,
      anchor: { id: 'product:p99', offsetTop: 140 },
    });
    expect(store.get('hop-3')).toMatchObject({
      url: '/shop',
      scrollY: 320,
      anchor: { id: 'product:p4', offsetTop: 220 },
    });
  });

  it('caps storage strictly at SCROLL_MEMORY_MAX_ENTRIES across 65+ rapid navigations', () => {
    const storage = createMemoryStorage();
    const store = createScrollMemoryStore({ storage: () => storage });

    for (let i = 1; i <= 65; i += 1) {
      store.set(`k${i}`, {
        url: `/collections/hop-${i}`,
        scrollY: i * 100,
        scrollX: 0,
        viewportWidth: 390,
        docHeight: 4000,
      });
    }

    expect(store.size()).toBe(SCROLL_MEMORY_MAX_ENTRIES);
    expect(store.get('k1')).toBeUndefined();
    expect(store.get('k25')).toBeUndefined();
    expect(store.get('k26')?.scrollY).toBe(2600);
    expect(store.get('k65')?.scrollY).toBe(6500);
  });

  it('persists and rehydrates scrollX, viewportWidth, docHeight, keyboardTriggered, viewState, and horizontal rail offsets safely', () => {
    const storage = createMemoryStorage();
    const writer = createScrollMemoryStore({ storage: () => storage });

    writer.set('k1', {
      url: '/wishlist',
      scrollY: 640,
      scrollX: 12,
      viewportWidth: 390,
      docHeight: 3200,
      keyboardTriggered: true,
      rails: { 'category-rail:Explore categories': 240 },
    });
    writer.patchViewState('k1', '/wishlist', {
      wishlistSort: 'price-asc',
      wishlistCategory: 'Rings',
    });

    const reader = createScrollMemoryStore({ storage: () => storage });
    expect(reader.get('k1')).toMatchObject({
      url: '/wishlist',
      scrollY: 640,
      scrollX: 12,
      viewportWidth: 390,
      docHeight: 3200,
      keyboardTriggered: true,
      rails: { 'category-rail:Explore categories': 240 },
    });
    expect(
      reader.readViewState<{ wishlistSort: string; wishlistCategory: string }>('k1', '/wishlist'),
    ).toEqual({
      wishlistSort: 'price-asc',
      wishlistCategory: 'Rings',
    });
    // Reject viewState if the URL no longer matches.
    expect(reader.readViewState('k1', '/shop')).toBeUndefined();
  });

  it('falls back to in-memory storage when sessionStorage throws quota or security errors', () => {
    const brokenStorage: ScrollMemoryStorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    const store = createScrollMemoryStore({ storage: () => brokenStorage });

    expect(() => store.set('k1', { url: '/shop', scrollY: 500 })).not.toThrow();
    expect(store.get('k1')?.scrollY).toBe(500);
    expect(() => store.flush()).not.toThrow();
    expect(() => store.clear()).not.toThrow();
    expect(store.size()).toBe(0);
  });

  it('ignores corrupt storage payloads gracefully', () => {
    const storage = createMemoryStorage();
    storage.setItem(SCROLL_MEMORY_STORAGE_KEY, '{not-valid-json');
    const store = createScrollMemoryStore({ storage: () => storage });

    expect(store.size()).toBe(0);
    expect(() => store.set('k1', { url: '/shop', scrollY: 120 })).not.toThrow();
    expect(store.get('k1')?.scrollY).toBe(120);
  });
});

describe('ensureHistoryNavKey', () => {
  it('preserves Next.js internal state and omits url argument on replaceState', () => {
    const replaceState = vi.fn();
    const fakeHistory = {
      state: { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: ['root'] } },
      replaceState,
    };

    const key = ensureHistoryNavKey(fakeHistory);
    expect(key).toBeTruthy();
    expect(replaceState).toHaveBeenCalledTimes(1);
    const [nextState, title, url] = replaceState.mock.calls[0]!;
    expect(nextState).toMatchObject({
      __NA: true,
      __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: ['root'] },
      [SCROLL_MEMORY_HISTORY_KEY]: key,
    });
    expect(title).toBe('');
    expect(url).toBeUndefined();
  });

  it('reuses existing key unless forceNew is true (preventing pushState inheritance collisions)', () => {
    let state: Record<string, unknown> = { __NA: true, [SCROLL_MEMORY_HISTORY_KEY]: 'existing-k' };
    const fakeHistory = {
      get state() {
        return state;
      },
      replaceState: (next: unknown) => {
        state = next as Record<string, unknown>;
      },
    };

    expect(ensureHistoryNavKey(fakeHistory)).toBe('existing-k');
    const fresh = ensureHistoryNavKey(fakeHistory, { forceNew: true });
    expect(fresh).not.toBe('existing-k');
    expect(state[SCROLL_MEMORY_HISTORY_KEY]).toBe(fresh);
    expect(state.__NA).toBe(true);
  });
});

describe('resolveNavigationIntent', () => {
  it('prioritizes traverse on popstate even when URL has a hash like #catalog-results', () => {
    expect(
      resolveNavigationIntent({
        isPopState: true,
        isInitialLoad: false,
        initialNavType: 'navigate',
        prevPathname: '/products/ring',
        nextPathname: '/shop',
        hash: '#catalog-results',
      }),
    ).toBe('traverse');
  });

  it('distinguishes initial back_forward, reload, hash, same-document, and forward navigations', () => {
    expect(
      resolveNavigationIntent({
        isPopState: false,
        isInitialLoad: true,
        initialNavType: 'back_forward',
        prevPathname: null,
        nextPathname: '/shop',
        hash: '',
      }),
    ).toBe('traverse');

    expect(
      resolveNavigationIntent({
        isPopState: false,
        isInitialLoad: true,
        initialNavType: 'reload',
        prevPathname: null,
        nextPathname: '/shop',
        hash: '',
      }),
    ).toBe('reload');

    expect(
      resolveNavigationIntent({
        isPopState: false,
        isInitialLoad: true,
        initialNavType: 'navigate',
        prevPathname: null,
        nextPathname: '/shop',
        hash: '#catalog-results',
      }),
    ).toBe('hash');

    expect(
      resolveNavigationIntent({
        isPopState: false,
        isInitialLoad: false,
        initialNavType: 'navigate',
        prevPathname: '/shop',
        nextPathname: '/shop',
        hash: '',
      }),
    ).toBe('same-document');

    expect(
      resolveNavigationIntent({
        isPopState: false,
        isInitialLoad: false,
        initialNavType: 'navigate',
        prevPathname: '/shop',
        nextPathname: '/products/ring',
        hash: '',
      }),
    ).toBe('forward');
  });
});

describe('scroll math and user interruption helpers', () => {
  it('computes anchor-assisted target scrollY clamped to document bounds', () => {
    // Card drifted down 80px due to a taller announcement bar -> scroll down 80px more.
    expect(
      computeAnchorTargetY({
        anchorRectTop: 280,
        savedOffsetTop: 200,
        currentScrollY: 1500,
        maxScroll: 3000,
      }),
    ).toBe(1580);

    // Clamps to 0 when anchor is near the top.
    expect(
      computeAnchorTargetY({
        anchorRectTop: 20,
        savedOffsetTop: 300,
        currentScrollY: 100,
        maxScroll: 3000,
      }),
    ).toBe(0);

    // Clamps to maxScroll when document is slightly shorter.
    expect(
      computeAnchorTargetY({
        anchorRectTop: 1800,
        savedOffsetTop: 200,
        currentScrollY: 1000,
        maxScroll: 2000,
      }),
    ).toBe(2000);
  });

  it('checks document height readiness with tolerance', () => {
    expect(isDocumentTallEnough(2800, 800, 2000)).toBe(true);
    expect(isDocumentTallEnough(2798, 800, 2000)).toBe(true);
    expect(isDocumentTallEnough(1400, 800, 2000)).toBe(false);
  });

  it('detects exact geometry matches for pixel-identical fast path', () => {
    expect(isExactGeometryMatch({ viewportWidth: 390, docHeight: 3600 }, 390, 3600)).toBe(true);
    expect(isExactGeometryMatch({ viewportWidth: 390, docHeight: 3600 }, 392, 3598)).toBe(true);
    expect(isExactGeometryMatch({ viewportWidth: 390, docHeight: 3600 }, 844, 3600)).toBe(false);
    expect(isExactGeometryMatch({ viewportWidth: 390, docHeight: 3600 }, 390, 3400)).toBe(false);
    expect(isExactGeometryMatch({}, 390, 3600)).toBe(false);
  });

  it('treats navigation scroll keys as user interrupts only outside text inputs', () => {
    expect(isUserScrollKey('ArrowDown', null)).toBe(true);
    expect(isUserScrollKey('PageDown', null)).toBe(true);
    expect(isUserScrollKey(' ', null)).toBe(true);
    expect(isUserScrollKey('Escape', null)).toBe(false);
  });
});

describe('startScrollRestoration', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('restores instantly when document is tall enough and dispatches scroll-restored event', () => {
    const windowTarget = new EventTarget() as EventTarget & {
      innerHeight: number;
      scrollY: number;
      scrollTo: ReturnType<typeof vi.fn>;
      requestAnimationFrame: (cb: FrameRequestCallback) => number;
      cancelAnimationFrame: (id: number) => void;
    };
    windowTarget.innerHeight = 800;
    windowTarget.scrollY = 0;
    windowTarget.scrollTo = vi.fn(({ top }: ScrollToOptions) => {
      windowTarget.scrollY = Number(top ?? 0);
    });
    windowTarget.requestAnimationFrame = () => 1;
    windowTarget.cancelAnimationFrame = () => undefined;

    const documentTarget = Object.assign(new EventTarget(), {
      documentElement: { scrollHeight: 4000 },
      body: {},
      querySelector: () => null,
      querySelectorAll: () => [],
    });

    vi.stubGlobal('window', windowTarget);
    vi.stubGlobal('document', documentTarget);

    const restoredSpy = vi.fn();
    const settledSpy = vi.fn();
    windowTarget.addEventListener(SCROLL_RESTORED_EVENT, restoredSpy);

    startScrollRestoration(
      { url: '/shop', scrollY: 1650, updatedAt: Date.now() },
      { onSettled: settledSpy },
    );

    expect(windowTarget.scrollTo).toHaveBeenCalledWith({ top: 1650, behavior: 'instant' });
    expect(windowTarget.scrollY).toBe(1650);
    expect(restoredSpy).toHaveBeenCalledTimes(1);
    expect(settledSpy).toHaveBeenCalledWith(1650);
  });

  it('cancels pending async restoration immediately on user wheel input', () => {
    vi.useFakeTimers();
    const windowTarget = new EventTarget() as EventTarget & {
      innerHeight: number;
      scrollY: number;
      scrollTo: ReturnType<typeof vi.fn>;
      requestAnimationFrame: (cb: FrameRequestCallback) => number;
      cancelAnimationFrame: (id: number) => void;
    };
    windowTarget.innerHeight = 800;
    windowTarget.scrollY = 0;
    windowTarget.scrollTo = vi.fn(({ top }: ScrollToOptions) => {
      windowTarget.scrollY = Number(top ?? 0);
    });
    windowTarget.requestAnimationFrame = () => 1;
    windowTarget.cancelAnimationFrame = () => undefined;

    const documentTarget = Object.assign(new EventTarget(), {
      documentElement: { scrollHeight: 1000 },
      body: {},
      querySelector: () => null,
      querySelectorAll: () => [],
    });

    vi.stubGlobal('window', windowTarget);
    vi.stubGlobal('document', documentTarget);

    const settledSpy = vi.fn();
    startScrollRestoration(
      {
        url: '/shop',
        scrollY: 2200,
        anchor: { id: 'product:p42', offsetTop: 180 },
        updatedAt: Date.now(),
      },
      { timeoutMs: 2500, onSettled: settledSpy },
    );

    // User immediately scrolls — restoration must cancel and never jump on timeout.
    windowTarget.dispatchEvent(new Event('wheel'));
    const callsAfterCancel = windowTarget.scrollTo.mock.calls.length;
    documentTarget.documentElement.scrollHeight = 4000;
    vi.advanceTimersByTime(3000);

    expect(windowTarget.scrollTo.mock.calls.length).toBe(callsAfterCancel);
    expect(settledSpy).not.toHaveBeenCalled();
  });

  it('prefers exact clicked anchor offset when element mounts in the DOM', () => {
    const windowTarget = new EventTarget() as EventTarget & {
      innerHeight: number;
      scrollY: number;
      scrollTo: ReturnType<typeof vi.fn>;
      requestAnimationFrame: (cb: FrameRequestCallback) => number;
      cancelAnimationFrame: (id: number) => void;
    };
    windowTarget.innerHeight = 800;
    windowTarget.scrollY = 1200;
    windowTarget.scrollTo = vi.fn(({ top }: ScrollToOptions) => {
      windowTarget.scrollY = Number(top ?? 0);
    });
    windowTarget.requestAnimationFrame = () => 1;
    windowTarget.cancelAnimationFrame = () => undefined;

    // Anchor shifted down 95px relative to savedOffsetTop=180.
    const fakeAnchor = {
      getBoundingClientRect: () => ({ top: 275 }),
    };

    const documentTarget = Object.assign(new EventTarget(), {
      documentElement: { scrollHeight: 4000 },
      body: {},
      querySelector: (selector: string) =>
        selector.includes('product:p42') ? fakeAnchor : null,
      querySelectorAll: () => [],
    });

    vi.stubGlobal('window', windowTarget);
    vi.stubGlobal('document', documentTarget);

    const settledSpy = vi.fn();
    startScrollRestoration(
      {
        url: '/shop',
        scrollY: 1200,
        anchor: { id: 'product:p42', offsetTop: 180 },
        updatedAt: Date.now(),
      },
      { onSettled: settledSpy },
    );

    expect(windowTarget.scrollTo).toHaveBeenCalledWith({ top: 1295, behavior: 'instant' });
    expect(settledSpy).toHaveBeenCalledWith(1295);
  });

  it('restores exact pixel coordinates when viewportWidth and docHeight match even if anchor shifted', () => {
    const windowTarget = new EventTarget() as EventTarget & {
      innerWidth: number;
      innerHeight: number;
      scrollX: number;
      scrollY: number;
      scrollTo: ReturnType<typeof vi.fn>;
      requestAnimationFrame: (cb: FrameRequestCallback) => number;
      cancelAnimationFrame: (id: number) => void;
    };
    windowTarget.innerWidth = 390;
    windowTarget.innerHeight = 844;
    windowTarget.scrollX = 0;
    windowTarget.scrollY = 0;
    windowTarget.scrollTo = vi.fn(({ top, left }: ScrollToOptions) => {
      windowTarget.scrollY = Number(top ?? windowTarget.scrollY);
      windowTarget.scrollX = Number(left ?? windowTarget.scrollX);
    });
    windowTarget.requestAnimationFrame = () => 1;
    windowTarget.cancelAnimationFrame = () => undefined;

    const fakeAnchor = {
      getBoundingClientRect: () => ({ top: 999 }),
    };

    const documentTarget = Object.assign(new EventTarget(), {
      documentElement: { scrollHeight: 4000, scrollWidth: 420 },
      body: {},
      querySelector: (selector: string) =>
        selector.includes('product:p42') ? fakeAnchor : null,
      querySelectorAll: () => [],
    });

    vi.stubGlobal('window', windowTarget);
    vi.stubGlobal('document', documentTarget);

    const settledSpy = vi.fn();
    startScrollRestoration(
      {
        url: '/shop',
        scrollY: 1840,
        scrollX: 10,
        viewportWidth: 390,
        docHeight: 4000,
        anchor: { id: 'product:p42', offsetTop: 180 },
        updatedAt: Date.now(),
      },
      { onSettled: settledSpy },
    );

    expect(windowTarget.scrollTo).toHaveBeenCalledWith({
      top: 1840,
      left: 10,
      behavior: 'instant',
    });
    expect(settledSpy).toHaveBeenCalledWith(1840);
  });

  it('restores keyboard focus with preventScroll only when keyboardTriggered is true', () => {
    const focusLink = vi.fn();
    const fakeLink = { focus: focusLink };
    const fakeAnchor = {
      getBoundingClientRect: () => ({ top: 180 }),
      querySelector: () => fakeLink,
      matches: () => false,
    };

    const windowTarget = new EventTarget() as EventTarget & {
      innerWidth: number;
      innerHeight: number;
      scrollX: number;
      scrollY: number;
      scrollTo: ReturnType<typeof vi.fn>;
      requestAnimationFrame: (cb: FrameRequestCallback) => number;
      cancelAnimationFrame: (id: number) => void;
    };
    windowTarget.innerWidth = 1280;
    windowTarget.innerHeight = 800;
    windowTarget.scrollX = 0;
    windowTarget.scrollY = 1200;
    windowTarget.scrollTo = vi.fn(({ top }: ScrollToOptions) => {
      windowTarget.scrollY = Number(top ?? 0);
    });
    windowTarget.requestAnimationFrame = () => 1;
    windowTarget.cancelAnimationFrame = () => undefined;

    const fakeBody = {};
    const documentTarget = Object.assign(new EventTarget(), {
      activeElement: fakeBody,
      documentElement: { scrollHeight: 4000, scrollWidth: 1280 },
      body: fakeBody,
      querySelector: (selector: string) =>
        selector.includes('product:p42') ? fakeAnchor : null,
      querySelectorAll: () => [],
    });

    vi.stubGlobal('window', windowTarget);
    vi.stubGlobal('document', documentTarget);

    startScrollRestoration({
      url: '/shop',
      scrollY: 1200,
      viewportWidth: 1280,
      docHeight: 4000,
      anchor: { id: 'product:p42', offsetTop: 180 },
      keyboardTriggered: false,
      updatedAt: Date.now(),
    });
    expect(focusLink).not.toHaveBeenCalled();

    startScrollRestoration({
      url: '/shop',
      scrollY: 1200,
      viewportWidth: 1280,
      docHeight: 4000,
      anchor: { id: 'product:p42', offsetTop: 180 },
      keyboardTriggered: true,
      updatedAt: Date.now(),
    });
    expect(focusLink).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('cancels pending async restoration on touchmove, pointerdown, and scroll keydown', () => {
    for (const event of [
      () => new Event('touchmove'),
      () => new Event('pointerdown'),
      () => Object.assign(new Event('keydown'), { key: 'PageDown' }),
    ]) {
      vi.useFakeTimers();
      const windowTarget = new EventTarget() as EventTarget & {
        innerHeight: number;
        scrollY: number;
        scrollTo: ReturnType<typeof vi.fn>;
        requestAnimationFrame: (cb: FrameRequestCallback) => number;
        cancelAnimationFrame: (id: number) => void;
      };
      windowTarget.innerHeight = 800;
      windowTarget.scrollY = 0;
      windowTarget.scrollTo = vi.fn(({ top }: ScrollToOptions) => {
        windowTarget.scrollY = Number(top ?? 0);
      });
      windowTarget.requestAnimationFrame = () => 1;
      windowTarget.cancelAnimationFrame = () => undefined;

      const documentTarget = Object.assign(new EventTarget(), {
        documentElement: { scrollHeight: 1000 },
        body: {},
        querySelector: () => null,
        querySelectorAll: () => [],
      });

      vi.stubGlobal('window', windowTarget);
      vi.stubGlobal('document', documentTarget);

      const settledSpy = vi.fn();
      startScrollRestoration(
        {
          url: '/shop',
          scrollY: 2200,
          anchor: { id: 'product:p42', offsetTop: 180 },
          updatedAt: Date.now(),
        },
        { timeoutMs: 2000, onSettled: settledSpy },
      );

      windowTarget.dispatchEvent(event());
      const callsAfterCancel = windowTarget.scrollTo.mock.calls.length;
      documentTarget.documentElement.scrollHeight = 4000;
      vi.advanceTimersByTime(2500);

      expect(windowTarget.scrollTo.mock.calls.length).toBe(callsAfterCancel);
      expect(settledSpy).not.toHaveBeenCalled();
      vi.useRealTimers();
    }
  });

  it('keeps watching instead of settling prematurely when anchor target is clamped by a temporarily short document', () => {
    let rafCallback: FrameRequestCallback | undefined;
    let resizeCallback: ResizeObserverCallback | undefined;
    const triggerResize = (entries: ResizeObserverEntry[], observer: ResizeObserver) => {
      resizeCallback?.(entries, observer);
    };
    const triggerRaf = (time: number) => {
      rafCallback?.(time);
    };

    class FakeResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeCallback = cb;
      }
      observe() {}
      disconnect() {}
    }

    const windowTarget = new EventTarget() as EventTarget & {
      innerWidth: number;
      innerHeight: number;
      scrollX: number;
      scrollY: number;
      scrollTo: ReturnType<typeof vi.fn>;
      requestAnimationFrame: (cb: FrameRequestCallback) => number;
      cancelAnimationFrame: (id: number) => void;
    };
    windowTarget.innerWidth = 390;
    windowTarget.innerHeight = 844;
    windowTarget.scrollX = 0;
    windowTarget.scrollY = 0;
    windowTarget.scrollTo = vi.fn(({ top }: ScrollToOptions) => {
      windowTarget.scrollY = Number(top ?? 0);
    });
    windowTarget.requestAnimationFrame = (cb) => {
      rafCallback = cb;
      return 1;
    };
    windowTarget.cancelAnimationFrame = () => {
      rafCallback = undefined;
    };

    const fakeAnchor = {
      getBoundingClientRect: () => ({ top: 240 - windowTarget.scrollY }),
    };

    const documentTarget = Object.assign(new EventTarget(), {
      documentElement: { scrollHeight: 1136, scrollWidth: 390 },
      body: {},
      querySelector: (selector: string) =>
        selector.includes('product:p1') ? fakeAnchor : null,
      querySelectorAll: () => [],
    });

    vi.stubGlobal('window', windowTarget);
    vi.stubGlobal('document', documentTarget);
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);

    const settledSpy = vi.fn();
    startScrollRestoration(
      {
        url: '/shop',
        scrollY: 340,
        scrollX: 0,
        viewportWidth: 390,
        docHeight: 1216,
        anchor: { id: 'product:p1', offsetTop: -100 },
        updatedAt: Date.now(),
      },
      { onSettled: settledSpy },
    );

    // Clamped immediately to 292px (1136 - 844) for zero y=0 flash, NOT settled yet.
    expect(windowTarget.scrollY).toBe(292);
    expect(settledSpy).not.toHaveBeenCalled();

    // Document finishes hydrating to 1216px -> ResizeObserver triggers exact 340px settle!
    documentTarget.documentElement.scrollHeight = 1216;
    triggerResize([], {} as ResizeObserver);
    triggerRaf(16);

    expect(windowTarget.scrollY).toBe(340);
    expect(settledSpy).toHaveBeenCalledWith(340);
  });

  it('preserves __maevelleNavKey and Next.js history state on in-place URL replace', () => {
    const fakeLocation = {
      origin: 'https://maevelle.test',
      href: 'https://maevelle.test/products/silk-scarf',
      pathname: '/products/silk-scarf',
      search: '',
      hash: '',
    };
    const fakeHistory = {
      state: {
        __NA: true,
        [SCROLL_MEMORY_HISTORY_KEY]: 'nav-entry-42',
      } as Record<string, unknown>,
      replaceState: vi.fn((nextState: Record<string, unknown>, _title: string, url?: string) => {
        fakeHistory.state = nextState;
        if (url) {
          const parsed = new URL(url, fakeLocation.href);
          fakeLocation.pathname = parsed.pathname;
          fakeLocation.search = parsed.search;
          fakeLocation.hash = parsed.hash;
          fakeLocation.href = parsed.href;
        }
      }),
    };

    vi.stubGlobal('window', {
      location: fakeLocation,
      history: fakeHistory,
      scrollY: 180,
      scrollX: 0,
    });

    const changed = replaceHistoryUrlPreservingNavKey(
      '/products/silk-scarf?variant=11111111-1111-4111-8111-111111111111',
    );
    expect(changed).toBe(true);
    expect(fakeHistory.replaceState).toHaveBeenCalledTimes(1);
    expect(fakeHistory.state.__NA).toBe(true);
    expect(fakeHistory.state[SCROLL_MEMORY_HISTORY_KEY]).toBe('nav-entry-42');
    expect(fakeLocation.search).toBe('?variant=11111111-1111-4111-8111-111111111111');
    expect(
      consumeInPlaceReplaceRouteKey(
        '/products/silk-scarf?variant=11111111-1111-4111-8111-111111111111',
      ),
    ).toBe(true);
    // Consumed once so subsequent real pushes are never misclassified.
    expect(
      consumeInPlaceReplaceRouteKey(
        '/products/silk-scarf?variant=11111111-1111-4111-8111-111111111111',
      ),
    ).toBe(false);
  });
});
