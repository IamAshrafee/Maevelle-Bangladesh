/**
 * Data-aware predictive image preloading & rendition URL helpers.
 *
 * Strictly honors `navigator.connection.saveData` and constrained network types
 * (`slow-2g`, `2g`) so mobile shoppers never burn cellular data on speculative
 * frame downloads.
 */

export interface NetworkInformationLike {
  readonly saveData?: boolean | undefined;
  readonly effectiveType?: string | undefined;
}

const MAX_PRELOAD_CACHE_ENTRIES = 80;
const preloadedUrls = new Set<string>();

function readConnection(nav?: { readonly connection?: NetworkInformationLike }): NetworkInformationLike | undefined {
  if (nav) return nav.connection;
  if (typeof navigator === 'undefined') return undefined;
  return (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
}

/**
 * Returns `false` when the browser signals Data Saver (`saveData: true`) or a
 * constrained cellular link (`slow-2g` / `2g`).
 */
export function shouldAllowSpeculativePreload(
  nav?: { readonly connection?: NetworkInformationLike },
): boolean {
  const connection = readConnection(nav);
  if (!connection) return true;
  if (connection.saveData) return false;
  const effectiveType = connection.effectiveType?.toLowerCase();
  if (effectiveType === 'slow-2g' || effectiveType === '2g') return false;
  return true;
}

/** Returns clamped, deduplicated adjacent slide indices (`index - 1`, `index + 1`). */
export function getAdjacentIndices(activeIndex: number, total: number): number[] {
  if (!Number.isFinite(total) || total <= 1) return [];
  const safeIndex = Math.max(0, Math.min(total - 1, Math.trunc(activeIndex)));
  const candidates: number[] = [];
  if (safeIndex - 1 >= 0) candidates.push(safeIndex - 1);
  if (safeIndex + 1 < total) candidates.push(safeIndex + 1);
  return candidates;
}

/**
 * Quietly warms the browser cache for the supplied URLs using `decoding="async"`.
 * No-ops safely during SSR, under Data Saver / 2G, and for already-queued URLs.
 */
export function preloadImageUrls(
  urls: readonly (string | null | undefined)[],
  options?: {
    readonly force?: boolean;
    readonly navigatorOverride?: { readonly connection?: NetworkInformationLike };
    readonly createImage?: () => { decoding: string; src: string };
  },
): string[] {
  if (!options?.force && !shouldAllowSpeculativePreload(options?.navigatorOverride)) {
    return [];
  }
  const createImage =
    options?.createImage ??
    (typeof Image === 'function' ? () => new Image() : null);
  if (!createImage) return [];

  const queued: string[] = [];
  for (const raw of urls) {
    const url = raw?.trim();
    if (!url || preloadedUrls.has(url)) continue;
    if (preloadedUrls.size >= MAX_PRELOAD_CACHE_ENTRIES) {
      const oldest = preloadedUrls.values().next().value;
      if (oldest !== undefined) preloadedUrls.delete(oldest);
    }
    preloadedUrls.add(url);
    const img = createImage();
    img.decoding = 'async';
    img.src = url;
    queued.push(url);
  }
  return queued;
}

/**
 * Safely upgrades a backend public media URL (`/api/media/public/...`) to its
 * `zoom` rendition without corrupting query strings on external or blob URLs.
 */
export function appendZoomRendition(url: string): string {
  if (!url) return url;
  if (!url.includes('/api/media/public/')) return url;
  if (/[?&]rendition=/.test(url)) {
    return url.replace(/([?&]rendition=)[^&]*/, '$1zoom');
  }
  return `${url}${url.includes('?') ? '&' : '?'}rendition=zoom`;
}

/** Clears the in-memory preload dedupe cache (intended strictly for unit tests). */
export function resetPreloadCacheForTesting(): void {
  preloadedUrls.clear();
}
