'use client';

/**
 * Lightweight, typed in-memory PDP seed store for Frame-1 display continuity.
 *
 * Strictly separates *display continuity* (primary photo, title, base price,
 * rating summary, category hint) from *live transactional truth* (exact variant
 * stock, final checkout pricing, promo validation). Live PDP RSC responses
 * always supersede seeded previews once streamed.
 */

export interface PdpDisplaySeed {
  readonly handle: string;
  readonly id?: string | undefined;
  readonly title: string;
  readonly imageUrl?: string | undefined;
  readonly imageAlt?: string | undefined;
  readonly imageSourceSet?: string | undefined;
  readonly price?: string | number | null | undefined;
  readonly originalPrice?: string | number | null | undefined;
  readonly currency?: string | undefined;
  readonly pricePrefix?: string | undefined;
  readonly rating?: { readonly score: number; readonly count: number } | undefined;
  readonly categoryName?: string | undefined;
  readonly categoryPath?: string | undefined;
  readonly variantLabel?: string | undefined;
  readonly seededAt: number;
}

export type PdpSeedInput = Omit<PdpDisplaySeed, 'seededAt'>;

const MAX_SEED_ENTRIES = 40;
const SEED_TTL_MS = 5 * 60_000;
const seedMap = new Map<string, PdpDisplaySeed>();

function normalizeHandle(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withoutQuery = trimmed.split('?')[0]?.split('#')[0] ?? '';
  if (!withoutQuery) return null;
  try {
    return decodeURIComponent(withoutQuery).toLowerCase();
  } catch {
    return withoutQuery.toLowerCase();
  }
}

/** Extracts a product handle from a `/products/<handle>...` href, or returns `null`. */
export function extractProductHandle(href: string | null | undefined): string | null {
  if (!href || !href.startsWith('/products/')) return null;
  const rest = href.slice('/products/'.length).split('?')[0]?.split('#')[0];
  if (!rest || rest.includes('/')) return null;
  return normalizeHandle(rest);
}

/** Saves a lightweight display-continuity preview for the target PDP handle. */
export function seedPdpPreview(input: PdpSeedInput): void {
  const key = normalizeHandle(input.handle);
  if (!key || !input.title.trim()) return;

  if (seedMap.has(key)) {
    seedMap.delete(key);
  } else if (seedMap.size >= MAX_SEED_ENTRIES) {
    const oldest = seedMap.keys().next().value;
    if (oldest !== undefined) seedMap.delete(oldest);
  }

  seedMap.set(key, {
    ...input,
    handle: key,
    seededAt: Date.now(),
  });
}

/** Reads a non-expired display-continuity preview for a PDP handle, or returns `null`. */
export function readPdpSeed(handle: string | null | undefined): PdpDisplaySeed | null {
  const key = normalizeHandle(handle);
  if (!key) return null;
  const entry = seedMap.get(key);
  if (!entry) return null;
  if (Date.now() - entry.seededAt > SEED_TTL_MS) {
    seedMap.delete(key);
    return null;
  }
  return entry;
}

/** Clears the in-memory PDP seed store (intended strictly for unit tests). */
export function clearPdpSeedsForTesting(): void {
  seedMap.clear();
}
