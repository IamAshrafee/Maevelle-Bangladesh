import { describe, expect, it } from 'vitest';
import {
  classifyEmailHtmlSize,
  EMAIL_GMAIL_CLIP_LIMIT_BYTES,
  evaluateEmailPreviewQaWarnings,
  extractPreheaderFromHtml,
  measureEmailHtmlBytes,
} from './email-qa.js';

describe('@maevelle/contracts email QA helpers', () => {
  it('measures exact UTF-8 bytes including multi-byte taka symbol and Bengali text', () => {
    expect(measureEmailHtmlBytes('৳4,250')).toBe(Buffer.byteLength('৳4,250', 'utf8'));
    expect(measureEmailHtmlBytes('ধানমন্ডি, ঢাকা')).toBe(
      Buffer.byteLength('ধানমন্ডি, ঢাকা', 'utf8'),
    );
  });

  it('classifies Gmail 102 KB clipping levels consistently', () => {
    expect(EMAIL_GMAIL_CLIP_LIMIT_BYTES).toBe(104_448);
    expect(classifyEmailHtmlSize(15_000).level).toBe('safe');
    expect(classifyEmailHtmlSize(80_000).level).toBe('warning');
    expect(classifyEmailHtmlSize(98_000).level).toBe('danger');
  });

  it('extracts preheader text and strips bleed padding entities', () => {
    const html = `<div style="display:none;max-height:0;">Hello &amp; welcome&#847;&zwnj;&nbsp;&#8199;&shy;</div>`;
    expect(extractPreheaderFromHtml(html)).toBe('Hello & welcome');
    expect(extractPreheaderFromHtml('<p>None</p>')).toBeNull();
  });

  it('emits actionable QA warnings when thresholds are exceeded', () => {
    const warnings = evaluateEmailPreviewQaWarnings({
      subject: 'X'.repeat(70),
      preheader: null,
      htmlByteLength: 96 * 1024,
      text: '',
    });
    expect(warnings.map((w) => w.code)).toEqual([
      'SUBJECT_TOO_LONG',
      'MISSING_PREHEADER',
      'GMAIL_CLIP_DANGER',
      'MISSING_PLAIN_TEXT',
    ]);
  });
});
