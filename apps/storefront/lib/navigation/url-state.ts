import {
  buildRouteKey,
  replaceHistoryUrlPreservingNavKey,
} from '@/lib/navigation/scroll-memory';

/** Marketing / attribution query keys preserved untouched during catalog URL normalization. */
const ATTRIBUTION_PARAM_PREFIXES = ['utm_'] as const;
const ATTRIBUTION_PARAM_KEYS = new Set([
  'fbclid',
  'igshid',
  'fb_action_ids',
  'fb_action_types',
  'fb_source',
  'gclid',
  'ttclid',
  'msclkid',
]);

export function isAttributionParam(key: string): boolean {
  const lower = key.toLowerCase();
  if (ATTRIBUTION_PARAM_KEYS.has(lower)) return true;
  return ATTRIBUTION_PARAM_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

export function extractAttributionParams(search: string | URLSearchParams): URLSearchParams {
  const source = typeof search === 'string' ? new URLSearchParams(search) : search;
  const kept = new URLSearchParams();
  for (const [key, value] of source.entries()) {
    if (isAttributionParam(key) && value) {
      kept.append(key, value);
    }
  }
  kept.sort();
  return kept;
}

/** Removes tracking/attribution query params (`fbclid`, `igshid`, `utm_*`, etc.) while keeping functional params intact. */
export function stripAttributionParams(search: string | URLSearchParams): URLSearchParams {
  const source = typeof search === 'string' ? new URLSearchParams(search) : search;
  const cleaned = new URLSearchParams();
  for (const [key, value] of source.entries()) {
    if (!isAttributionParam(key)) {
      cleaned.append(key, value);
    }
  }
  return cleaned;
}

/**
 * Returns a clean, shareable URL stripped of personal ad/click-ID tracking params
 * (`fbclid`, `igshid`, `utm_*`, etc.) while keeping intentional variant/filter params and `#hash`.
 */
export function buildCleanShareUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const isAbsolute = /^[a-z][a-z\d+\-.]*:\/\//i.test(trimmed);
    const parsed = new URL(trimmed, 'https://maevelle.local');
    const cleaned = stripAttributionParams(parsed.searchParams);
    const query = cleaned.toString();
    const pathWithQuery = `${parsed.pathname}${query ? `?${query}` : ''}${parsed.hash}`;
    return isAbsolute ? `${parsed.origin}${pathWithQuery}` : pathWithQuery;
  } catch {
    return trimmed;
  }
}

export function mergeSearchParams(
  primary: URLSearchParams,
  extra: URLSearchParams,
): URLSearchParams {
  const merged = new URLSearchParams(primary.toString());
  for (const [key, value] of extra.entries()) {
    if (!merged.has(key)) {
      merged.append(key, value);
    }
  }
  return merged;
}

export function formatNormalizedHref(
  pathname: string,
  params: URLSearchParams,
  hash = '',
): string {
  const query = params.toString();
  const normalizedHash = hash ? (hash.startsWith('#') ? hash : `#${hash}`) : '';
  return `${pathname}${query ? `?${query}` : ''}${normalizedHash}`;
}

export function isSameRouteUrl(
  currentPathname: string,
  currentSearch: string,
  nextPathname: string,
  nextSearch: string,
): boolean {
  return buildRouteKey(currentPathname, currentSearch) === buildRouteKey(nextPathname, nextSearch);
}

/**
 * Shallowly replaces the current URL without scrolling, pushing a history entry,
 * or wiping Next.js internal `history.state` / ScrollMemory `__maevelleNavKey`.
 */
export function replaceUrlInPlace(nextUrl: string): boolean {
  return replaceHistoryUrlPreservingNavKey(nextUrl);
}
