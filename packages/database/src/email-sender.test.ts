import { describe, expect, it } from 'vitest';
import { emailIdentityForNotification } from './email-sender.js';
import { SETTING_DEFINITIONS } from './settings.js';

describe('email sender identities', () => {
  it.each([
    ['SHOPPER_PASSWORD_RESET', 'accounts'],
    ['SHOPPER_EMAIL_CHANGE_VERIFICATION', 'accounts'],
    ['IAM_EMAIL_VERIFICATION_CODE', 'team'],
    ['IAM_PASSWORD_CHANGED', 'team'],
    ['MESSAGING_UNREAD_REPLY', 'support'],
    ['REVIEW_REQUEST', 'support'],
    ['ORDER_PLACED', 'orders'],
    ['REFUND_COMPLETED', 'orders'],
  ])('maps %s to %s', (type, identity) => {
    expect(emailIdentityForNotification(type)).toBe(identity);
  });

  it('validates each sender and blocks header injection', () => {
    const definition = SETTING_DEFINITIONS['email.senderIdentities']!;
    const valid = { accounts: { fromName: 'Maevelle Accounts', fromAddress: 'accounts@example.com', replyTo: 'help@example.com' } };
    expect(definition.validate(valid).valid).toBe(true);
    expect(definition.validate({ accounts: { ...valid.accounts, fromName: 'Bad\nName' } }).valid).toBe(false);
    expect(definition.validate({ accounts: { ...valid.accounts, fromAddress: 'broken' } }).valid).toBe(false);
    expect(definition.validate({ unknown: valid.accounts }).valid).toBe(false);
  });
});
