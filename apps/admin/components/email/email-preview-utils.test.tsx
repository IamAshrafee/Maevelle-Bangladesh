import { describe, expect, it } from 'vitest';
import {
  computeClientPreviewWarnings,
  extractPreheaderText,
  GMAIL_CLIP_LIMIT_BYTES,
  getGmailClipStatus,
  getUtf8ByteLength,
  parseSenderParts,
  simulateDarkModeEmailHtml,
} from './email-preview-utils';

describe('email preview QA utilities', () => {
  it('calculates Gmail 102 KB clipping thresholds accurately', () => {
    expect(GMAIL_CLIP_LIMIT_BYTES).toBe(104_448);
    expect(getGmailClipStatus(24 * 1024).level).toBe('safe');
    expect(getGmailClipStatus(80 * 1024).level).toBe('warning');
    expect(getGmailClipStatus(96 * 1024).level).toBe('danger');
    expect(getGmailClipStatus(120 * 1024).percent).toBe(100);
  });

  it('extracts preheader text and strips invisible bleed padding', () => {
    const html = `<!DOCTYPE html><html><body><div style="display:none;font-size:1px;max-height:0px;overflow:hidden;mso-hide:all;">Order MV-10248 &amp; items ready&#847;&zwnj;&nbsp;&#8199;&shy;&#847;&zwnj;&nbsp;</div><p>Body</p></body></html>`;
    expect(extractPreheaderText(html)).toBe('Order MV-10248 & items ready');
    expect(extractPreheaderText('<p>No preheader here</p>')).toBeNull();
  });

  it('computes client QA warnings for long subject, missing preheader, clipping, and empty text', () => {
    const warnings = computeClientPreviewWarnings({
      subject: 'A'.repeat(70),
      preheader: null,
      htmlByteLength: 96 * 1024,
      text: '   ',
    });
    expect(warnings.map((w) => w.code)).toEqual([
      'SUBJECT_TOO_LONG',
      'MISSING_PREHEADER',
      'GMAIL_CLIP_DANGER',
      'MISSING_PLAIN_TEXT',
    ]);
  });

  it('simulates dark mode inside srcDoc without mutating original HTML or injecting scripts', () => {
    const original = `<!DOCTYPE html><html><head><meta name="color-scheme" content="light dark"><style>.mv-ink{color:#1e1b19;}@media (prefers-color-scheme:dark){.mv-ink{color:#f7efeb!important;}.mv-surface{background-color:#1c181a!important;}}</style></head><body><p class="mv-ink">Hello</p></body></html>`;
    const simulated = simulateDarkModeEmailHtml(original);

    expect(simulated).toContain('<meta name="color-scheme" content="dark">');
    expect(simulated).toContain('data-maevelle-preview-dark="true"');
    expect(simulated).toContain('.mv-surface{background-color:#1c181a!important;}');
    expect(simulated).not.toContain('<script');
    // Original input remains untouched
    expect(original).toContain('content="light dark"');
    expect(original).not.toContain('data-maevelle-preview-dark');

    // Graceful fallback for legacy HTML without dark-mode media query
    const legacy = '<html><body><p>Legacy</p></body></html>';
    expect(simulateDarkModeEmailHtml(legacy)).toContain('background-color:#120f10!important');
  });

  it('measures UTF-8 bytes including Bengali characters and parses sender headers', () => {
    expect(getUtf8ByteLength('৳4,250')).toBeGreaterThan(6);
    expect(parseSenderParts('Maevelle <orders@maevelle.bd>')).toEqual({
      displayName: 'Maevelle',
      address: 'orders@maevelle.bd',
    });
    expect(parseSenderParts('support@maevelle.bd')).toEqual({
      displayName: 'Maevelle',
      address: 'support@maevelle.bd',
    });
  });
});
