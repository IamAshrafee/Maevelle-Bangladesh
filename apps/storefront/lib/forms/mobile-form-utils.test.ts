import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bdNationalToLocal,
  canonicalizeBdMobileE164,
  canonicalizeBdMobileForDisplay,
  computeKeyboardViewportState,
  detectBdOperator,
  evaluatePasswordStrength,
  extractBdNationalDigits,
  formatBdNationalMobile,
  isEditableTextElement,
  isValidBdMobile,
  isValidEmail,
  isValidOptionalEmail,
  KEYBOARD_OPEN_THRESHOLD_PX,
  normalizeBdMobileInput,
  normalizeDigitsToAscii,
  normalizeEmailInput,
  normalizePromoCodeInput,
  scrollToFirstInvalidField,
  suggestEmailCorrection,
} from './mobile-form-utils';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('mobile-form-utils', () => {
  describe('Bangladesh mobile & digit normalization', () => {
    it('converts Bengali digits to ASCII digits', () => {
      expect(normalizeDigitsToAscii('০১৭১২-৩৪৫৬৭৮')).toBe('01712-345678');
    });

    it('strips spaces, dashes, and parentheses safely', () => {
      expect(normalizeBdMobileInput(' +880 (1712)-345 678 ')).toBe('+8801712345678');
      expect(normalizeBdMobileInput('০১৭১২ ৩৪৫৬৭৮')).toBe('01712345678');
    });

    it('validates local, +880, 880, and Bengali digit mobile numbers', () => {
      expect(isValidBdMobile('01712345678')).toBe(true);
      expect(isValidBdMobile('+880 1712-345678')).toBe(true);
      expect(isValidBdMobile('8801812345678')).toBe(true);
      expect(isValidBdMobile('০১৯১২-৩৪৫৬৭৮')).toBe(true);
      expect(isValidBdMobile('01212345678')).toBe(false);
      expect(isValidBdMobile('0171234')).toBe(false);
      expect(isValidBdMobile('')).toBe(false);
    });

    it('canonicalizes valid pasted numbers for display without mangling partial input', () => {
      expect(canonicalizeBdMobileForDisplay('+880 1712-345678')).toBe('01712345678');
      expect(canonicalizeBdMobileForDisplay('8801812345678')).toBe('01812345678');
      expect(canonicalizeBdMobileForDisplay('০১৭১২-৩৪৫৬৭৮')).toBe('01712345678');
      expect(canonicalizeBdMobileForDisplay('01712')).toBe('01712');
    });

    it('canonicalizes to E.164 format for equality checks', () => {
      expect(canonicalizeBdMobileE164('01712-345678')).toBe('+8801712345678');
      expect(canonicalizeBdMobileE164('8801712345678')).toBe('+8801712345678');
      expect(canonicalizeBdMobileE164('+880 1712 345678')).toBe('+8801712345678');
    });

    it('extracts and formats national digits cleanly for +880 PhoneInput', () => {
      expect(extractBdNationalDigits('+880 1712-345678')).toBe('1712345678');
      expect(extractBdNationalDigits('01712345678')).toBe('1712345678');
      expect(extractBdNationalDigits('০১৮১২-৩৪৫৬৭৮')).toBe('1812345678');
      expect(extractBdNationalDigits('8801912345678')).toBe('1912345678');
      expect(formatBdNationalMobile('01712345678')).toBe('1712-345678');
      expect(formatBdNationalMobile('0171')).toBe('171');
      expect(bdNationalToLocal('1712-345678')).toBe('01712345678');
      expect(bdNationalToLocal('')).toBe('');
    });

    it('detects Bangladesh mobile operator prefixes', () => {
      expect(detectBdOperator('01712345678')?.shortLabel).toBe('GP');
      expect(detectBdOperator('01312345678')?.shortLabel).toBe('GP');
      expect(detectBdOperator('01812345678')?.shortLabel).toBe('Robi');
      expect(detectBdOperator('01912345678')?.shortLabel).toBe('BL');
      expect(detectBdOperator('01612345678')?.shortLabel).toBe('Airtel');
      expect(detectBdOperator('01512345678')?.shortLabel).toBe('TT');
      expect(detectBdOperator('01212345678')).toBeNull();
    });
  });

  describe('email, password & promo helpers', () => {
    it('validates required emails and suggests common domain typo fixes', () => {
      expect(isValidEmail('amina@example.com')).toBe(true);
      expect(isValidEmail('')).toBe(false);
      expect(suggestEmailCorrection('amina@gmial.com')).toBe('amina@gmail.com');
      expect(suggestEmailCorrection('amina@yaho.com')).toBe('amina@yahoo.com');
      expect(suggestEmailCorrection('amina@outlook.con')).toBe('amina@outlook.com');
      expect(suggestEmailCorrection('amina@gmail.com')).toBeNull();
    });

    it('evaluates password strength calmly with 12-character minimum', () => {
      expect(evaluatePasswordStrength('').score).toBe(0);
      expect(evaluatePasswordStrength('short').score).toBe(1);
      expect(evaluatePasswordStrength('alllowercase12').checks.minLength).toBe(true);
      expect(evaluatePasswordStrength('Maevelle2026!Secure').score).toBe(4);
      expect(evaluatePasswordStrength('Maevelle2026!Secure').label).toBe('Strong');
    });
    it('trims stray whitespace on emails and validates optionally', () => {
      expect(normalizeEmailInput('  shopper@maevelle.bd  ')).toBe('shopper@maevelle.bd');
      expect(isValidOptionalEmail('')).toBe(true);
      expect(isValidOptionalEmail('   ')).toBe(true);
      expect(isValidOptionalEmail('  amina@example.com ')).toBe(true);
      expect(isValidOptionalEmail('not-an-email')).toBe(false);
    });

    it('normalizes single and comma-separated promo codes', () => {
      expect(normalizePromoCodeInput('  eid 10  ')).toBe('EID10');
      expect(normalizePromoCodeInput('save10, welcome 5\n eid20 ', { allowMultiple: true })).toBe(
        'SAVE10, WELCOME5, EID20',
      );
    });
  });

  describe('computeKeyboardViewportState', () => {
    it('detects soft keyboard open when visual viewport shrinks past threshold', () => {
      expect(
        computeKeyboardViewportState({
          layoutHeight: 844,
          visualHeight: 500,
          offsetTop: 0,
          scale: 1,
        }),
      ).toEqual({ open: true, height: 344 });
    });

    it('stays closed for small browser URL bar changes below threshold', () => {
      expect(
        computeKeyboardViewportState({
          layoutHeight: 844,
          visualHeight: 844 - KEYBOARD_OPEN_THRESHOLD_PX,
          scale: 1,
        }),
      ).toEqual({ open: false, height: 0 });
    });

    it('ignores pinch-zoom so accessibility zoom never hides navigation', () => {
      expect(
        computeKeyboardViewportState({
          layoutHeight: 844,
          visualHeight: 422,
          scale: 2,
        }),
      ).toEqual({ open: false, height: 0 });
    });

    it('accounts for visualViewport offsetTop on iOS Safari', () => {
      expect(
        computeKeyboardViewportState({
          layoutHeight: 844,
          visualHeight: 500,
          offsetTop: 44,
          scale: 1,
        }),
      ).toEqual({ open: true, height: 300 });
    });
  });

  describe('isEditableTextElement', () => {
    it('distinguishes editable inputs from buttons, radios, and checkboxes', () => {
      class FakeHTMLElement {
        tagName: string;
        type: string;
        isContentEditable: boolean;
        constructor(tagName: string, type = 'text', isContentEditable = false) {
          this.tagName = tagName;
          this.type = type;
          this.isContentEditable = isContentEditable;
        }
      }
      vi.stubGlobal('HTMLElement', FakeHTMLElement);

      const el = (tagName: string, type = 'text', isContentEditable = false) =>
        new FakeHTMLElement(tagName, type, isContentEditable) as unknown as EventTarget;

      expect(isEditableTextElement(el('INPUT', 'text'))).toBe(true);
      expect(isEditableTextElement(el('INPUT', 'tel'))).toBe(true);
      expect(isEditableTextElement(el('INPUT', 'email'))).toBe(true);
      expect(isEditableTextElement(el('TEXTAREA'))).toBe(true);
      expect(isEditableTextElement(el('SELECT'))).toBe(true);
      expect(isEditableTextElement(el('DIV', '', true))).toBe(true);
      expect(isEditableTextElement(el('INPUT', 'radio'))).toBe(false);
      expect(isEditableTextElement(el('INPUT', 'checkbox'))).toBe(false);
      expect(isEditableTextElement(el('INPUT', 'submit'))).toBe(false);
      expect(isEditableTextElement(el('BUTTON'))).toBe(false);
      expect(isEditableTextElement(null)).toBe(false);
    });
  });

  describe('scrollToFirstInvalidField', () => {
    it('scrolls smoothly and focuses without double-scrolling', () => {
      const scrollIntoView = vi.fn();
      const focus = vi.fn();
      const target = { isConnected: true, scrollIntoView, focus } as unknown as HTMLElement;

      vi.stubGlobal('window', {
        matchMedia: () => ({ matches: false }),
      });
      vi.stubGlobal('document', {
        getElementById: (id: string) => (id === 'first-invalid' ? target : null),
        querySelector: () => null,
      });

      const found = scrollToFirstInvalidField([null, 'first-invalid', 'second-invalid']);
      expect(found).toBe(target);
      expect(scrollIntoView).toHaveBeenCalledWith({
        behavior: 'smooth',
        block: 'center',
        inline: 'nearest',
      });
      expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    });

    it('uses instant scroll when prefers-reduced-motion is enabled', () => {
      const scrollIntoView = vi.fn();
      const focus = vi.fn();
      const target = { isConnected: true, scrollIntoView, focus } as unknown as HTMLElement;

      vi.stubGlobal('window', {
        matchMedia: () => ({ matches: true }),
      });
      vi.stubGlobal('document', {
        getElementById: () => target,
        querySelector: () => null,
      });

      scrollToFirstInvalidField(['field-a']);
      expect(scrollIntoView).toHaveBeenCalledWith({
        behavior: 'instant',
        block: 'center',
        inline: 'nearest',
      });
      expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    });
  });
});
