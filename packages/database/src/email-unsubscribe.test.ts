import { describe, expect, it } from 'vitest';
import {
  buildEmailUnsubscribeUrl,
  createEmailUnsubscribeToken,
  emailCategoryTagForNotification,
  isUnsubscribableNotificationPolicy,
  renderUnsubscribePageHtml,
  verifyEmailUnsubscribeToken,
} from './email-unsubscribe.js';

const secret = 'test-unsubscribe-signing-secret-12345';
const orgId = '11111111-1111-4111-8111-111111111111';
const customerId = '22222222-2222-4222-8222-222222222222';

describe('RFC 8058 email unsubscribe tokens & policy eligibility', () => {
  it('round-trips a valid signed token and rejects tampered, expired, or wrong-secret tokens', () => {
    const issuedAt = 1_760_000_000;
    const token = createEmailUnsubscribeToken(
      {
        organizationId: orgId,
        customerId,
        notificationType: 'REVIEW_REQUEST',
        issuedAtSeconds: issuedAt,
      },
      secret,
    );

    expect(verifyEmailUnsubscribeToken(token, secret, { nowSeconds: issuedAt + 60 })).toEqual({
      organizationId: orgId,
      customerId,
      notificationType: 'REVIEW_REQUEST',
      channel: 'EMAIL',
      issuedAt,
    });

    // Tampered payload
    const [payload, sig] = token.split('.');
    const forgedPayload = Buffer.from(
      JSON.stringify({ v: 1, o: orgId, c: customerId, t: 'REVIEW_RESPONSE', ch: 'EMAIL', iat: issuedAt }),
      'utf8',
    ).toString('base64url');
    expect(verifyEmailUnsubscribeToken(`${forgedPayload}.${sig}`, secret, { nowSeconds: issuedAt })).toBeNull();
    // Tampered signature
    expect(verifyEmailUnsubscribeToken(`${payload}.AAAA`, secret, { nowSeconds: issuedAt })).toBeNull();
    // Wrong secret
    expect(verifyEmailUnsubscribeToken(token, 'other-secret', { nowSeconds: issuedAt })).toBeNull();
    // Expired (> 180 days)
    expect(
      verifyEmailUnsubscribeToken(token, secret, { nowSeconds: issuedAt + 181 * 24 * 60 * 60 }),
    ).toBeNull();
    // Far future issuedAt
    expect(verifyEmailUnsubscribeToken(token, secret, { nowSeconds: issuedAt - 600 })).toBeNull();
  });

  it('builds HTTPS-only unsubscribe URLs', () => {
    const token = 'abc.def';
    expect(buildEmailUnsubscribeUrl('http://localhost:3002', token)).toBeNull();
    expect(buildEmailUnsubscribeUrl('https://api.maevelle.bd', token)).toBe(
      'https://api.maevelle.bd/public/email/unsubscribe?token=abc.def',
    );
  });

  it('restricts unsubscribe headers strictly to optional/marketing customer emails', () => {
    expect(
      isUnsubscribableNotificationPolicy({
        notificationType: 'REVIEW_REQUEST',
        deliveryRequirement: 'OPTIONAL',
        category: 'TRANSACTIONAL',
      }),
    ).toBe(true);
    expect(
      isUnsubscribableNotificationPolicy({
        notificationType: 'REVIEW_RESPONSE',
        deliveryRequirement: 'OPTIONAL',
        category: 'TRANSACTIONAL',
      }),
    ).toBe(true);
    expect(
      isUnsubscribableNotificationPolicy({
        notificationType: 'ORDER_CONFIRMED',
        deliveryRequirement: 'REQUIRED_OPERATIONAL',
        category: 'TRANSACTIONAL',
      }),
    ).toBe(false);
    expect(
      isUnsubscribableNotificationPolicy({
        notificationType: 'SHOPPER_PASSWORD_RESET',
        deliveryRequirement: 'OPTIONAL',
        category: 'SECURITY',
      }),
    ).toBe(false);
    expect(
      isUnsubscribableNotificationPolicy({
        notificationType: 'IAM_PASSWORD_CHANGED',
        deliveryRequirement: 'OPTIONAL',
        category: 'SECURITY',
      }),
    ).toBe(false);
  });

  it('maps accurate Resend category tags by notification family', () => {
    expect(emailCategoryTagForNotification({ notificationType: 'REVIEW_REQUEST' })).toBe('review');
    expect(emailCategoryTagForNotification({ notificationType: 'REVIEW_RESPONSE' })).toBe('review');
    expect(emailCategoryTagForNotification({ notificationType: 'IAM_TEAM_INVITATION' })).toBe('team_invitation');
    expect(emailCategoryTagForNotification({ notificationType: 'SHOPPER_PASSWORD_RESET' })).toBe('security');
    expect(emailCategoryTagForNotification({ notificationType: 'ORDER_CONFIRMED' })).toBe('transactional');
    expect(emailCategoryTagForNotification({ notificationType: 'PROMO_DROP', category: 'MARKETING' })).toBe('marketing');
  });

  it('renders a scanner-safe luxury confirmation HTML page with zero scripts', () => {
    const confirm = renderUnsubscribePageHtml({
      state: 'confirm',
      notificationType: 'REVIEW_REQUEST',
      actionUrl: 'https://api.maevelle.bd/public/email/unsubscribe?token=abc',
      supportEmail: 'support@maevelle.bd',
      storefrontUrl: 'https://maevelle.bd',
    });
    expect(confirm).toContain('<form method="POST"');
    expect(confirm).toContain('name="List-Unsubscribe" value="One-Click"');
    expect(confirm).toContain('review invitations');
    expect(confirm).not.toContain('<script');

    const done = renderUnsubscribePageHtml({
      state: 'unsubscribed',
      notificationType: 'REVIEW_RESPONSE',
      storefrontUrl: 'https://maevelle.bd',
    });
    expect(done).toContain('You are unsubscribed');
    expect(done).toContain('https://maevelle.bd');
  });
});
