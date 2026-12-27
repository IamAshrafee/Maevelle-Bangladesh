import { describe, expect, it } from 'vitest';
import {
  EMAIL_DARK_COLORS,
  EMAIL_LIGHT_COLORS,
  emailAddressCard,
  emailBadge,
  emailButton,
  emailButtonRow,
  emailCallout,
  emailCodeSpotlight,
  emailDivider,
  emailEyebrow,
  emailFallbackUrl,
  emailHeading,
  emailInlineLink,
  emailMetaGrid,
  emailOrderItems,
  emailParagraph,
  emailQuote,
  emailStack,
  emailStrong,
  emailTotalsTable,
  escapeHtml,
  formatEmailDateTime,
  formatEmailMoney,
  formatEmailQuantity,
  isSafeHtml,
  joinSafeHtml,
  presentEmailMoney,
  renderEmailDocument,
  renderEmailText,
  sanitizeEmailAddress,
  sanitizeEmailHeaderValue,
  sanitizeEmailImageUrl,
  sanitizeEmailUrl,
  textButton,
  textCallout,
  textCodeBlock,
  textDivider,
  textKeyValue,
  textLineItemList,
  textSection,
  textTotals,
  toSafeHtml,
} from './index.js';

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const channels = [0, 2, 4].map((offset) => {
    const v = parseInt(clean.slice(offset, offset + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = Math.max(relativeLuminance(fg), relativeLuminance(bg));
  const l2 = Math.min(relativeLuminance(fg), relativeLuminance(bg));
  return (l1 + 0.05) / (l2 + 0.05);
}

describe('email-ui design tokens & contrast invariants', () => {
  it('avoids pure black and pure white for primary surfaces', () => {
    expect(EMAIL_LIGHT_COLORS.surface).not.toBe('#ffffff');
    expect(EMAIL_LIGHT_COLORS.canvas).toBe('#fff8f5');
    expect(EMAIL_DARK_COLORS.canvas).not.toBe('#000000');
    expect(EMAIL_DARK_COLORS.surface).not.toBe('#000000');
  });

  it('maintains WCAG AA (>= 4.5:1) contrast across light and dark palettes', () => {
    for (const [name, scheme] of [
      ['light', EMAIL_LIGHT_COLORS],
      ['dark', EMAIL_DARK_COLORS],
    ] as const) {
      expect(contrastRatio(scheme.ink, scheme.surface), `${name} ink/surface`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(scheme.inkMuted, scheme.surface), `${name} muted/surface`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(scheme.inkSubtle, scheme.surface), `${name} subtle/surface`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(scheme.inkMuted, scheme.surfaceMuted), `${name} muted/footer`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(scheme.primaryLink, scheme.surface), `${name} link/surface`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(scheme.primaryText, scheme.primary), `${name} btnText/primary`).toBeGreaterThanOrEqual(4.5);

      for (const [tone, palette] of Object.entries(scheme.tones)) {
        expect(contrastRatio(palette.fg, palette.bg), `${name} tone ${tone}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe('email-ui security & escaping invariants', () => {
  it('escapes all HTML special characters', () => {
    expect(escapeHtml(`<script>alert("x'&y")</script>`)).toBe(
      '&lt;script&gt;alert(&quot;x&#39;&amp;y&quot;)&lt;/script&gt;',
    );
  });

  it('rejects dangerous URL schemes, control chars, and protocol-relative URLs', () => {
    expect(sanitizeEmailUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeEmailUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeEmailUrl('vbscript:msgbox(1)')).toBeNull();
    expect(sanitizeEmailUrl('//evil.example/phish')).toBeNull();
    expect(sanitizeEmailUrl('https://maevelle.bd/orders\r\nBcc:evil@x.com')).toBeNull();
    expect(sanitizeEmailUrl('https://maevelle.bd/orders/track?orderNumber=MV-100')).toBe(
      'https://maevelle.bd/orders/track?orderNumber=MV-100',
    );
    expect(sanitizeEmailUrl('http://localhost:3000/orders/track')).toBe(
      'http://localhost:3000/orders/track',
    );
    expect(sanitizeEmailUrl('http://localhost:3000/orders/track', { allowHttp: false })).toBeNull();
    expect(sanitizeEmailUrl('mailto:support@maevelle.bd')).toBe('mailto:support@maevelle.bd');
    expect(sanitizeEmailUrl('mailto:bad<header>@maevelle.bd')).toBeNull();
  });

  it('enforces https-only image URLs by default', () => {
    expect(sanitizeEmailImageUrl('http://cdn.example.com/img.jpg')).toBeNull();
    expect(sanitizeEmailImageUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeEmailImageUrl('https://cdn.maevelle.bd/img.jpg')).toBe(
      'https://cdn.maevelle.bd/img.jpg',
    );
  });

  it('strips header-breaking control characters and validates email addresses', () => {
    expect(sanitizeEmailHeaderValue('Order #1\r\nBcc: attacker@x.com')).toBe(
      'Order #1 Bcc: attacker@x.com',
    );
    expect(sanitizeEmailAddress('support@maevelle.bd')).toBe('support@maevelle.bd');
    expect(sanitizeEmailAddress('bad\n@maevelle.bd')).toBeNull();
    expect(sanitizeEmailAddress('Maevelle <support@maevelle.bd>')).toBeNull();
  });

  it('neutralizes XSS payloads across every primitive and keeps Bengali text intact', () => {
    const payload = `<img src=x onerror="alert(1)"> & 'test' — ধানমন্ডি, ঢাকা`;
    const body = emailStack([
      emailEyebrow(payload),
      emailHeading(payload),
      emailParagraph(payload),
      emailBadge(payload, 'warning'),
      emailButton({ label: payload, href: 'javascript:alert(1)' }),
      emailFallbackUrl('javascript:alert(1)'),
      emailMetaGrid([{ label: payload, value: payload }]),
      emailOrderItems([
        {
          title: payload,
          variant: payload,
          quantity: '2.000000',
          amount: '1500.00',
          imageUrl: 'javascript:alert(1)',
        },
      ]),
      emailAddressCard({ recipientName: payload, address: payload, phone: payload }),
      emailCodeSpotlight({ code: '123<456>', label: payload, expiresNote: payload }),
      emailCallout({ tone: 'danger', title: payload, body: payload }),
    ]);

    expect(isSafeHtml(body)).toBe(true);
    expect(body.html).not.toContain('<img src=x');
    expect(body.html).not.toContain('javascript:');
    expect(body.html).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
    expect(body.html).toContain('ধানমন্ডি, ঢাকা');
  });
});

describe('email-ui currency, quantity & timezone formatters', () => {
  it('formats BDT and fallback currencies identically to storefront presentMoney', () => {
    expect(formatEmailMoney('4250.00', { currencyCode: 'BDT' })).toBe('৳4,250');
    expect(formatEmailMoney('749.5000', { currencyCode: 'BDT' })).toBe('৳749.5');
    expect(formatEmailMoney('749.9999', { currencyCode: 'BDT' })).toBe('৳749.9999');
    expect(formatEmailMoney(1250000, { currencyCode: 'BDT' })).toBe('৳1,250,000');
    expect(formatEmailMoney('500.00', { currencyCode: 'BDT', negate: true })).toBe('৳−500');
    expect(formatEmailMoney('42.50', { currencyCode: 'USD' })).toBe('USD 42.5');
    expect(formatEmailMoney('invalid', { currencyCode: 'BDT' })).toBe('Amount unavailable');
    expect(presentEmailMoney('4250', { currencyCode: 'BDT' }).label).toContain('Bangladeshi taka');
  });

  it('cleans database quantity strings', () => {
    expect(formatEmailQuantity('2.000000')).toBe('2');
    expect(formatEmailQuantity('1.500')).toBe('1.5');
    expect(formatEmailQuantity(3)).toBe('3');
  });

  it('converts UTC and PostgreSQL timestamps into Asia/Dhaka (BST)', () => {
    expect(formatEmailDateTime('2026-12-26 05:40:00+00')).toBe('26 Dec 2026, 11:40 AM BST');
    expect(formatEmailDateTime('2026-12-26T05:40:00.000Z', { style: 'date' })).toBe('26 Dec 2026');
    expect(formatEmailDateTime('2026-12-26T05:40:00.000Z', { style: 'time' })).toBe('11:40 AM');
    expect(formatEmailDateTime('not-a-date')).toBe('Date unavailable');
    expect(formatEmailDateTime(null)).toBe('Date unavailable');
  });
});

describe('email-ui document shell, inbox compatibility & byte budgets', () => {
  it('renders required head meta tags, MSO DPI settings, dark mode, and preheader padding', () => {
    const doc = renderEmailDocument({
      title: 'Order MV-10248 confirmed',
      preheader: 'We are preparing your Maevelle order for delivery.',
      headerTag: 'Order update',
      environmentLabel: 'TEST',
      body: emailStack([
        emailEyebrow('Order confirmed'),
        emailHeading('Thank you for your order'),
        emailParagraph(joinSafeHtml(
          [emailStrong('Ayesha'), toSafeHtml('— your parcel is being prepared.')],
          ' ',
        )),
        emailButton({ label: 'Track order', href: 'https://maevelle.bd/orders/track?orderNumber=MV-10248' }),
      ]),
      footerNote: 'This is a transactional email about order MV-10248.',
      supportEmail: 'support@maevelle.bd',
      storefrontUrl: 'https://maevelle.bd',
      footerLinks: [
        { label: 'Shipping', href: 'https://maevelle.bd/policies/shipping' },
        { label: 'Returns', href: 'https://maevelle.bd/policies/returns' },
      ],
      year: 2026,
    });

    expect(doc.html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(doc.html).toContain('<html lang="en" dir="ltr"');
    expect(doc.html).toContain('<meta name="viewport" content="width=device-width,initial-scale=1.0">');
    expect(doc.html).toContain('<meta name="color-scheme" content="light dark">');
    expect(doc.html).toContain('<meta name="supported-color-schemes" content="light dark">');
    expect(doc.html).toContain('<o:PixelsPerInch>96</o:PixelsPerInch>');
    expect(doc.html).toContain('@media (prefers-color-scheme:dark)');
    expect(doc.html).toContain('[data-ogsc] .mv-ink');
    expect(doc.html).toContain('[data-ogsb] .mv-surface');
    expect(doc.html).toContain('a[x-apple-data-detectors]');
    expect(doc.html).toContain('mso-hide:all');
    expect(doc.html).toContain('&#847;&zwnj;&nbsp;&#8199;&shy;');
    expect(doc.html).toContain('mso-padding-alt:0px');
    expect(doc.html).toContain('TEST EMAIL');
    expect(doc.html).toContain('Maevelle Bangladesh Ltd.');
    expect(doc.html).toContain('mailto:support@maevelle.bd');
    // Progressive webfont loading guarded for Classic Outlook safety.
    expect(doc.html).toContain('<!--[if !mso]><!--><link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600&display=swap" rel="stylesheet"><!--<![endif]-->');
    expect(doc.html).toContain(".mv-serif,.mv-wordmark{font-family:Georgia,'Times New Roman',serif!important;}");
    expect(doc.html).toContain('mv-wordmark');
    // No scripts allowed for sandboxed Admin EmailPreviewFrame safety.
    expect(doc.html).not.toContain('<script');
  });

  it('keeps a rich 15-item order receipt well below Gmail clipping limit (102 KB)', () => {
    const items = Array.from({ length: 15 }, (_, index) => ({
      title: `Embroidered Silk Kurti Piece ${index + 1}`,
      variant: 'Berry / M',
      quantity: '1',
      unitPrice: '2850.00',
      amount: '2850.00',
      imageUrl: `https://cdn.maevelle.bd/products/kurti-${index + 1}.webp`,
    }));

    const doc = renderEmailDocument({
      title: 'Order MV-90001 confirmed',
      preheader: 'Your 15-item Maevelle order is confirmed and being prepared.',
      headerTag: 'Order receipt',
      body: emailStack([
        emailHeading('Order confirmed'),
        emailMetaGrid([
          { label: 'Order number', value: 'MV-90001', monospace: true },
          { label: 'Placed on', value: formatEmailDateTime('2026-12-26T05:40:00Z') },
          { label: 'Payment', value: 'Cash on Delivery', badge: { label: 'Confirmed', tone: 'success' } },
          { label: 'Total', value: formatEmailMoney('42350.00') },
        ]),
        emailDivider(),
        emailOrderItems(items, { sectionTitle: 'Items ordered', currencyCode: 'BDT' }),
        emailTotalsTable({
          currencyCode: 'BDT',
          subtotal: '42750.00',
          shipping: '0',
          discount: '400.00',
          discountLabel: 'Festive Promo',
          total: '42350.00',
          paymentMethod: 'Cash on Delivery',
          paymentStatusBadge: { label: 'COD', tone: 'info' },
        }),
        emailAddressCard({
          recipientName: 'Ayesha Rahman',
          address:
            'House 12, Road 4, Block C, Dhanmondi Residential Area, Dhaka 1205, Bangladesh (Opposite Lake Park)',
          phone: '+8801711000000',
        }),
        emailButtonRow([
          { label: 'Track order', href: 'https://maevelle.bd/orders/track?orderNumber=MV-90001' },
          { label: 'Need help?', href: 'mailto:support@maevelle.bd', variant: 'outline' },
        ]),
      ]),
      supportEmail: 'support@maevelle.bd',
      storefrontUrl: 'https://maevelle.bd',
      footerNote: 'Transactional receipt for order MV-90001.',
    });

    // Target comfortably below 45 KB for a full 15-item receipt with thumbnails (Gmail clips at 102 KB).
    expect(doc.byteLength).toBeLessThan(45_000);
    // Keep embedded <style> block well below Gmail's 16 KB <style> limit.
    const styleMatch = doc.html.match(/<style>([\s\S]*?)<\/style>/);
    expect(styleMatch).not.toBeNull();
    expect(Buffer.byteLength(styleMatch![1]!, 'utf8')).toBeLessThan(8_000);
    expect(doc.html).toContain('৳42,350');
    expect(doc.html).toContain('Free');
    expect(doc.html).toContain('৳−400');
  });

  it('produces clean, scannable plain text parity output and handles optional fields', () => {
    const htmlWithFallback = emailStack([
      emailParagraph(emailInlineLink('Review policy', 'https://maevelle.bd/policies/returns')),
      emailOrderItems([
        { title: 'Silk Scarf', quantity: '1', unitPrice: '950.00', amount: '950.00' },
        { title: 'Velvet Bow', quantity: '2', unitPrice: '450.00', amount: '900.00' },
      ]),
      emailQuote({ label: 'Our response', body: 'Thank you <script>x</script>!' }),
      emailFallbackUrl('https://maevelle.bd/verify?token=abc'),
      emailCodeSpotlight({ code: '482913', expiresNote: 'Expires in 15 minutes.' }),
    ]);
    expect(htmlWithFallback.html).not.toContain('<img');
    expect(htmlWithFallback.html).not.toContain('<script>');
    expect(htmlWithFallback.html).toContain('mv-quote');
    expect(htmlWithFallback.html).toContain('Qty 1</div>');
    expect(htmlWithFallback.html).toContain('Qty 2 &times; ৳450');
    expect(htmlWithFallback.html).toContain('482913');
    expect(htmlWithFallback.html).toContain('https://maevelle.bd/verify?token=abc');

    const text = renderEmailText({
      environmentLabel: 'TEST',
      eyebrow: 'Order update',
      body: [
        textSection('Order summary', [
          textKeyValue([
            { label: 'Order', value: 'MV-10248' },
            { label: 'Empty', value: null },
          ]),
        ]),
        textDivider(),
        textLineItemList([{ title: 'Silk Scarf', variant: 'Plum', quantity: '2.000', amount: '1900.00' }], 'BDT'),
        textTotals([
          { label: 'Subtotal', amount: '1900.00', currencyCode: 'BDT' },
          { label: 'Discount', amount: '100.00', currencyCode: 'BDT', negate: true },
          { label: 'Total', amount: '1800.00', currencyCode: 'BDT', emphasis: 'total' },
        ]),
        textButton('Track order', 'https://maevelle.bd/orders/track?orderNumber=MV-10248'),
        textCallout('Security note', 'Ignore if you did not request this.'),
        textCodeBlock('Verification code', '482913', 'Expires in 15 minutes.'),
      ],
      supportEmail: 'support@maevelle.bd',
      storefrontUrl: 'https://maevelle.bd',
      preferencesUrl: 'https://maevelle.bd/account/preferences',
      unsubscribeUrl: 'https://maevelle.bd/unsubscribe?token=xyz',
    });

    expect(text).toContain('[TEST EMAIL - Intended for testing only]');
    expect(text).toContain('ORDER SUMMARY');
    expect(text).not.toContain('Empty:');
    expect(text).toContain('- Silk Scarf (Plum) x 2: ৳1,900');
    expect(text).toContain('Discount: ৳−100');
    expect(text).toContain('TOTAL: ৳1,800');
    expect(text).toContain('Track order: https://maevelle.bd/orders/track?orderNumber=MV-10248');
    expect(text).toContain('Verification code: 482913');
    expect(text).toContain('Unsubscribe: https://maevelle.bd/unsubscribe?token=xyz');
    expect(text).not.toMatch(/\n{3,}/);
  });
});
