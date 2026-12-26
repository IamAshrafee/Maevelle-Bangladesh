/**
 * Security, escaping, and URL/header sanitization invariants for the Maevelle
 * Email UI Kit. Untrusted strings are ALWAYS escaped by default; trusted
 * pre-rendered email fragments are branded as {@link SafeHtml} so composition
 * never double-escapes or accidentally interpolates raw user input.
 */

const SAFE_HTML_BRAND = Symbol('maevelle.email.safeHtml');

export interface SafeHtml {
  readonly [SAFE_HTML_BRAND]: true;
  readonly html: string;
}

export type EmailContent = string | SafeHtml;

/** Returns true if a character code is an unsafe ASCII control char (excludes `\t`, `\n`, `\r`). */
function isUnsafeControlCode(code: number): boolean {
  return (
    (code >= 0 && code <= 8) ||
    code === 11 ||
    code === 12 ||
    (code >= 14 && code <= 31) ||
    code === 127
  );
}

/** Returns true if a character code is any ASCII control char (0–31 or 127). */
function isAnyControlCode(code: number): boolean {
  return (code >= 0 && code <= 31) || code === 127;
}

function hasAnyControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    if (isAnyControlCode(value.charCodeAt(i))) return true;
  }
  return false;
}

/** Canonical HTML escaping for text nodes and quoted attribute values. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** Escapes text and preserves explicit line breaks as `<br>`. */
export function escapeHtmlWithLineBreaks(value: string): string {
  return escapeHtml(stripUnsafeControlChars(value)).replace(/\r\n|\r|\n/g, '<br>');
}

/** Strips non-printing ASCII control characters while preserving `\t`, `\n`, `\r`. */
export function stripUnsafeControlChars(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (!isUnsafeControlCode(code)) out += value[i]!;
  }
  return out;
}

/** Sanitizes values that may end up in headers, subjects, or single-line labels. */
export function sanitizeEmailHeaderValue(value: string): string {
  let out = '';
  let previousWasSpace = false;
  for (let i = 0; i < value.length; i += 1) {
    if (isAnyControlCode(value.charCodeAt(i))) {
      if (!previousWasSpace) {
        out += ' ';
        previousWasSpace = true;
      }
    } else {
      out += value[i]!;
      previousWasSpace = false;
    }
  }
  return out.trim();
}

/** Marks an already-escaped, trusted HTML fragment produced by kit primitives. */
export function safeHtml(trustedMarkup: string): SafeHtml {
  return { [SAFE_HTML_BRAND]: true, html: trustedMarkup };
}

export function isSafeHtml(value: unknown): value is SafeHtml {
  return (
    typeof value === 'object' &&
    value !== null &&
    SAFE_HTML_BRAND in value &&
    (value as Record<symbol, unknown>)[SAFE_HTML_BRAND] === true &&
    typeof (value as SafeHtml).html === 'string'
  );
}

/** Converts untrusted text or an existing SafeHtml fragment into SafeHtml. */
export function toSafeHtml(value: EmailContent): SafeHtml {
  if (isSafeHtml(value)) return value;
  return safeHtml(escapeHtml(stripUnsafeControlChars(value)));
}

/** Converts untrusted text (preserving newlines as `<br>`) or SafeHtml into SafeHtml. */
export function toSafeHtmlParagraph(value: EmailContent): SafeHtml {
  if (isSafeHtml(value)) return value;
  return safeHtml(escapeHtmlWithLineBreaks(value));
}

/** Joins SafeHtml fragments without double-escaping. */
export function joinSafeHtml(fragments: readonly (SafeHtml | null | undefined | false)[], separator = ''): SafeHtml {
  return safeHtml(
    fragments
      .filter((fragment): fragment is SafeHtml => Boolean(fragment))
      .map((fragment) => fragment.html)
      .join(separator),
  );
}

export interface SanitizeUrlOptions {
  /** Allow `http://` links (enabled by default for local dev storefront URLs). */
  readonly allowHttp?: boolean;
  /** Allow `mailto:` links. Defaults to true. */
  readonly allowMailto?: boolean;
  /** Allow `tel:` links. Defaults to false. */
  readonly allowTel?: boolean;
}

/**
 * Validates and normalizes an email href/src URL against an explicit protocol
 * allowlist. Returns `null` when the input is unsafe or malformed.
 */
export function sanitizeEmailUrl(
  rawUrl: string | null | undefined,
  options: SanitizeUrlOptions = {},
): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (hasAnyControlChar(trimmed)) return null;
  if (trimmed.startsWith('//')) return null;

  const allowHttp = options.allowHttp ?? true;
  const allowMailto = options.allowMailto ?? true;
  const allowTel = options.allowTel ?? false;

  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.toLowerCase();
    if (protocol === 'https:') return parsed.toString();
    if (protocol === 'http:' && allowHttp) return parsed.toString();
    if (protocol === 'mailto:' && allowMailto) {
      const address = parsed.pathname.trim();
      if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address)) return null;
      return `mailto:${address}`;
    }
    if (protocol === 'tel:' && allowTel) {
      const phone = parsed.pathname.replaceAll(/[^0-9+]/g, '');
      if (!phone) return null;
      return `tel:${phone}`;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Sanitizes an image URL for email `<img>` tags. Allows only `https://`
 * (or `http://` when explicitly enabled for local development).
 */
export function sanitizeEmailImageUrl(
  rawUrl: string | null | undefined,
  options: { readonly allowHttp?: boolean } = {},
): string | null {
  return sanitizeEmailUrl(rawUrl, {
    allowHttp: options.allowHttp ?? false,
    allowMailto: false,
    allowTel: false,
  });
}

/**
 * Sanitizes a bare email address for display and `mailto:` construction.
 */
export function sanitizeEmailAddress(rawAddress: string | null | undefined): string | null {
  if (typeof rawAddress !== 'string') return null;
  const trimmed = rawAddress.trim();
  if (!trimmed || hasAnyControlChar(trimmed) || /[<>]/.test(trimmed)) return null;
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(trimmed)) return null;
  return trimmed;
}
