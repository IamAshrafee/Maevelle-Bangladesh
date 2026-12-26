/**
 * Plain-text email composition helpers paired with the HTML primitives so every
 * Maevelle email maintains a clean, scannable, well-spaced text alternative.
 */

import { formatEmailMoney, formatEmailQuantity } from './format.js';
import { sanitizeEmailHeaderValue, sanitizeEmailUrl, stripUnsafeControlChars } from './security.js';
import { EMAIL_LAYOUT } from './tokens.js';

const RULE_LIGHT = '----------------------------------------';

function cleanLine(value: string): string {
  return stripUnsafeControlChars(value).replace(/\r\n|\r/g, '\n').trim();
}

/** Joins non-empty plain-text blocks and collapses 3+ blank lines. */
export function cleanPlainText(parts: readonly (string | null | undefined | false)[]): string {
  return parts
    .filter((part): part is string => typeof part === 'string')
    .map((part) => cleanLine(part))
    .filter(Boolean)
    .join('\n\n')
    .replace(/\n{3,}/g, '\n\n');
}

export function textDivider(label?: string): string {
  if (!label) return RULE_LIGHT;
  return `-- ${sanitizeEmailHeaderValue(label)} --`;
}

export function textHeading(text: string): string {
  return cleanLine(text);
}

export function textSection(title: string, lines: readonly (string | null | undefined | false)[]): string {
  const body = lines
    .filter((line): line is string => typeof line === 'string')
    .map((line) => cleanLine(line))
    .filter(Boolean)
    .join('\n');
  if (!body) return '';
  return `${sanitizeEmailHeaderValue(title).toUpperCase()}\n${body}`;
}

export function textKeyValue(
  entries: readonly { readonly label: string; readonly value: string | null | undefined }[],
): string {
  return entries
    .filter((entry) => entry.value != null && entry.value.trim() !== '')
    .map((entry) => `${sanitizeEmailHeaderValue(entry.label)}: ${cleanLine(entry.value!)}`)
    .join('\n');
}

export function textButton(label: string, url: string | null | undefined): string {
  const safeLabel = sanitizeEmailHeaderValue(label);
  const safeUrl = sanitizeEmailUrl(url);
  if (!safeUrl) return safeLabel;
  return `${safeLabel}: ${safeUrl}`;
}

export function textCallout(title: string | undefined, body: string): string {
  const cleanBody = cleanLine(body);
  if (!title?.trim()) return cleanBody;
  return `${sanitizeEmailHeaderValue(title)}\n${cleanBody}`;
}

export function textCodeBlock(label: string, code: string, expiresNote?: string): string {
  return cleanPlainText([
    `${sanitizeEmailHeaderValue(label)}: ${sanitizeEmailHeaderValue(code)}`,
    expiresNote ? cleanLine(expiresNote) : null,
  ]);
}

export interface PlainTextOrderItem {
  readonly title: string;
  readonly variant?: string | null;
  readonly quantity: string | number;
  readonly amount: string | number;
}

export function textLineItemList(
  items: readonly PlainTextOrderItem[],
  currencyCode?: string | null,
): string {
  if (items.length === 0) return '';
  return items
    .map((item) => {
      const variant = item.variant?.trim() ? ` (${sanitizeEmailHeaderValue(item.variant)})` : '';
      const qty = formatEmailQuantity(item.quantity);
      const price = formatEmailMoney(item.amount, { currencyCode });
      return `- ${sanitizeEmailHeaderValue(item.title)}${variant} x ${qty}: ${price}`;
    })
    .join('\n');
}

export interface PlainTextTotalLine {
  readonly label: string;
  readonly amount: string | number;
  readonly currencyCode?: string | null;
  readonly negate?: boolean;
  readonly emphasis?: 'default' | 'total';
}

export function textTotals(rows: readonly PlainTextTotalLine[]): string {
  return rows
    .map((row) => {
      const money = formatEmailMoney(row.amount, {
        currencyCode: row.currencyCode,
        negate: row.negate,
      });
      const label =
        row.emphasis === 'total'
          ? sanitizeEmailHeaderValue(row.label).toUpperCase()
          : sanitizeEmailHeaderValue(row.label);
      return `${label}: ${money}`;
    })
    .join('\n');
}

export interface TextDocumentOptions {
  readonly environmentLabel?: string;
  readonly eyebrow?: string;
  readonly brandName?: string;
  readonly body: readonly (string | null | undefined | false)[];
  readonly footerNote?: string;
  readonly supportEmail?: string;
  readonly storefrontUrl?: string;
  readonly preferencesUrl?: string;
  readonly unsubscribeUrl?: string;
  readonly companyLegalName?: string;
}

/** Composes a consistent, scannable plain-text email matching the HTML shell. */
export function renderEmailText(options: TextDocumentOptions): string {
  const brand = sanitizeEmailHeaderValue(options.brandName ?? EMAIL_LAYOUT.brandName);
  const legalName = sanitizeEmailHeaderValue(
    options.companyLegalName ?? EMAIL_LAYOUT.companyLegalName,
  );
  const year = new Date().getUTCFullYear();
  const safeStorefront = sanitizeEmailUrl(options.storefrontUrl);
  const safePrefs = sanitizeEmailUrl(options.preferencesUrl);
  const safeUnsub = sanitizeEmailUrl(options.unsubscribeUrl);

  const envLine = options.environmentLabel?.trim()
    ? `[${sanitizeEmailHeaderValue(options.environmentLabel).toUpperCase()} EMAIL - Intended for testing only]`
    : null;
  const headerLine = options.eyebrow?.trim()
    ? `${brand} | ${sanitizeEmailHeaderValue(options.eyebrow).toUpperCase()}`
    : brand;

  const footerLines = [
    options.footerNote ? cleanLine(options.footerNote) : null,
    options.supportEmail?.trim()
      ? `Support: ${sanitizeEmailHeaderValue(options.supportEmail)}`
      : null,
    safeStorefront ? `Visit ${brand}: ${safeStorefront}` : null,
    safePrefs ? `Notification preferences: ${safePrefs}` : null,
    safeUnsub ? `Unsubscribe: ${safeUnsub}` : null,
    `© ${year} ${legalName}`,
  ];

  return cleanPlainText([
    envLine,
    headerLine,
    RULE_LIGHT,
    ...options.body,
    RULE_LIGHT,
    ...footerLines,
  ]);
}
