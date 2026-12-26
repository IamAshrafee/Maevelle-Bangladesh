const BANGLA_DIGITS: Readonly<Record<string, string>> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

const DRAFT_PREFIX = 'maevelle:chat-draft:v1:';
const SOUND_KEY = 'maevelle:chat-sound:v1';

/** Converts Bangla numerals and strips common formatting so phones validate cleanly. */
export function normalizeBanglaPhone(input: string): string {
  const ascii = input
    .trim()
    .replace(/[০-৯]/g, (digit) => BANGLA_DIGITS[digit] ?? digit)
    .replace(/[\s\-()]/g, '');
  if (ascii.startsWith('00')) return `+${ascii.slice(2)}`;
  return ascii;
}

function passesLuhn(digits: string): boolean {
  let sum = 0;
  let alternate = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = Number(digits[i]);
    if (alternate) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alternate = !alternate;
  }
  return sum % 10 === 0;
}

/**
 * Flags likely payment card numbers or explicit OTP/PIN disclosures before send.
 * Deliberately avoids blocking valid order numbers or phone numbers.
 */
export function detectSensitiveChatText(raw: string): string | null {
  const normalized = raw.replace(/[০-৯]/g, (digit) => BANGLA_DIGITS[digit] ?? digit);
  if (!normalized.trim()) return null;

  const cardCandidates = normalized.match(/(?:\d[ -]?){13,19}/g) ?? [];
  for (const candidate of cardCandidates) {
    const digits = candidate.replace(/[ -]/g, '');
    if (digits.length >= 13 && digits.length <= 19 && passesLuhn(digits)) {
      return 'For your safety, please do not share card numbers in chat.';
    }
  }

  if (
    /\b(?:otp|pin|cvv|cvc|password|passcode|bkash\s*pin|nagad\s*pin)\b\s*[:=\-#]?\s*\d{3,8}\b/i.test(
      normalized,
    ) ||
    /\bmy\s+(?:otp|pin|bkash\s*pin|nagad\s*pin|password)\s+is\b/i.test(normalized)
  ) {
    return 'Never share your OTP, bKash/Nagad PIN, or password in chat. Maevelle staff will never ask for it.';
  }

  return null;
}

export function loadChatDraft(conversationId: string | undefined): string {
  if (!conversationId || typeof window === 'undefined') return '';
  try {
    return window.sessionStorage.getItem(`${DRAFT_PREFIX}${conversationId}`) ?? '';
  } catch {
    return '';
  }
}

export function saveChatDraft(conversationId: string | undefined, text: string): void {
  if (!conversationId || typeof window === 'undefined') return;
  try {
    const key = `${DRAFT_PREFIX}${conversationId}`;
    if (text.trim()) window.sessionStorage.setItem(key, text.slice(0, 4000));
    else window.sessionStorage.removeItem(key);
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

export function clearAllChatDrafts(): void {
  if (typeof window === 'undefined') return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i);
      if (key && key.startsWith(DRAFT_PREFIX)) keys.push(key);
    }
    for (const key of keys) window.sessionStorage.removeItem(key);
  } catch {
    // Ignore storage access errors.
  }
}

export function readChatSoundEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SOUND_KEY) === '1';
  } catch {
    return false;
  }
}

const STARTER_LANG_KEY = 'maevelle:chat-starter-lang:v1';

export type ChatStarterLang = 'en' | 'bn';

export function readChatStarterLang(): ChatStarterLang {
  if (typeof window === 'undefined') return 'en';
  try {
    return window.localStorage.getItem(STARTER_LANG_KEY) === 'bn' ? 'bn' : 'en';
  } catch {
    return 'en';
  }
}

export function saveChatStarterLang(lang: ChatStarterLang): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STARTER_LANG_KEY, lang);
  } catch {
    // Ignore storage access errors.
  }
}

export function saveChatSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage access errors.
  }
}

/** Gentle two-tone Web Audio chime for incoming support replies (zero external audio asset). */
export function playSubtleChatChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    gain.connect(ctx.destination);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.09);
    osc.connect(gain);
    osc.start(now);
    osc.stop(now + 0.3);
    window.setTimeout(() => void ctx.close().catch(() => {}), 400);
  } catch {
    // Autoplay policies may block sound before user gesture; fail silently.
  }
}
