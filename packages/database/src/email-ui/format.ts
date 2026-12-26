/**
 * Storefront-aligned currency, quantity, and Bangladesh-timezone date/time
 * formatters for Maevelle emails.
 */

import { presentMoney, type MoneyPresentationMode } from '@maevelle/contracts';

export const DEFAULT_EMAIL_CURRENCY = 'BDT';
export const DEFAULT_EMAIL_TIMEZONE = 'Asia/Dhaka';

export interface FormatEmailMoneyOptions {
  readonly currencyCode?: string | null | undefined;
  readonly mode?: MoneyPresentationMode | undefined;
  /** When true, prefixes a Unicode minus sign for discounts (e.g. `৳−500`). */
  readonly negate?: boolean | undefined;
}

function normalizeAmountInput(amount: string | number | null | undefined): string | null {
  if (amount == null) return null;
  if (typeof amount === 'number') {
    if (!Number.isFinite(amount)) return null;
    // Avoid scientific notation for small/large finite numbers.
    const raw = amount.toString();
    if (/e/i.test(raw)) return amount.toFixed(2);
    return raw;
  }
  const trimmed = amount.trim().replaceAll(',', '');
  return trimmed || null;
}

function normalizeCurrencyCode(currencyCode: string | null | undefined): string {
  const candidate = currencyCode?.trim().toUpperCase();
  if (candidate && /^[A-Z]{3}$/.test(candidate)) return candidate;
  return DEFAULT_EMAIL_CURRENCY;
}

/**
 * Returns the full storefront-aligned money presentation object (`text`, `kind`,
 * `label`) powered directly by `@maevelle/contracts#presentMoney`.
 */
export function presentEmailMoney(
  amount: string | number | null | undefined,
  options: FormatEmailMoneyOptions = {},
) {
  let normalized = normalizeAmountInput(amount);
  if (normalized && options.negate) {
    normalized = normalized.startsWith('-') ? normalized.slice(1) : `-${normalized}`;
  }
  const currency = normalizeCurrencyCode(options.currencyCode);
  return presentMoney(normalized, {
    currency,
    mode: options.mode ?? 'RETAIL',
  });
}

/**
 * Formats a monetary value identically to the Maevelle storefront (e.g. `৳4,250`,
 * `৳749.5`, `৳749.9999`, `USD 42.5`).
 */
export function formatEmailMoney(
  amount: string | number | null | undefined,
  options: FormatEmailMoneyOptions = {},
): string {
  return presentEmailMoney(amount, options).text;
}

/**
 * Formats an item quantity cleanly without database trailing decimal zeros
 * (e.g. `"2.000000"` -> `"2"`, `"1.500"` -> `"1.5"`).
 */
export function formatEmailQuantity(value: string | number | null | undefined): string {
  if (value == null) return '0';
  const raw = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '0') : value.trim();
  const match = /^(-?\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) return raw || '0';
  const whole = BigInt(match[1]!).toString();
  const fraction = (match[2] ?? '').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}

export type EmailDateFormatStyle = 'datetime' | 'date' | 'time';

export interface FormatEmailDateTimeOptions {
  readonly timeZone?: string;
  readonly style?: EmailDateFormatStyle;
  /** Append short timezone label (e.g., `BST` / `GMT+6`). Defaults to true for `datetime`. */
  readonly includeTimeZone?: boolean;
}

function parseTimestamp(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const trimmed = value.trim();
  if (!trimmed) return null;

  // Normalize common PostgreSQL `timestamptz::text` output:
  // e.g. "2026-12-26 05:40:00.123+00" or "2026-12-26 11:40:00+06"
  let normalized = trimmed.replace(' ', 'T');
  // Expand "+00" / "-06" timezone offsets to ISO "+00:00" / "-06:00".
  normalized = normalized.replace(/([+-]\d{2})$/, '$1:00');
  // Convert bare "+0000" to "+00:00".
  normalized = normalized.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');

  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

function resolveTimeZone(timeZone: string | undefined): string {
  const candidate = timeZone?.trim() || DEFAULT_EMAIL_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: candidate }).format(new Date(0));
    return candidate;
  } catch {
    return DEFAULT_EMAIL_TIMEZONE;
  }
}

/**
 * Formats a `Date` or ISO/PostgreSQL timestamp string into a clean,
 * human-readable value in `Asia/Dhaka` (BST / UTC+6) by default.
 * Never returns raw database timestamp formats like `2026-12-26 05:40:00+00`.
 */
export function formatEmailDateTime(
  value: Date | string | null | undefined,
  options: FormatEmailDateTimeOptions = {},
): string {
  const date = parseTimestamp(value);
  if (!date) return 'Date unavailable';

  const timeZone = resolveTimeZone(options.timeZone);
  const style = options.style ?? 'datetime';
  const includeTimeZone = options.includeTimeZone ?? style === 'datetime';

  const datePart = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);

  if (style === 'date') return datePart;

  const timePart = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);

  const tzSuffix = includeTimeZone ? (timeZone === 'Asia/Dhaka' ? ' BST' : ` ${timeZone}`) : '';

  if (style === 'time') return `${timePart}${tzSuffix}`;
  return `${datePart}, ${timePart}${tzSuffix}`;
}
