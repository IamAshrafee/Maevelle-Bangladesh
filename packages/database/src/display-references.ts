import { randomInt } from 'node:crypto';

/** Human-facing references are never credentials and must not authorize access. */
export const DISPLAY_REFERENCE_ALPHABET = 'BCDFGHJKMNPQRTVWXY346789';
export const DISPLAY_REFERENCE_LENGTH = 12;

export const DISPLAY_REFERENCE_PREFIXES = {
  order: 'ORD',
  customer: 'CUS',
  product: 'PRD',
  payment: 'PAY',
  refund: 'RFD',
} as const;

export type DisplayReferenceKind = keyof typeof DISPLAY_REFERENCE_PREFIXES;

/** randomInt uses unbiased cryptographically secure sampling. */
export function generateDisplayReference(kind: DisplayReferenceKind): string {
  let suffix = '';
  for (let i = 0; i < DISPLAY_REFERENCE_LENGTH; i++) {
    suffix += DISPLAY_REFERENCE_ALPHABET[randomInt(DISPLAY_REFERENCE_ALPHABET.length)];
  }
  return `${DISPLAY_REFERENCE_PREFIXES[kind]}-${suffix}`;
}

/**
 * Reserve through an atomic unique-index-backed operation. A null result means
 * the candidate collided; all other errors must propagate unchanged.
 */
export async function reserveDisplayReference<T>(
  kind: DisplayReferenceKind,
  tryReserve: (candidate: string) => Promise<T | null>,
): Promise<T> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const reserved = await tryReserve(generateDisplayReference(kind));
    if (reserved !== null) return reserved;
  }
  throw new Error('Could not reserve a unique display reference after eight attempts.');
}
