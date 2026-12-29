import { describe, expect, it } from 'vitest';
import { renderReturnRequestSubmittedEmail } from './return-request-email.js';
import { formatPublicThumbnailUrl } from './checkout/order-line-media.js';

describe('return-request-email and order-line-media', () => {
  it('renders gift callout, escapes untrusted strings, and keeps plain-text parity', () => {
    const rendered = renderReturnRequestSubmittedEmail({
      customerName: 'Amina <Rahman>',
      orderNumber: 'ORD-BCDFGHJ',
      returnNumber: 'RET-2026-ABCDEF123456',
      preferredResolution: 'EXCHANGE',
      reasonLabel: 'Wrong size / fit issue',
      customerNote: 'Please call before <script>alert(1)</script> arrival.',
      isGift: true,
      orderUrl: 'https://maevelle.bd/account/orders/123',
      supportEmail: 'concierge@maevelle.bd',
      storefrontUrl: 'https://maevelle.bd',
      submittedAt: '2026-12-30T00:00:00.000Z',
    });

    expect(rendered.subject).toContain('RET-2026-ABCDEF123456');
    expect(rendered.html).toContain('Gift order pickup note');
    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(rendered.html).toContain('prefers-color-scheme:dark');
    expect(rendered.text).toContain('Gift order pickup note');
    expect(rendered.text).toContain('RET-2026-ABCDEF123456');
    expect(Buffer.byteLength(rendered.html, 'utf8')).toBeLessThan(55_000);
  });

  it('formats public thumbnail URLs under /api/media/public/ with optional sha256 version', () => {
    const validHash = 'a'.repeat(64);
    expect(formatPublicThumbnailUrl('asset-1', validHash)).toBe(
      `/api/media/public/asset-1?rendition=thumbnail&v=${validHash}`,
    );
    expect(formatPublicThumbnailUrl('asset-1', 'bad')).toBe(
      '/api/media/public/asset-1?rendition=thumbnail',
    );
    expect(formatPublicThumbnailUrl(null, validHash)).toBeNull();
  });
});
