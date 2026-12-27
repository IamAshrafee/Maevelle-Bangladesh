/** Normalize a reference for exact or prefix comparison; do not use as authorization. */
export function normalizeDisplayReference(value: string): string {
  return value
    .trim()
    .replace(/[\s-]+/gu, '')
    .toUpperCase();
}
