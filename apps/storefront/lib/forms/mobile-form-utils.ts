/**
 * Pure utilities for mobile form ergonomics, forgiving input normalization,
 * visualViewport keyboard detection, and calm scroll-to-first-error recovery.
 */

export const KEYBOARD_OPEN_THRESHOLD_PX = 120;

const BENGALI_DIGITS = '০১২৩৪৫৬৭৮৯';
const BD_MOBILE_PATTERN = /^(?:\+?880|0)1[3-9]\d{8}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

/** Converts Bengali numerals (০-৯) to ASCII digits (0-9). */
export function normalizeDigitsToAscii(raw: string): string {
  return raw.replace(/[০-৯]/g, (digit) => String(BENGALI_DIGITS.indexOf(digit)));
}

/** Strips formatting separators and converts Bengali digits for validation. */
export function normalizeBdMobileInput(raw: string): string {
  return normalizeDigitsToAscii(raw).replace(/[\s\-().]/g, '').trim();
}

/** Validates a Bangladesh mobile number in local (01XXXXXXXXX) or +880 format. */
export function isValidBdMobile(raw: string): boolean {
  const normalized = normalizeBdMobileInput(raw);
  return BD_MOBILE_PATTERN.test(normalized);
}

/**
 * Normalizes a pasted/entered valid Bangladesh mobile number into local
 * 11-digit format (`01712345678`) on blur without altering invalid/partial input.
 */
export function canonicalizeBdMobileForDisplay(raw: string): string {
  const normalized = normalizeBdMobileInput(raw);
  if (!BD_MOBILE_PATTERN.test(normalized)) return raw.trim();
  if (normalized.startsWith('+880')) return `0${normalized.slice(4)}`;
  if (normalized.startsWith('880')) return `0${normalized.slice(3)}`;
  return normalized;
}

/**
 * Normalizes a Bangladesh mobile number for comparison (`+8801XXXXXXXXX`).
 */
export function canonicalizeBdMobileE164(raw: string): string {
  const compact = normalizeBdMobileInput(raw);
  if (/^01\d{9}$/.test(compact)) return `+880${compact.slice(1)}`;
  if (/^8801\d{9}$/.test(compact)) return `+${compact}`;
  return compact;
}

export type BdOperator = 'Grameenphone' | 'Robi' | 'Banglalink' | 'Airtel' | 'Teletalk';

const BD_OPERATOR_SHORT: Record<BdOperator, string> = {
  Grameenphone: 'GP',
  Robi: 'Robi',
  Banglalink: 'BL',
  Airtel: 'Airtel',
  Teletalk: 'TT',
};

/**
 * Extracts up to 10 national digits (starting with `1[3-9]`, without `+880` or leading `0`)
 * from any pasted or typed Bangladesh mobile input, including Bangla numerals (`০-৯`).
 */
export function extractBdNationalDigits(raw: string): string {
  let digits = normalizeDigitsToAscii(raw).replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('8801')) {
    digits = digits.slice(3);
  } else if (digits.startsWith('880')) {
    digits = digits.slice(3);
  }
  if (digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits.slice(0, 10);
}

/**
 * Formats national Bangladesh mobile digits calmly as `1712-345678` (no leading `0`).
 * Leaves partial inputs readable without mangling editing.
 */
export function formatBdNationalMobile(raw: string): string {
  const digits = extractBdNationalDigits(raw);
  if (digits.length <= 4) return digits;
  return `${digits.slice(0, 4)}-${digits.slice(4)}`;
}

/**
 * Detects the Bangladesh mobile carrier from prefix (`017`/`013`, `018`, `019`/`014`, `016`, `015`).
 * Note: reflects original assigned prefixes (MNP numbers may have ported carriers).
 */
export function detectBdOperator(raw: string): { name: BdOperator; shortLabel: string } | null {
  const digits = extractBdNationalDigits(raw);
  if (digits.length < 2 || digits[0] !== '1') return null;
  const second = digits[1];
  let name: BdOperator | null = null;
  if (second === '7' || second === '3') name = 'Grameenphone';
  else if (second === '8') name = 'Robi';
  else if (second === '9' || second === '4') name = 'Banglalink';
  else if (second === '6') name = 'Airtel';
  else if (second === '5') name = 'Teletalk';
  return name ? { name, shortLabel: BD_OPERATOR_SHORT[name] } : null;
}

/** Converts 10 national digits (`1712345678`) to canonical 11-digit local (`01712345678`). */
export function bdNationalToLocal(raw: string): string {
  const digits = extractBdNationalDigits(raw);
  if (!digits) return '';
  return digits.startsWith('0') ? digits : `0${digits}`;
}

/** Trims accidental leading/trailing whitespace from email input. */
export function normalizeEmailInput(raw: string): string {
  return raw.trim();
}

/** Validates an optional email field (empty string is valid). */
export function isValidOptionalEmail(raw: string): boolean {
  const trimmed = normalizeEmailInput(raw);
  if (!trimmed) return true;
  return EMAIL_PATTERN.test(trimmed);
}

/** Validates a required email address. */
export function isValidEmail(raw: string): boolean {
  const trimmed = normalizeEmailInput(raw);
  return Boolean(trimmed) && EMAIL_PATTERN.test(trimmed);
}

const EMAIL_DOMAIN_CORRECTIONS: Readonly<Record<string, string>> = {
  'gmial.com': 'gmail.com',
  'gmal.com': 'gmail.com',
  'gamil.com': 'gmail.com',
  'gnail.com': 'gmail.com',
  'gmail.con': 'gmail.com',
  'gmail.co': 'gmail.com',
  'gmail.cm': 'gmail.com',
  'gmai.com': 'gmail.com',
  'yaho.com': 'yahoo.com',
  'yahooo.com': 'yahoo.com',
  'yahoo.con': 'yahoo.com',
  'yhoo.com': 'yahoo.com',
  'hotmial.com': 'hotmail.com',
  'hotmal.com': 'hotmail.com',
  'hotmail.con': 'hotmail.com',
  'outlok.com': 'outlook.com',
  'outllok.com': 'outlook.com',
  'outlook.con': 'outlook.com',
  'iclod.com': 'icloud.com',
  'icoud.com': 'icloud.com',
  'icloud.con': 'icloud.com',
};

/**
 * Suggests a high-confidence typo correction for common email domains
 * (e.g., `name@gmial.com` -> `name@gmail.com`), or `null` if none applies.
 */
export function suggestEmailCorrection(raw: string): string | null {
  const trimmed = normalizeEmailInput(raw);
  const atIndex = trimmed.lastIndexOf('@');
  if (atIndex <= 0 || atIndex === trimmed.length - 1) return null;
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1).toLowerCase();
  const correctedDomain = EMAIL_DOMAIN_CORRECTIONS[domain];
  if (!correctedDomain) return null;
  return `${local}@${correctedDomain}`;
}

export type PasswordStrengthResult = {
  readonly score: 0 | 1 | 2 | 3 | 4;
  readonly label: 'Empty' | 'Weak' | 'Fair' | 'Good' | 'Strong';
  readonly checks: {
    readonly minLength: boolean;
    readonly hasLower: boolean;
    readonly hasUpper: boolean;
    readonly hasNumber: boolean;
    readonly hasSymbol: boolean;
  };
};

/** Evaluates password strength calmly against length and character variety. */
export function evaluatePasswordStrength(password: string, minLength = 12): PasswordStrengthResult {
  const checks = {
    minLength: password.length >= minLength,
    hasLower: /[a-z]/.test(password),
    hasUpper: /[A-Z]/.test(password),
    hasNumber: /\d/.test(password),
    hasSymbol: /[^A-Za-z0-9]/.test(password),
  };

  if (!password) {
    return { score: 0, label: 'Empty', checks };
  }

  let points = 0;
  if (password.length >= 8) points += 1;
  if (checks.minLength) points += 1;
  if (checks.hasLower && checks.hasUpper) points += 1;
  if (checks.hasNumber) points += 1;
  if (checks.hasSymbol) points += 1;

  if (!checks.minLength) {
    return {
      score: Math.min(2, Math.max(1, points >= 3 ? 2 : 1)) as 1 | 2,
      label: points >= 3 ? 'Fair' : 'Weak',
      checks,
    };
  }

  if (points >= 5) return { score: 4, label: 'Strong', checks };
  if (points >= 4) return { score: 3, label: 'Good', checks };
  return { score: 2, label: 'Fair', checks };
}

/**
 * Normalizes coupon/promo codes by trimming whitespace and uppercasing.
 * When `allowMultiple` is false, stray internal spaces are collapsed.
 */
export function normalizePromoCodeInput(raw: string, options?: { allowMultiple?: boolean }): string {
  const trimmed = raw.trim().toUpperCase();
  if (options?.allowMultiple) {
    return trimmed
      .split(/[,\n]/)
      .map((part) => part.replace(/\s+/g, '').trim())
      .filter(Boolean)
      .join(', ');
  }
  return trimmed.replace(/\s+/g, '');
}

export type KeyboardViewportMetrics = {
  readonly layoutHeight: number;
  readonly visualHeight: number;
  readonly offsetTop?: number;
  readonly scale?: number;
  readonly thresholdPx?: number;
};

export type KeyboardViewportState = {
  readonly open: boolean;
  /** Visible occlusion height in px at the bottom of the layout viewport. */
  readonly height: number;
};

/**
 * Computes whether a mobile soft keyboard is likely open from viewport geometry.
 * Safely ignores pinch-zoom (`scale !== 1`) so accessibility zoom never hides chrome.
 */
export function computeKeyboardViewportState({
  layoutHeight,
  visualHeight,
  offsetTop = 0,
  scale = 1,
  thresholdPx = KEYBOARD_OPEN_THRESHOLD_PX,
}: KeyboardViewportMetrics): KeyboardViewportState {
  if (!Number.isFinite(layoutHeight) || !Number.isFinite(visualHeight) || layoutHeight <= 0) {
    return { open: false, height: 0 };
  }
  if (Math.abs(scale - 1) > 0.01) {
    return { open: false, height: 0 };
  }
  const bottomOcclusion = Math.max(0, Math.round(layoutHeight - visualHeight - Math.max(0, offsetTop)));
  const rawShrink = Math.max(0, Math.round(layoutHeight - visualHeight));
  const open = rawShrink > thresholdPx;
  return { open, height: open ? bottomOcclusion : 0 };
}

/** Returns true when the element accepts text entry via soft keyboard. */
export function isEditableTextElement(element: EventTarget | null): element is HTMLElement {
  if (!(element instanceof HTMLElement)) return false;
  const tag = element.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (element as HTMLInputElement).type.toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return element.isContentEditable;
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Smoothly brings the first invalid control into comfortable view (respecting CSS
 * scroll-margin and prefers-reduced-motion) and focuses it without a double-scroll.
 */
export function scrollToFirstInvalidField(
  targets: readonly (string | HTMLElement | null | undefined)[] | ParentNode,
  options?: {
    block?: ScrollLogicalPosition;
    focus?: boolean;
  },
): HTMLElement | null {
  let element: HTMLElement | null = null;

  if (Array.isArray(targets)) {
    for (const target of targets) {
      if (!target) continue;
      if (typeof target === 'string') {
        const candidate =
          document.getElementById(target) ?? document.querySelector<HTMLElement>(target);
        if (candidate && candidate.isConnected) {
          element = candidate;
          break;
        }
      } else if (target.isConnected) {
        element = target;
        break;
      }
    }
  } else if ('querySelector' in targets && typeof targets.querySelector === 'function') {
    element = targets.querySelector<HTMLElement>(
      '[aria-invalid="true"]:not([disabled]), input:invalid:not([disabled]), textarea:invalid:not([disabled]), select:invalid:not([disabled])',
    );
  }

  if (!element) return null;

  const behavior: ScrollBehavior = prefersReducedMotion() ? 'instant' : 'smooth';
  element.scrollIntoView({
    behavior,
    block: options?.block ?? 'center',
    inline: 'nearest',
  });

  if (options?.focus !== false) {
    try {
      element.focus({ preventScroll: true });
    } catch {
      element.focus();
    }
  }

  return element;
}

/**
 * Advances focus to the next element ID when the user presses Enter on a
 * single-line intermediate field, preventing premature form submission on mobile.
 */
export function advanceFocusOnEnter(
  event: React.KeyboardEvent<HTMLElement>,
  nextElementId: string,
): boolean {
  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return false;
  const next = document.getElementById(nextElementId);
  if (!next || !(next instanceof HTMLElement)) return false;
  event.preventDefault();
  next.focus({ preventScroll: true });
  next.scrollIntoView({
    behavior: prefersReducedMotion() ? 'instant' : 'smooth',
    block: 'center',
    inline: 'nearest',
  });
  return true;
}
