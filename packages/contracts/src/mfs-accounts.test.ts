import { describe, expect, it } from 'vitest';
import {
  buildMfsInstructions,
  defaultTransferActionForAccountType,
  getMfsGuide,
  isValidAccountActionPair,
} from './mfs-accounts.js';

describe('mfs-accounts shared rules', () => {
  it('maps every Bangladesh MFS account category to the right default customer action', () => {
    expect(defaultTransferActionForAccountType('PERSONAL')).toBe('SEND_MONEY');
    expect(defaultTransferActionForAccountType('PERSONAL_RETAIL_ACCOUNT')).toBe('MERCHANT_PAYMENT');
    expect(defaultTransferActionForAccountType('MERCHANT')).toBe('MERCHANT_PAYMENT');
    expect(defaultTransferActionForAccountType('AGENT')).toBe('CASH_OUT');
  });

  it('rejects invalid account/action combinations', () => {
    expect(isValidAccountActionPair('PERSONAL', 'CASH_OUT')).toBe(false);
    expect(isValidAccountActionPair('PERSONAL', 'SEND_MONEY')).toBe(true);
    expect(isValidAccountActionPair('MERCHANT', 'CASH_OUT')).toBe(false);
    expect(isValidAccountActionPair('MERCHANT', 'MERCHANT_PAYMENT')).toBe(true);
    expect(isValidAccountActionPair('MERCHANT', 'PAYMENT_QR')).toBe(true);
    expect(isValidAccountActionPair('AGENT', 'CASH_OUT')).toBe(true);
    expect(isValidAccountActionPair('AGENT', 'SEND_MONEY')).toBe(false);
  });

  it('returns bilingual EN/BN app and USSD guides for both bKash and Nagad', () => {
    const bkashPersonalBn = getMfsGuide('BKASH', 'PERSONAL', 'bn');
    expect(bkashPersonalBn.ussdCode).toBe('*247#');
    expect(bkashPersonalBn.actionLabel).toContain('সেন্ড মানি');
    expect(bkashPersonalBn.appSteps.length).toBeGreaterThanOrEqual(4);

    const nagadAgentEn = getMfsGuide('NAGAD', 'AGENT', 'en');
    expect(nagadAgentEn.ussdCode).toBe('*167#');
    expect(nagadAgentEn.actionLabel).toBe('Cash Out');
    expect(nagadAgentEn.ussdSteps.length).toBeGreaterThanOrEqual(4);

    const snapshot = buildMfsInstructions('NAGAD', 'MERCHANT', 'Maevelle');
    expect(snapshot).toContain('Nagad');
    expect(snapshot).toContain('Make Payment');
    expect(snapshot).toContain('Maevelle');
  });
});
