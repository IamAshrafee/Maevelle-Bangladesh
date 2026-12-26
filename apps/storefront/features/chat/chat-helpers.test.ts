import { describe, expect, it } from 'vitest';
import { detectSensitiveChatText, normalizeBanglaPhone } from './chat-helpers';

describe('chat helpers', () => {
  it('normalizes Bangla numerals, spaces, dashes, and 00 prefix in phone numbers', () => {
    expect(normalizeBanglaPhone('০১৭১২-৩৪৫৬৭৮')).toBe('01712345678');
    expect(normalizeBanglaPhone(' +880 1712 345 678 ')).toBe('+8801712345678');
    expect(normalizeBanglaPhone('008801712345678')).toBe('+8801712345678');
  });

  it('warns on explicit OTP/PIN disclosures and valid Luhn card numbers without flagging order IDs or phones', () => {
    expect(detectSensitiveChatText('my otp is 482910')).toMatch(/OTP/i);
    expect(detectSensitiveChatText('bKash pin: ১২৩৪')).toMatch(/OTP|PIN/i);
    expect(detectSensitiveChatText('card 4242 4242 4242 4242')).toMatch(/card/i);
    expect(detectSensitiveChatText('Hi, my order #MV-1042 phone 01712345678')).toBeNull();
    expect(detectSensitiveChatText('Do you have size M in teal?')).toBeNull();
  });
});
