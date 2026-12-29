const BANGLA_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const;

/** Converts Bangla numerals (০–৯) to ASCII digits (0–9). */
export function normalizeBanglaDigits(value: string): string {
  let out = value;
  for (let i = 0; i < BANGLA_DIGITS.length; i++) {
    out = out.replaceAll(BANGLA_DIGITS[i]!, String(i));
  }
  return out;
}

/** Strips invalid characters from a Bangladesh phone input while converting Bangla numerals. */
export function cleanBdPhoneInput(value: string): string {
  return normalizeBanglaDigits(value).replace(/[^\d+()\s-]/g, '');
}

/**
 * Lightweight client/server pre-check for Bangladesh or E.164 mobile numbers.
 * Authoritative validation still runs through libphonenumber-js on the server.
 */
export function isLikelyValidBdPhone(value: string): boolean {
  const digits = normalizeBanglaDigits(value).replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('01')) return true;
  if (digits.length === 13 && digits.startsWith('8801')) return true;
  if (digits.length >= 10 && digits.length <= 15 && value.trim().startsWith('+')) return true;
  return false;
}

/**
 * Strict decimal input sanitizer that converts Bangla digits, keeps at most one
 * decimal point, and caps fractional digits (default 4, matching DB numeric(20,4)).
 */
export function sanitizeDecimalInput(value: string, maxScale = 4): string {
  const ascii = normalizeBanglaDigits(value).replace(/[^\d.]/g, '');
  const dotIndex = ascii.indexOf('.');
  if (dotIndex === -1) return ascii;
  const whole = ascii.slice(0, dotIndex);
  const fraction = ascii
    .slice(dotIndex + 1)
    .replaceAll('.', '')
    .slice(0, Math.max(0, maxScale));
  return `${whole}.${fraction}`;
}

/** Strict non-empty non-negative decimal validator (rejects "", "10.", ".5", "10.5.2"). */
export function isValidNonNegativeDecimal(value: string, maxScale = 4): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  const pattern = new RegExp(`^\\d+(?:\\.\\d{1,${Math.max(1, maxScale)}})?$`);
  return pattern.test(trimmed);
}
