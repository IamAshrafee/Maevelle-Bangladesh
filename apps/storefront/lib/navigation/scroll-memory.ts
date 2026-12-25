/**
 * Framework-safe scroll memory & browsing continuity engine for the Maevelle Storefront.
 *
 * Key design choices tailored to Next.js 16 App Router:
 * - Next.js 16 `restoreReducer` sets `scrollRef = null` on `popstate` and does not
 *   restore scroll positions for dynamic routes with `loading.tsx` skeletons.
 * - We key entries by a unique per-history-entry ID stamped on `window.history.state`
 *   (`__maevelleNavKey`), preserving Next.js internal keys (`__NA`,
 *   `__PRIVATE_NEXTJS_INTERNALS_TREE`) and omitting the `url` argument so Next.js's
 *   patched `replaceState` never triggers a redundant router restore.
 * - Bounded LRU storage (40 entries) backed by `sessionStorage` with an in-memory
 *   fallback so private browsing or quota errors never throw.
 * - User always wins: any wheel, touch, pointer, or scroll-key gesture immediately
 *   cancels pending async scroll restoration.
 */

export const SCROLL_MEMORY_STORAGE_KEY = 'maevelle_scroll_memory_v1';
export const SCROLL_MEMORY_HISTORY_KEY = '__maevelleNavKey';
export const SCROLL_MEMORY_MAX_ENTRIES = 40;
export const SCROLL_RESTORED_EVENT = 'maevelle:scroll-restored';

/** Maximum time an async layout/anchor restoration may wait after Back/Forward. */
export const SCROLL_RESTORE_TIMEOUT_MS = 2000;

/** Maximum pixel difference treated as already settled. */
export const SCROLL_SETTLE_TOLERANCE_PX = 2;

export type ScrollAnchorSnapshot = {
  /** Value of `data-scroll-anchor` (or fallback `product:${data-product-id}`). */
  readonly id: string;
  /** Element top relative to the viewport at click time. */
  readonly offsetTop: number;
};

export type ScrollMemoryEntry = {
  readonly url: string;
  readonly scrollY: number;
  readonly scrollX?: number | undefined;
  readonly viewportWidth?: number | undefined;
  readonly docHeight?: number | undefined;
  readonly anchor?: ScrollAnchorSnapshot | undefined;
  /** True only when the departing navigation was triggered via keyboard modality. */
  readonly keyboardTriggered?: boolean | undefined;
  readonly rails?: Record<string, number> | undefined;
  readonly viewState?: Record<string, unknown> | undefined;
  readonly updatedAt: number;
};

export type ScrollMemoryStorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type NavigationIntent = 'forward' | 'traverse' | 'reload' | 'hash' | 'same-document';

type StoredEnvelope = {
  version: 1;
  entries: Array<[string, ScrollMemoryEntry]>;
};

const SCROLL_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  ' ',
  'Spacebar',
]);

let keyCounter = 0;

export function generateNavKey(): string {
  keyCounter += 1;
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `m${Date.now().toString(36)}-${keyCounter.toString(36)}-${random}`;
}

export function createScrollMemoryStore(options?: {
  maxEntries?: number;
  storage?: () => ScrollMemoryStorageLike | null;
  now?: () => number;
}) {
  const maxEntries = options?.maxEntries ?? SCROLL_MEMORY_MAX_ENTRIES;
  const now = options?.now ?? Date.now;
  const resolveStorage =
    options?.storage ??
    (() => {
      if (typeof window === 'undefined') return null;
      try {
        return window.sessionStorage;
      } catch {
        return null;
      }
    });

  // Insertion order encodes LRU recency: oldest first, most recent last.
  const cache = new Map<string, ScrollMemoryEntry>();
  let hydrated = false;

  const hydrate = () => {
    if (hydrated) return;
    hydrated = true;
    const storage = resolveStorage();
    if (!storage) return;
    try {
      const raw = storage.getItem(SCROLL_MEMORY_STORAGE_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      const envelope = parsed as Partial<StoredEnvelope>;
      if (envelope.version !== 1 || !Array.isArray(envelope.entries)) return;
      for (const pair of envelope.entries) {
        if (!Array.isArray(pair) || pair.length !== 2) continue;
        const [key, entry] = pair;
        if (typeof key !== 'string' || !key) continue;
        if (!entry || typeof entry !== 'object') continue;
        const candidate = entry as Partial<ScrollMemoryEntry>;
        if (typeof candidate.url !== 'string' || typeof candidate.scrollY !== 'number') continue;
        if (!Number.isFinite(candidate.scrollY) || candidate.scrollY < 0) continue;
        cache.set(key, {
          url: candidate.url,
          scrollY: Math.round(candidate.scrollY),
          ...(typeof candidate.scrollX === 'number' &&
          Number.isFinite(candidate.scrollX) &&
          candidate.scrollX >= 0
            ? { scrollX: Math.round(candidate.scrollX) }
            : {}),
          ...(typeof candidate.viewportWidth === 'number' &&
          Number.isFinite(candidate.viewportWidth) &&
          candidate.viewportWidth > 0
            ? { viewportWidth: Math.round(candidate.viewportWidth) }
            : {}),
          ...(typeof candidate.docHeight === 'number' &&
          Number.isFinite(candidate.docHeight) &&
          candidate.docHeight >= 0
            ? { docHeight: Math.round(candidate.docHeight) }
            : {}),
          ...(isValidAnchor(candidate.anchor) ? { anchor: candidate.anchor } : {}),
          ...(candidate.keyboardTriggered === true ? { keyboardTriggered: true } : {}),
          ...(isValidRails(candidate.rails) ? { rails: candidate.rails } : {}),
          ...(candidate.viewState && typeof candidate.viewState === 'object'
            ? { viewState: candidate.viewState }
            : {}),
          updatedAt: typeof candidate.updatedAt === 'number' ? candidate.updatedAt : now(),
        });
      }
      trim();
    } catch {
      // Ignore corrupt or blocked storage; keep in-memory cache working.
    }
  };

  const trim = () => {
    while (cache.size > maxEntries) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey === undefined) break;
      cache.delete(oldestKey);
    }
  };

  const persist = () => {
    const storage = resolveStorage();
    if (!storage) return;
    try {
      const envelope: StoredEnvelope = {
        version: 1,
        entries: Array.from(cache.entries()),
      };
      storage.setItem(SCROLL_MEMORY_STORAGE_KEY, JSON.stringify(envelope));
    } catch {
      // Quota exceeded or private browsing — fall back to in-memory map silently.
    }
  };

  const touch = (key: string, entry: ScrollMemoryEntry) => {
    cache.delete(key);
    cache.set(key, entry);
  };

  return {
    get(key: string | null | undefined): ScrollMemoryEntry | undefined {
      if (!key) return undefined;
      hydrate();
      const entry = cache.get(key);
      if (!entry) return undefined;
      touch(key, entry);
      return entry;
    },

    /** Merge scroll/anchor/rails/viewState updates into a history entry with LRU eviction. */
    set(
      key: string,
      patch: Omit<Partial<ScrollMemoryEntry>, 'updatedAt'> & { url: string },
      options?: { persist?: boolean },
    ): ScrollMemoryEntry {
      hydrate();
      const existing = cache.get(key);
      const mergedRails =
        patch.rails !== undefined
          ? { ...(existing?.rails ?? {}), ...patch.rails }
          : existing?.rails;
      const mergedViewState =
        patch.viewState !== undefined
          ? { ...(existing?.viewState ?? {}), ...patch.viewState }
          : existing?.viewState;
      const next: ScrollMemoryEntry = {
        url: patch.url,
        scrollY:
          patch.scrollY !== undefined && Number.isFinite(patch.scrollY)
            ? Math.max(0, Math.round(patch.scrollY))
            : (existing?.scrollY ?? 0),
        scrollX:
          patch.scrollX !== undefined && Number.isFinite(patch.scrollX)
            ? Math.max(0, Math.round(patch.scrollX))
            : existing?.scrollX,
        viewportWidth:
          patch.viewportWidth !== undefined &&
          Number.isFinite(patch.viewportWidth) &&
          patch.viewportWidth > 0
            ? Math.round(patch.viewportWidth)
            : existing?.viewportWidth,
        docHeight:
          patch.docHeight !== undefined &&
          Number.isFinite(patch.docHeight) &&
          patch.docHeight >= 0
            ? Math.round(patch.docHeight)
            : existing?.docHeight,
        anchor: patch.anchor !== undefined ? patch.anchor : existing?.anchor,
        keyboardTriggered:
          patch.keyboardTriggered !== undefined
            ? patch.keyboardTriggered || undefined
            : existing?.keyboardTriggered,
        rails: mergedRails && Object.keys(mergedRails).length > 0 ? mergedRails : undefined,
        viewState:
          mergedViewState && Object.keys(mergedViewState).length > 0
            ? mergedViewState
            : undefined,
        updatedAt: now(),
      };
      touch(key, next);
      trim();
      if (options?.persist !== false) {
        persist();
      }
      return next;
    },

    /** Update only the custom view state for a history entry (filters, tabs, pagination depth). */
    patchViewState(key: string, url: string, state: Record<string, unknown>): void {
      hydrate();
      const existing = cache.get(key);
      this.set(key, {
        url: existing?.url ?? url,
        ...(existing ? { scrollY: existing.scrollY } : {}),
        viewState: state,
      });
    },

    readViewState<T extends Record<string, unknown>>(
      key: string | null | undefined,
      expectedUrl?: string,
    ): Partial<T> | undefined {
      const entry = this.get(key);
      if (!entry?.viewState) return undefined;
      if (expectedUrl && entry.url !== expectedUrl) return undefined;
      return entry.viewState as Partial<T>;
    },

    /** Persist current in-memory cache immediately (called on lifecycle boundaries). */
    flush(): void {
      hydrate();
      persist();
    },

    size(): number {
      hydrate();
      return cache.size;
    },

    keys(): string[] {
      hydrate();
      return Array.from(cache.keys());
    },

    clear(): void {
      cache.clear();
      hydrated = true;
      const storage = resolveStorage();
      if (!storage) return;
      try {
        storage.removeItem(SCROLL_MEMORY_STORAGE_KEY);
      } catch {
        // Ignore storage errors.
      }
    },
  };
}

function isValidAnchor(value: unknown): value is ScrollAnchorSnapshot {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<ScrollAnchorSnapshot>;
  return (
    typeof candidate.id === 'string' &&
    candidate.id.length > 0 &&
    typeof candidate.offsetTop === 'number' &&
    Number.isFinite(candidate.offsetTop)
  );
}

function isValidRails(value: unknown): value is Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  for (const [, offset] of Object.entries(value)) {
    if (typeof offset !== 'number' || !Number.isFinite(offset) || offset < 0) return false;
  }
  return true;
}

/** Shared browser singleton used by `<ScrollMemoryObserver />` and storefront views. */
export const scrollMemoryStore = createScrollMemoryStore();

/** Active history entry key tracked by `<ScrollMemoryObserver />` for imperative view-state reads. */
let activeHistoryKey: string | null = null;
let lastRestoredRails: ReadonlyMap<string, number> = new Map();
let lastRestoreTimestamp = 0;
let lastInPlaceReplaceRouteKey: string | null = null;

/**
 * Returns true once when a same-entry `replaceHistoryUrlPreservingNavKey` update
 * matches the committed `routeKey`, letting `<ScrollMemoryObserver />` preserve
 * the active `__maevelleNavKey` without treating the query update as a new push.
 */
export function consumeInPlaceReplaceRouteKey(routeKey: string): boolean {
  if (lastInPlaceReplaceRouteKey !== routeKey) return false;
  lastInPlaceReplaceRouteKey = null;
  return true;
}

export function getActiveHistoryKey(): string | null {
  if (activeHistoryKey) return activeHistoryKey;
  if (typeof window === 'undefined') return null;
  const existing = readHistoryNavKey(window.history.state);
  if (existing) activeHistoryKey = existing;
  return activeHistoryKey;
}

export function setActiveHistoryKey(key: string | null): void {
  activeHistoryKey = key;
}

export function markRailsRestored(rails: ReadonlyMap<string, number>, now = Date.now()): void {
  lastRestoredRails = new Map(rails);
  lastRestoreTimestamp = now;
}

/**
 * Returns true if the given horizontal rail just had its scrollLeft restored
 * by back-navigation, so rail components skip competing auto-centering animations.
 */
export function wasRailRecentlyRestored(railId: string, now = Date.now()): boolean {
  if (!lastRestoredRails.has(railId)) return false;
  return now - lastRestoreTimestamp < 1500;
}

export function readRestoredRailOffset(railId: string, now = Date.now()): number | undefined {
  if (now - lastRestoreTimestamp >= 1500) return undefined;
  return lastRestoredRails.get(railId);
}

export function readHistoryNavKey(state: unknown): string | null {
  if (!state || typeof state !== 'object') return null;
  const value = (state as Record<string, unknown>)[SCROLL_MEMORY_HISTORY_KEY];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/**
 * Ensures the current history entry carries a unique `__maevelleNavKey`.
 * Preserves all existing Next.js internal state (`__NA`,
 * `__PRIVATE_NEXTJS_INTERNALS_TREE`) and omits the `url` argument so Next.js's
 * patched `history.replaceState` does not trigger a router restore.
 */
export function ensureHistoryNavKey(
  historyObj: Pick<History, 'state' | 'replaceState'> | undefined = typeof window !== 'undefined'
    ? window.history
    : undefined,
  options?: { forceNew?: boolean },
): string | null {
  if (!historyObj) return null;
  if (!options?.forceNew) {
    const existing = readHistoryNavKey(historyObj.state);
    if (existing) return existing;
  }
  const nextKey = generateNavKey();
  try {
    const baseState =
      historyObj.state && typeof historyObj.state === 'object'
        ? (historyObj.state as Record<string, unknown>)
        : {};
    historyObj.replaceState(
      {
        ...baseState,
        [SCROLL_MEMORY_HISTORY_KEY]: nextKey,
      },
      '',
    );
    return nextKey;
  } catch {
    return nextKey;
  }
}

/**
 * Replaces the current browser URL in place (shallowly, without pushing a history
 * entry or scrolling) while preserving Next.js internal `history.state` and the
 * active ScrollMemory `__maevelleNavKey`. Also updates the stored snapshot `url`
 * so Back-navigation restoration still matches after variant or param normalization.
 */
export function replaceHistoryUrlPreservingNavKey(nextUrl: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const resolved = new URL(nextUrl, window.location.href);
    if (resolved.origin !== window.location.origin) return false;
    const relative = `${resolved.pathname}${resolved.search}${resolved.hash}`;
    const currentRelative = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (relative === currentRelative) return false;

    const existingKey = readHistoryNavKey(window.history.state) ?? ensureHistoryNavKey();
    const baseState =
      window.history.state && typeof window.history.state === 'object'
        ? (window.history.state as Record<string, unknown>)
        : {};
    const nextState = existingKey
      ? { ...baseState, [SCROLL_MEMORY_HISTORY_KEY]: existingKey }
      : baseState;

    const nextRouteKey = buildRouteKey(resolved.pathname, resolved.search);
    lastInPlaceReplaceRouteKey = nextRouteKey;
    window.history.replaceState(nextState, '', relative);

    if (existingKey) {
      activeHistoryKey = existingKey;
      const existingEntry = scrollMemoryStore.get(existingKey);
      scrollMemoryStore.set(
        existingKey,
        {
          url: nextRouteKey,
          scrollY: existingEntry?.scrollY ?? window.scrollY,
          scrollX: existingEntry?.scrollX ?? window.scrollX,
          ...(existingEntry?.viewportWidth !== undefined
            ? { viewportWidth: existingEntry.viewportWidth }
            : {}),
          ...(existingEntry?.docHeight !== undefined
            ? { docHeight: existingEntry.docHeight }
            : {}),
        },
        { persist: false },
      );
    }
    return true;
  } catch {
    return false;
  }
}

export function buildRouteKey(pathname: string, search: string): string {
  const normalizedSearch = search ? (search.startsWith('?') ? search : `?${search}`) : '';
  return `${pathname}${normalizedSearch}`;
}

export function saveCurrentViewState(state: Record<string, unknown>): void {
  if (typeof window === 'undefined') return;
  const key = ensureHistoryNavKey();
  if (!key) return;
  setActiveHistoryKey(key);
  scrollMemoryStore.patchViewState(key, buildRouteKey(window.location.pathname, window.location.search), state);
}

export function readCurrentViewState<T extends Record<string, unknown>>(): Partial<T> | undefined {
  if (typeof window === 'undefined') return undefined;
  const key = getActiveHistoryKey();
  if (!key) return undefined;
  return scrollMemoryStore.readViewState<T>(
    key,
    buildRouteKey(window.location.pathname, window.location.search),
  );
}

export function getInitialNavigationType(): NavigationTimingType | 'navigate' {
  if (typeof performance === 'undefined' || typeof performance.getEntriesByType !== 'function') {
    return 'navigate';
  }
  const entry = performance.getEntriesByType('navigation')[0] as
    | PerformanceNavigationTiming
    | undefined;
  return entry?.type ?? 'navigate';
}

export function resolveNavigationIntent(input: {
  isPopState: boolean;
  isInitialLoad: boolean;
  initialNavType: NavigationTimingType | 'navigate';
  prevPathname: string | null;
  nextPathname: string;
  hash: string;
}): NavigationIntent {
  if (input.isPopState) return 'traverse';
  if (input.isInitialLoad) {
    if (input.initialNavType === 'back_forward') return 'traverse';
    if (input.initialNavType === 'reload') return 'reload';
    if (input.hash) return 'hash';
    return 'forward';
  }
  if (input.prevPathname !== null && input.prevPathname === input.nextPathname) {
    return input.hash ? 'hash' : 'same-document';
  }
  if (input.hash) return 'hash';
  return 'forward';
}

/** Find the closest anchorable item for a click/tap target. */
export function captureScrollAnchor(target: EventTarget | null): ScrollAnchorSnapshot | undefined {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return undefined;
  const anchorEl = target.closest<HTMLElement>('[data-scroll-anchor]');
  if (anchorEl) {
    const id = anchorEl.dataset.scrollAnchor;
    if (id) {
      return {
        id,
        offsetTop: Math.round(anchorEl.getBoundingClientRect().top),
      };
    }
  }
  const productEl = target.closest<HTMLElement>('[data-product-id]');
  if (productEl) {
    const id = productEl.dataset.productId;
    if (id) {
      return {
        id: `product:${id}`,
        offsetTop: Math.round(productEl.getBoundingClientRect().top),
      };
    }
  }
  return undefined;
}

export function findScrollAnchorElement(anchorId: string, root: ParentNode = document): HTMLElement | null {
  const escaped =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(anchorId)
      : anchorId.replace(/["\\]/g, '\\$&');
  const direct = root.querySelector<HTMLElement>(`[data-scroll-anchor="${escaped}"]`);
  if (direct) return direct;
  if (anchorId.startsWith('product:')) {
    const productId = anchorId.slice('product:'.length);
    const escapedProduct =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(productId)
        : productId.replace(/["\\]/g, '\\$&');
    return root.querySelector<HTMLElement>(`[data-product-id="${escapedProduct}"]`);
  }
  return null;
}

/** Capture horizontal scrollLeft of all registered `[data-scroll-rail]` containers. */
export function captureScrollRails(root: ParentNode = document): Record<string, number> | undefined {
  const rails = root.querySelectorAll<HTMLElement>('[data-scroll-rail]');
  if (!rails.length) return undefined;
  const snapshot: Record<string, number> = {};
  for (const rail of rails) {
    const id = rail.dataset.scrollRail;
    if (!id) continue;
    snapshot[id] = Math.max(0, Math.round(rail.scrollLeft));
  }
  return Object.keys(snapshot).length > 0 ? snapshot : undefined;
}

export function restoreScrollRails(
  rails: Record<string, number> | undefined,
  root: ParentNode = document,
): ReadonlyMap<string, number> {
  const applied = new Map<string, number>();
  if (!rails) return applied;
  for (const [id, offset] of Object.entries(rails)) {
    const escaped =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(id)
        : id.replace(/["\\]/g, '\\$&');
    const el = root.querySelector<HTMLElement>(`[data-scroll-rail="${escaped}"]`);
    if (!el) continue;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const clamped = Math.max(0, Math.min(offset, maxScroll));
    el.scrollLeft = clamped;
    applied.set(id, clamped);
  }
  return applied;
}

/**
 * Computes the absolute document Y coordinate that places `anchor` back at its
 * remembered viewport `offsetTop`, clamped safely within `[0, maxScroll]`.
 */
export function computeAnchorTargetY(input: {
  anchorRectTop: number;
  savedOffsetTop: number;
  currentScrollY: number;
  maxScroll: number;
}): number {
  const rawTarget = input.currentScrollY + (input.anchorRectTop - input.savedOffsetTop);
  return Math.max(0, Math.min(Math.round(rawTarget), Math.max(0, Math.round(input.maxScroll))));
}

export function isUserScrollKey(key: string, target: EventTarget | null): boolean {
  if (!SCROLL_KEYS.has(key)) return false;
  if (typeof Element !== 'undefined' && target instanceof Element) {
    const tag = target.tagName.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return false;
    if ((target as HTMLElement).isContentEditable) return false;
  }
  return true;
}

export function isDocumentTallEnough(scrollHeight: number, viewportHeight: number, targetY: number): boolean {
  return Math.max(0, scrollHeight - viewportHeight) >= Math.max(0, targetY - SCROLL_SETTLE_TOLERANCE_PX);
}

/**
 * Determines whether the layout geometry matches closely enough to restore the exact
 * recorded pixel coordinates directly instead of reconciling via the clicked anchor.
 */
export function isExactGeometryMatch(
  entry: Pick<ScrollMemoryEntry, 'viewportWidth' | 'docHeight'>,
  currentViewportWidth: number,
  currentDocHeight: number,
): boolean {
  if (entry.viewportWidth === undefined || entry.docHeight === undefined) return false;
  return (
    Math.abs(currentViewportWidth - entry.viewportWidth) <= SCROLL_SETTLE_TOLERANCE_PX &&
    Math.abs(currentDocHeight - entry.docHeight) <= SCROLL_SETTLE_TOLERANCE_PX
  );
}

/**
 * Restores keyboard focus cleanly inside a previously activated card anchor without
 * shifting scroll position or flashing focus rings during mouse/touch navigation.
 */
function restoreAnchorFocus(anchorId: string): void {
  if (typeof document === 'undefined') return;
  const active = document.activeElement;
  if (active && active !== document.body && active !== document.documentElement) return;
  const anchorEl = findScrollAnchorElement(anchorId);
  if (!anchorEl) return;
  const focusTarget =
    anchorEl.querySelector<HTMLElement>(
      'a[href]:not([tabindex="-1"]), button:not([disabled]):not([tabindex="-1"])',
    ) ??
    anchorEl.querySelector<HTMLElement>('a[href]') ??
    (anchorEl.matches('a[href], button:not([disabled])') ? anchorEl : null);
  focusTarget?.focus({ preventScroll: true });
}

export type RestoreController = {
  readonly cancel: () => void;
};

/**
 * Coordinates instant scroll + dual-anchor + rail + keyboard-focus restoration across
 * async streaming, client hydration, and lazy layout growth. Cancels immediately on
 * any user input or once settled / timed out.
 */
export function startScrollRestoration(
  entry: ScrollMemoryEntry,
  deps?: {
    timeoutMs?: number;
    onSettled?: (finalY: number) => void;
  },
): RestoreController {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { cancel: () => undefined };
  }

  const timeoutMs = deps?.timeoutMs ?? SCROLL_RESTORE_TIMEOUT_MS;
  const startedAt = Date.now();
  let cancelled = false;
  let rafId = 0;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let mutationObserver: MutationObserver | null = null;
  let resizeObserver: ResizeObserver | null = null;
  const restoredRails = new Map<string, number>();

  const applyInstantScroll = (targetY: number, targetX?: number) => {
    const doc = document.documentElement;
    const maxScrollY = Math.max(0, doc.scrollHeight - window.innerHeight);
    const clampedY = Math.max(0, Math.min(Math.round(targetY), maxScrollY));
    const desiredX = targetX !== undefined && Number.isFinite(targetX) ? Math.max(0, Math.round(targetX)) : undefined;
    const maxScrollX =
      desiredX !== undefined ? Math.max(0, doc.scrollWidth - window.innerWidth) : 0;
    const clampedX = desiredX !== undefined ? Math.min(desiredX, maxScrollX) : undefined;
    const currentX = typeof window.scrollX === 'number' ? window.scrollX : 0;
    const needsY = Math.abs(window.scrollY - clampedY) > SCROLL_SETTLE_TOLERANCE_PX;
    const needsX = clampedX !== undefined && Math.abs(currentX - clampedX) > SCROLL_SETTLE_TOLERANCE_PX;
    if (needsY || needsX) {
      window.scrollTo({
        top: clampedY,
        ...(clampedX !== undefined ? { left: clampedX } : {}),
        behavior: 'instant',
      });
    }
    return clampedY;
  };

  const cleanup = () => {
    if (cancelled) return;
    cancelled = true;
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
    mutationObserver?.disconnect();
    mutationObserver = null;
    resizeObserver?.disconnect();
    resizeObserver = null;
    window.removeEventListener('wheel', onUserInterrupt);
    window.removeEventListener('touchstart', onUserInterrupt);
    window.removeEventListener('touchmove', onUserInterrupt);
    window.removeEventListener('pointerdown', onUserInterrupt);
    window.removeEventListener('keydown', onKeyInterrupt);
  };

  const notifyRestored = (finalY: number) => {
    if (restoredRails.size > 0) {
      markRailsRestored(restoredRails);
    }
    if (entry.keyboardTriggered && entry.anchor) {
      restoreAnchorFocus(entry.anchor.id);
    }
    window.dispatchEvent(new CustomEvent(SCROLL_RESTORED_EVENT, { detail: { scrollY: finalY } }));
    deps?.onSettled?.(finalY);
  };

  const attempt = (): boolean => {
    if (cancelled) return true;

    // Restore any horizontal rails that have mounted.
    if (entry.rails) {
      const applied = restoreScrollRails(entry.rails);
      for (const [id, offset] of applied) {
        restoredRails.set(id, offset);
      }
      if (applied.size > 0) {
        markRailsRestored(restoredRails);
      }
    }

    const doc = document.documentElement;
    const viewportHeight = window.innerHeight;
    const viewportWidth = typeof window.innerWidth === 'number' ? window.innerWidth : 0;
    const maxScroll = Math.max(0, doc.scrollHeight - viewportHeight);
    const railsDone =
      !entry.rails || Object.keys(entry.rails).every((id) => restoredRails.has(id));

    // 1. Exact pixel fast path when viewport width and document height are unchanged.
    if (isExactGeometryMatch(entry, viewportWidth, doc.scrollHeight)) {
      const appliedY = applyInstantScroll(entry.scrollY, entry.scrollX);
      if (railsDone && Math.abs(appliedY - entry.scrollY) <= SCROLL_SETTLE_TOLERANCE_PX) {
        notifyRestored(appliedY);
        cleanup();
        return true;
      }
    }

    // 2. Dual-anchor reconciliation when viewport resized (e.g. rotation) or height shifted.
    if (entry.anchor) {
      const anchorEl = findScrollAnchorElement(entry.anchor.id);
      if (anchorEl) {
        const rect = anchorEl.getBoundingClientRect();
        const rawTargetY = window.scrollY + (rect.top - entry.anchor.offsetTop);
        const targetY = computeAnchorTargetY({
          anchorRectTop: rect.top,
          savedOffsetTop: entry.anchor.offsetTop,
          currentScrollY: window.scrollY,
          maxScroll,
        });
        const appliedY = applyInstantScroll(targetY, entry.scrollX);
        // Do not settle prematurely if the anchor target is clamped against a temporarily
        // short document (e.g. client footer/banner/padding still hydrating on Back).
        const temporarilyClamped =
          rawTargetY > maxScroll + SCROLL_SETTLE_TOLERANCE_PX &&
          entry.docHeight !== undefined &&
          doc.scrollHeight < entry.docHeight - SCROLL_SETTLE_TOLERANCE_PX;
        if (
          !temporarilyClamped &&
          railsDone &&
          Math.abs(appliedY - targetY) <= SCROLL_SETTLE_TOLERANCE_PX
        ) {
          notifyRestored(appliedY);
          cleanup();
          return true;
        }
        return false;
      }
    }

    // 3. While waiting for an anchor (or full page height), apply saved scrollY
    // immediately to eliminate any flash of the top of the page.
    const appliedY = applyInstantScroll(entry.scrollY, entry.scrollX);

    // If there is no anchor to wait for and the document is already tall enough, settle!
    if (!entry.anchor && isDocumentTallEnough(doc.scrollHeight, viewportHeight, entry.scrollY)) {
      if (railsDone) {
        notifyRestored(appliedY);
        cleanup();
        return true;
      }
    }

    return false;
  };

  const scheduleAttempt = () => {
    if (cancelled || rafId) return;
    if (Date.now() - startedAt >= timeoutMs) {
      const finalY = applyInstantScroll(entry.scrollY, entry.scrollX);
      notifyRestored(finalY);
      cleanup();
      return;
    }
    rafId = window.requestAnimationFrame(() => {
      rafId = 0;
      attempt();
    });
  };

  const onUserInterrupt = () => {
    cleanup();
  };

  const onKeyInterrupt = (event: KeyboardEvent) => {
    if (isUserScrollKey(event.key, event.target)) {
      cleanup();
    }
  };

  // Synchronous pre-paint attempt first (zero flash of top-of-page).
  if (attempt()) {
    return { cancel: cleanup };
  }

  // Cancel immediately if the user touches, wheels, clicks, or presses a scroll key.
  window.addEventListener('wheel', onUserInterrupt, { passive: true, once: true });
  window.addEventListener('touchstart', onUserInterrupt, { passive: true, once: true });
  window.addEventListener('touchmove', onUserInterrupt, { passive: true, once: true });
  window.addEventListener('pointerdown', onUserInterrupt, { passive: true, once: true });
  window.addEventListener('keydown', onKeyInterrupt, { passive: true });

  if (typeof MutationObserver !== 'undefined') {
    mutationObserver = new MutationObserver(scheduleAttempt);
    mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class'],
    });
    // Also watch `<html>` style/class changes (e.g. `--storefront-bottom-clearance` updates
    // that change `body` padding-bottom and `scrollHeight` without changing child nodes).
    mutationObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style', 'class'],
    });
  }

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(scheduleAttempt);
    try {
      resizeObserver.observe(document.documentElement, { box: 'border-box' });
      resizeObserver.observe(document.body, { box: 'border-box' });
    } catch {
      resizeObserver.observe(document.documentElement);
      resizeObserver.observe(document.body);
    }
  }

  timeoutId = setTimeout(() => {
    if (cancelled) return;
    const finalY = applyInstantScroll(entry.scrollY, entry.scrollX);
    notifyRestored(finalY);
    cleanup();
  }, timeoutMs);

  return { cancel: cleanup };
}
