import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SCROLL_MEMORY_HISTORY_KEY,
  SCROLL_MEMORY_STORAGE_KEY,
  SCROLL_RESTORED_EVENT,
  computeAnchorTargetY,
  createScrollMemoryStore,
  ensureHistoryNavKey,
  isDocumentTallEnough,
  isUserScrollKey,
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

  it('persists and rehydrates viewState and horizontal rail offsets safely', () => {
    const storage = createMemoryStorage();
    const writer = createScrollMemoryStore({ storage: () => storage });

    writer.set('k1', {
      url: '/wishlist',
      scrollY: 640,
      rails: { 'category-rail:Explore categories': 240 },
    });
    writer.patchViewState('k1', '/wishlist', {
      wishlistSort: 'price-asc',
      wishlistCategory: 'Rings',
    });

    const reader = createScrollMemoryStore({ storage: () => storage });
    expect(reader.get('k1')?.rails).toEqual({ 'category-rail:Explore categories': 240 });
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
});
