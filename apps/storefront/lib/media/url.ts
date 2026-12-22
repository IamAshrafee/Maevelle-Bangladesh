import type { MediaRenditionKeyDto } from '@maevelle/contracts';

const sha256Pattern = /^[0-9a-f]{64}$/;

export function publicMediaPath(
  assetId: string,
  rendition?: MediaRenditionKeyDto,
  contentVersion?: string | null,
): string {
  const path = `/api/media/public/${encodeURIComponent(assetId)}`;
  if (!rendition) return path;
  // When a verified rendition checksum is known, address the rendition directly
  // to skip the uncached 302 discovery hop.
  if (contentVersion && sha256Pattern.test(contentVersion)) {
    return `${path}?rendition=${rendition}&v=${contentVersion}`;
  }
  return `${path}?rendition=${rendition}`;
}

/**
 * Strips `&v=<sha256>` from a versioned public media URL so callers can fall
 * back once to the unversioned discovery redirect if an asset was replaced
 * while HTML was briefly cached.
 */
export function stripMediaVersion(url: string): string | null {
  if (!url.includes('/api/media/public/') || !/[?&]v=[0-9a-f]{64}(?:&|$)/.test(url)) {
    return null;
  }
  const stripped = url
    .replace(/([?&])v=[0-9a-f]{64}(&|$)/, (_match, prefix: string, suffix: string) =>
      prefix === '?' && suffix === '&' ? '?' : suffix === '&' ? prefix : '',
    );
  return stripped !== url ? stripped : null;
}

export function stripMediaVersionFromSrcSet(srcSet: string): string | null {
  let changed = false;
  const next = srcSet
    .split(',')
    .map((candidate) => {
      const trimmed = candidate.trim();
      const spaceIndex = trimmed.indexOf(' ');
      if (spaceIndex === -1) {
        const fallback = stripMediaVersion(trimmed);
        if (fallback) {
          changed = true;
          return fallback;
        }
        return trimmed;
      }
      const url = trimmed.slice(0, spaceIndex);
      const descriptor = trimmed.slice(spaceIndex);
      const fallback = stripMediaVersion(url);
      if (fallback) {
        changed = true;
        return `${fallback}${descriptor}`;
      }
      return trimmed;
    })
    .join(', ');
  return changed ? next : null;
}
