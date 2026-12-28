/** Normalize a reference for exact or prefix comparison; do not use as authorization. */
export function normalizeDisplayReference(value: string): string {
  return value
    .trim()
    .replace(/[\s-]+/gu, '')
    .toUpperCase();
}

/** Parse a complete order reference. Incomplete strings are not identifiers. */
export function parseOrderDisplayReference(value: string): string | null {
  const normalized = normalizeDisplayReference(value);
  return /^ORD[BCDFGHJKMNPQRTVWXY346789]{7}$/.test(normalized)
    ? `ORD-${normalized.slice(3)}`
    : null;
}
