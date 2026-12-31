import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export interface VerifiedMetaSignedRequest {
  readonly userId: string;
  readonly algorithm: string;
  readonly issuedAt: number | null;
  readonly expires: number | null;
}

function decodeBase64Url(value: string): Buffer {
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(value)) {
    throw new Error('INVALID_BASE64URL');
  }
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padding = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(`${normalized}${padding}`, 'base64');
}

/** Constant-time comparison for Meta webhook GET verification tokens. */
export function verifyMetaVerifyToken(
  supplied: string | undefined,
  expected: string | undefined,
): boolean {
  if (!supplied || !expected) return false;
  const suppliedDigest = createHash('sha256').update(supplied, 'utf8').digest();
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(suppliedDigest, expectedDigest);
}

/**
 * Verifies Meta's `signed_request` (`encoded_sig.encoded_payload`) for
 * Deauthorize and Data Deletion callbacks using HMAC-SHA256 over the raw
 * base64url-encoded payload string with constant-time comparison.
 */
export function parseAndVerifyMetaSignedRequest(
  signedRequest: string | undefined,
  appSecret: string | undefined,
): VerifiedMetaSignedRequest | null {
  if (!signedRequest || !appSecret) return null;
  const parts = signedRequest.split('.');
  if (parts.length !== 2) return null;
  const [encodedSig, encodedPayload] = parts;
  if (!encodedSig || !encodedPayload) return null;
  try {
    const suppliedSig = decodeBase64Url(encodedSig);
    const expectedSig = createHmac('sha256', appSecret)
      .update(encodedPayload, 'utf8')
      .digest();
    if (suppliedSig.length !== expectedSig.length || !timingSafeEqual(suppliedSig, expectedSig)) {
      return null;
    }
    const decoded = JSON.parse(decodeBase64Url(encodedPayload).toString('utf8')) as unknown;
    if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) return null;
    const payload = decoded as Record<string, unknown>;
    const algorithm = typeof payload.algorithm === 'string' ? payload.algorithm.toUpperCase() : '';
    const userId = typeof payload.user_id === 'string' ? payload.user_id.trim() : '';
    if (algorithm !== 'HMAC-SHA256' || !userId || userId.length > 255) return null;
    return {
      userId,
      algorithm,
      issuedAt:
        typeof payload.issued_at === 'number' && Number.isFinite(payload.issued_at)
          ? payload.issued_at
          : null,
      expires:
        typeof payload.expires === 'number' && Number.isFinite(payload.expires)
          ? payload.expires
          : null,
    };
  } catch {
    return null;
  }
}

/** Extracts `signed_request` from form-urlencoded (Buffer/string) or JSON bodies. */
export function extractSignedRequestFromBody(body: unknown): string | undefined {
  if (Buffer.isBuffer(body)) {
    const params = new URLSearchParams(body.toString('utf8'));
    const value = params.get('signed_request')?.trim();
    return value || undefined;
  }
  if (typeof body === 'string') {
    const params = new URLSearchParams(body);
    const value = params.get('signed_request')?.trim();
    return value || undefined;
  }
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const value = (body as Record<string, unknown>).signed_request;
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
  }
  return undefined;
}
