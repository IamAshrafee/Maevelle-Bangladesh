/**
 * Browser- and Node-safe email QA helpers shared by the API preview endpoint
 * and the Admin Email Preview Workbench so thresholds and parsing never drift.
 */

export const EMAIL_GMAIL_CLIP_LIMIT_BYTES = 102 * 1024;
export const EMAIL_SIZE_WARNING_BYTES = 75 * 1024;
export const EMAIL_SIZE_DANGER_BYTES = 95 * 1024;

export interface EmailPreviewQaWarning {
  readonly code: string;
  readonly severity: 'warning' | 'danger';
  readonly message: string;
}

export interface EmailPreviewQa {
  readonly preheader: string | null;
  readonly htmlByteLength: number;
  readonly gmailClipLimitBytes: number;
  readonly category: string;
  readonly unsubscribeEligible: boolean;
  readonly headersPreview: Readonly<Record<string, string>>;
  readonly warnings: readonly EmailPreviewQaWarning[];
}

export interface EmailHtmlSizeStatus {
  readonly bytes: number;
  readonly kbLabel: string;
  readonly limitKbLabel: string;
  readonly percent: number;
  readonly level: 'safe' | 'warning' | 'danger';
  readonly summary: string;
}

const utf8Encoder = new TextEncoder();

/** Returns exact UTF-8 byte length in both Node.js and browsers (no Buffer dependency). */
export function measureEmailHtmlBytes(html: string): number {
  return utf8Encoder.encode(html).length;
}

export function classifyEmailHtmlSize(bytes: number): EmailHtmlSizeStatus {
  const safeBytes = Math.max(0, Number.isFinite(bytes) ? bytes : 0);
  const kb = safeBytes / 1024;
  const limitKb = EMAIL_GMAIL_CLIP_LIMIT_BYTES / 1024;
  const percent = Math.min(100, Math.round((safeBytes / EMAIL_GMAIL_CLIP_LIMIT_BYTES) * 100));
  const level: EmailHtmlSizeStatus['level'] =
    safeBytes > EMAIL_SIZE_DANGER_BYTES
      ? 'danger'
      : safeBytes > EMAIL_SIZE_WARNING_BYTES
        ? 'warning'
        : 'safe';
  const summary =
    level === 'danger'
      ? 'High risk of Gmail clipping the message above 102 KB.'
      : level === 'warning'
        ? "Approaching Gmail's 102 KB clipping limit."
        : "Comfortably below Gmail's 102 KB clipping limit.";
  return {
    bytes: safeBytes,
    kbLabel: `${kb.toFixed(1)} KB`,
    limitKbLabel: `${limitKb.toFixed(0)} KB`,
    percent,
    level,
    summary,
  };
}

/** Extracts visible preheader text from the hidden inbox-snippet div, stripping bleed padding. */
export function extractPreheaderFromHtml(html: string): string | null {
  const match = html.match(/<div style="display:none;[^"]*">([\s\S]*?)<\/div>/i);
  if (!match?.[1]) return null;
  const cleaned = match[1]
    .replace(/(?:&#847;|&zwnj;|&nbsp;|&#8199;|&shy;|\u034f|\u200c|\u2007|\u00ad)+/gi, ' ')
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || null;
}

/** Evaluates non-blocking QA checks for subject length, preheader, plain text, and Gmail size. */
export function evaluateEmailPreviewQaWarnings(input: {
  readonly subject: string;
  readonly preheader: string | null;
  readonly htmlByteLength: number;
  readonly text: string;
}): readonly EmailPreviewQaWarning[] {
  const warnings: EmailPreviewQaWarning[] = [];
  if (input.subject.length > 65) {
    warnings.push({
      code: 'SUBJECT_TOO_LONG',
      severity: 'warning',
      message: `Subject is ${input.subject.length} characters (mobile inboxes truncate around 55–65 chars).`,
    });
  }
  if (!input.preheader) {
    warnings.push({
      code: 'MISSING_PREHEADER',
      severity: 'warning',
      message: 'No hidden inbox preheader snippet was detected.',
    });
  }
  if (input.htmlByteLength > EMAIL_SIZE_DANGER_BYTES) {
    warnings.push({
      code: 'GMAIL_CLIP_DANGER',
      severity: 'danger',
      message: `HTML size (${(input.htmlByteLength / 1024).toFixed(1)} KB) is dangerously close to Gmail's 102 KB clipping limit.`,
    });
  } else if (input.htmlByteLength > EMAIL_SIZE_WARNING_BYTES) {
    warnings.push({
      code: 'GMAIL_CLIP_WARNING',
      severity: 'warning',
      message: `HTML size (${(input.htmlByteLength / 1024).toFixed(1)} KB) is approaching Gmail's 102 KB clipping limit.`,
    });
  }
  if (!input.text.trim()) {
    warnings.push({
      code: 'MISSING_PLAIN_TEXT',
      severity: 'warning',
      message: 'Plain-text fallback is empty.',
    });
  }
  return warnings;
}
