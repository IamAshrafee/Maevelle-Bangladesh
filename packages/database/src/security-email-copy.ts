import type { TransactionalEmailCopy } from './email-templates.js';

const copies = {
  'review-invitation': {
    subject: 'Share your Maevelle review',
    heading: 'Share your experience',
    message: 'We would love to hear what you think about your purchase.',
    cta: 'Write a review',
  },
  'review-response': {
    subject: 'Maevelle replied to your review',
    heading: 'A response to your review',
    message: 'We have replied to your review. You can see the response on the product page.',
    cta: 'View product',
  },
  'shopper-account-verification': {
    subject: 'Verify your Maevelle account',
    heading: 'Verify your Maevelle account',
    message: 'Confirm your email address to finish creating your account.',
    cta: 'Verify email',
  },
  'shopper-email-change-verification': {
    subject: 'Confirm your new Maevelle sign-in email',
    heading: 'Confirm your new Maevelle sign-in email',
    message: 'Confirm this email address to change how you sign in to Maevelle.',
    cta: 'Confirm email change',
  },
  'shopper-email-changed-notice': {
    subject: 'Your Maevelle sign-in email changed',
    heading: 'Your Maevelle sign-in email changed',
    message: 'Your sign-in email was changed.',
    cta: 'View account',
  },
  'shopper-password-reset': {
    subject: 'Reset your Maevelle password',
    heading: 'Reset your Maevelle password',
    message: 'Choose a new password for your Maevelle account.',
    cta: 'Reset password',
  },
  'staff-email-verification-code': {
    subject: 'Verify your Maevelle administrator email',
    heading: 'Verify your administrator email',
    message: 'Your Maevelle verification code is:',
    cta: 'Verify',
  },
  'staff-email-change-code': {
    subject: 'Confirm your new Maevelle administrator email',
    heading: 'Confirm your new administrator email',
    message: 'Your Maevelle verification code is:',
    cta: 'Confirm',
  },
  'staff-security-notice': {
    subject: 'Staff security notice',
    heading: 'Maevelle account security notice',
    message: 'Please review the account change below.',
    cta: 'View account',
  },
} satisfies Record<string, TransactionalEmailCopy>;

export type SecurityEmailKey = keyof typeof copies;
export function isSecurityEmailKey(key: string): key is SecurityEmailKey {
  return Object.hasOwn(copies, key);
}
export function securityEmailCopy(key: SecurityEmailKey): TransactionalEmailCopy {
  return { ...copies[key] };
}
