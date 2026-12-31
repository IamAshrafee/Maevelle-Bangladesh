import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { verifyMetaSignature } from './facebook-messaging.js';
import {
  extractSignedRequestFromBody,
  parseAndVerifyMetaSignedRequest,
  verifyMetaVerifyToken,
} from './meta-security.js';

function signRequest(payload: Record<string, unknown>, secret: string): string {
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const encodedSig = createHmac('sha256', secret)
    .update(encodedPayload, 'utf8')
    .digest('base64url');
  return `${encodedSig}.${encodedPayload}`;
}

describe('Meta webhook signature verification', () => {
  it('accepts the exact raw body and rejects an altered body or malformed signature', () => {
    const body = '{"object":"page","entry":[{"id":"1"}]}';
    const secret = 'app-secret-value';
    const signature = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
    expect(verifyMetaSignature(body, signature, secret)).toBe(true);
    expect(verifyMetaSignature(`${body} `, signature, secret)).toBe(false);
    expect(verifyMetaSignature(body, undefined, secret)).toBe(false);
    expect(verifyMetaSignature(body, 'sha256=bad', secret)).toBe(false);
  });

  it('compares webhook verify tokens in constant time', () => {
    expect(verifyMetaVerifyToken('verify-token-value', 'verify-token-value')).toBe(true);
    expect(verifyMetaVerifyToken('verify-token-other', 'verify-token-value')).toBe(false);
    expect(verifyMetaVerifyToken('short', 'verify-token-value')).toBe(false);
    expect(verifyMetaVerifyToken(undefined, 'verify-token-value')).toBe(false);
  });

  it('verifies Meta signed_request payloads and rejects tampering or wrong algorithm', () => {
    const secret = 'meta-app-secret-123';
    const valid = signRequest(
      { user_id: '10215241773831025', algorithm: 'HMAC-SHA256', issued_at: 1747070132 },
      secret,
    );
    expect(parseAndVerifyMetaSignedRequest(valid, secret)).toEqual({
      userId: '10215241773831025',
      algorithm: 'HMAC-SHA256',
      issuedAt: 1747070132,
      expires: null,
    });
    expect(parseAndVerifyMetaSignedRequest(valid, 'wrong-secret')).toBeNull();
    expect(parseAndVerifyMetaSignedRequest(`${valid}x`, secret)).toBeNull();
    expect(
      parseAndVerifyMetaSignedRequest(
        signRequest({ user_id: '123', algorithm: 'HMAC-SHA1' }, secret),
        secret,
      ),
    ).toBeNull();
    expect(parseAndVerifyMetaSignedRequest('not-a-signed-request', secret)).toBeNull();
  });

  it('extracts signed_request from form-urlencoded Buffer, string, or JSON bodies', () => {
    expect(
      extractSignedRequestFromBody(Buffer.from('signed_request=abc.def', 'utf8')),
    ).toBe('abc.def');
    expect(extractSignedRequestFromBody('signed_request=xyz.123')).toBe('xyz.123');
    expect(extractSignedRequestFromBody({ signed_request: 'jkl.456' })).toBe('jkl.456');
    expect(extractSignedRequestFromBody({})).toBeUndefined();
  });
});
