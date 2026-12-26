import { describe, expect, it } from 'vitest';
import {
  listTransactionalEmailTemplates,
  renderTransactionalEmail,
} from './email-templates.js';
import { renderShopperAuthEmail } from './shopper-auth-email.js';
import { renderStaffVerificationEmail } from './staff-verification-email.js';
import { renderStaffSecurityNotice } from './staff-security-notice.js';
import { renderReviewInvitationEmail } from './review-invitation-email.js';
import { renderReviewResponseEmail } from './review-response-email.js';
import { renderTeamInvitationEmail } from './iam-invitations.js';

interface RenderedTemplateSample {
  readonly name: string;
  readonly html: string;
  readonly text: string;
}

function assertShellContract(sample: RenderedTemplateSample) {
  expect(sample.html.startsWith('<!DOCTYPE html>'), `${sample.name}: doctype`).toBe(true);
  expect(sample.html, `${sample.name}: lang`).toContain('<html lang="en"');
  expect(sample.html, `${sample.name}: viewport`).toContain('<meta name="viewport"');
  expect(sample.html, `${sample.name}: color-scheme`).toContain('<meta name="color-scheme" content="light dark">');
  expect(sample.html, `${sample.name}: dark media`).toContain('@media (prefers-color-scheme:dark)');
  expect(sample.html, `${sample.name}: ogsc`).toContain('[data-ogsc]');
  expect(sample.html, `${sample.name}: ogsb`).toContain('[data-ogsb]');
  expect(sample.html, `${sample.name}: preheader`).toContain('&#847;&zwnj;&nbsp;&#8199;&shy;');
  expect(sample.html, `${sample.name}: no <pre>`).not.toContain('<pre');
  expect(sample.html.toLowerCase(), `${sample.name}: no old plum`).not.toContain('#6d1f36');
  expect(sample.html.toLowerCase(), `${sample.name}: no old beige`).not.toContain('#f6f3ee');
  expect(sample.html.toLowerCase(), `${sample.name}: no bootstrap yellow`).not.toContain('#fff3cd');
  expect(sample.html, `${sample.name}: no raw Postgres timestamp`).not.toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\+\d{2}/);
  expect(sample.html, `${sample.name}: no raw BDT decimal`).not.toMatch(/\bBDT \d+\.\d{2}\b/);
  expect(Buffer.byteLength(sample.html, 'utf8'), `${sample.name}: size < 55KB`).toBeLessThan(55_000);
  expect(sample.text.trim().length, `${sample.name}: text non-empty`).toBeGreaterThan(20);
  expect(sample.text, `${sample.name}: text has no HTML tags`).not.toMatch(/<\/?(?:html|body|table|tr|td|div|span|p|a|h1|pre)\b/i);
}

describe('all Maevelle email templates unified contract', () => {
  it('upgrades all 7 order lifecycle templates with full financial breakdown and formatting', () => {
    const keys = listTransactionalEmailTemplates().map((t) => t.key);
    expect(keys).toHaveLength(7);

    for (const key of keys) {
      const rendered = renderTransactionalEmail(key, {
        customerName: 'Ayesha Rahman <xss>',
        orderNumber: 'MV-10248',
        currencyCode: 'BDT',
        subtotalAmount: '4250.00',
        discountAmount: '250.00',
        deliveryAmount: '80.00',
        taxAmount: '0.00',
        totalAmount: '4080.00',
        orderDate: '2026-12-26 05:40:00+00',
        paymentMethod: 'BKASH_MANUAL',
        deliveryRecipientName: 'Ayesha Rahman',
        deliveryAddress: 'House 12, Road 4, ধানমন্ডি, Dhaka 1205',
        deliveryPhone: '+8801711000001',
        courierName: 'Pathao',
        trackingNumber: 'PTH-88421',
        courierTrackingUrl: 'https://track.example.test/PTH-88421',
        refundNumber: 'RF-2026-00419',
        refundAmount: '4080.00',
        trackingUrl: 'https://maevelle.bd/orders/track?orderNumber=MV-10248',
        supportEmail: 'support@maevelle.bd',
        storefrontUrl: 'https://maevelle.bd',
        environmentLabel: 'TEST',
        items: [
          {
            title: 'Embroidered Silk Kurti <script>bad</script>',
            variant: 'Berry / M',
            quantity: '1.000000',
            unitPrice: '2850.00',
            amount: '2850.00',
            imageUrl: 'https://cdn.maevelle.bd/items/kurti.webp',
          },
          {
            title: 'Matching Organza Dupatta',
            variant: 'Berry',
            quantity: '1',
            unitPrice: '1400.00',
            amount: '1400.00',
          },
        ],
      });

      assertShellContract({ name: key, html: rendered.html, text: rendered.text });
      expect(rendered.html).toContain('৳4,080');
      expect(rendered.html).toContain('৳4,250');
      expect(rendered.html).toContain('৳−250');
      expect(rendered.html).toContain('৳80');
      expect(rendered.html).toContain('26 Dec 2026, 11:40 AM BST');
      expect(rendered.html).toContain('bKash');
      expect(rendered.html).toContain('ধানমন্ডি');
      expect(rendered.html).toContain('&lt;xss&gt;');
      expect(rendered.html).not.toContain('<script>');
      expect(rendered.text).toContain('MV-10248');
      expect(rendered.text).toContain('৳4,080');
      expect(rendered.text).toContain('https://maevelle.bd/orders/track?orderNumber=MV-10248');
      if (key === 'order-shipped') {
        expect(rendered.html).toContain('Courier tracking');
        expect(rendered.html).toContain('PTH-88421');
      }
      if (key === 'refund-completed') {
        expect(rendered.html).toContain('RF-2026-00419');
      }
    }
  });

  it('upgrades all 4 shopper auth & email-change templates and fixes expiry/support bugs', () => {
    const verifySecret = 'https://maevelle.bd/api/shopper-auth/verify?token=SECRET_VERIFY_TOKEN';
    const resetSecret = 'https://maevelle.bd/api/shopper-auth/reset?token=SECRET_RESET_TOKEN';
    const changeSecret = 'https://maevelle.bd/account/confirm-email?token=SECRET_CHANGE_TOKEN';

    const verifySnapshot = renderShopperAuthEmail('SHOPPER_ACCOUNT_VERIFICATION', undefined);
    const verifyLive = renderShopperAuthEmail('SHOPPER_ACCOUNT_VERIFICATION', verifySecret);
    const resetLive = renderShopperAuthEmail('SHOPPER_PASSWORD_RESET', resetSecret);
    const changeLive = renderShopperAuthEmail('SHOPPER_EMAIL_CHANGE_VERIFICATION', changeSecret);
    const changedNotice = renderShopperAuthEmail('SHOPPER_EMAIL_CHANGED_NOTICE', undefined, undefined, {
      supportEmail: 'support@maevelle.bd',
      storefrontUrl: 'https://maevelle.bd',
    });

    for (const [name, sample] of [
      ['shopper-verify-snapshot', verifySnapshot],
      ['shopper-verify-live', verifyLive],
      ['shopper-reset-live', resetLive],
      ['shopper-email-change-live', changeLive],
      ['shopper-email-changed-notice', changedNotice],
    ] as const) {
      assertShellContract({ name, html: sample.html, text: sample.text });
    }

    // Secret-free snapshot + truthful expiry windows
    expect(verifySnapshot.html).not.toContain('SECRET_VERIFY_TOKEN');
    expect(verifySnapshot.text).toContain('secure link omitted');
    expect(verifyLive.html).toContain(verifySecret);
    expect(verifyLive.text).toContain('If you did not request this email');
    expect(verifyLive.text).toContain('14 minutes');
    expect(resetLive.text).toContain('14 minutes');
    expect(changeLive.text).toContain('15 minutes');
    // Actionable support CTA on SHOPPER_EMAIL_CHANGED_NOTICE
    expect(changedNotice.html).toContain('mailto:support@maevelle.bd');
    expect(changedNotice.html).toContain('https://maevelle.bd/account');
    expect(changedNotice.text).toContain('support@maevelle.bd');
  });

  it('upgrades both staff verification code templates with redacted snapshots', () => {
    for (const type of ['IAM_EMAIL_VERIFICATION_CODE', 'IAM_EMAIL_CHANGE_CODE'] as const) {
      const snapshot = renderStaffVerificationEmail(type, undefined, undefined, '2026-12-26 05:40:00+00');
      const live = renderStaffVerificationEmail(type, '482913', undefined, '2026-12-26 05:40:00+00');
      assertShellContract({ name: `${type}-snapshot`, html: snapshot.html, text: snapshot.text });
      assertShellContract({ name: `${type}-live`, html: live.html, text: live.text });

      expect(snapshot.html).toContain('••••••');
      expect(snapshot.html).not.toContain('482913');
      expect(snapshot.text).not.toContain('482913');
      expect(live.html).toContain('482913');
      expect(live.html).toContain('26 Dec 2026, 11:40 AM BST');
      expect(live.text).toContain('If you did not request this code');
    }
  });

  it('upgrades staff security notice template with metadata and escaping', () => {
    const rendered = renderStaffSecurityNotice(
      'Password changed',
      'Your password was updated <script>alert(1)</script>.',
      undefined,
      { organizationName: 'Maevelle Bangladesh', occurredAt: '2026-12-26 05:40:00+00' },
    );
    assertShellContract({ name: 'staff-security-notice', html: rendered.html, text: rendered.text });
    expect(rendered.html).toContain('Maevelle Bangladesh');
    expect(rendered.html).toContain('26 Dec 2026, 11:40 AM BST');
    expect(rendered.html).not.toContain('<script>');
    expect(rendered.text).toContain('contact your organization owner');
  });

  it('upgrades review invitation & review response templates', () => {
    const inviteSnapshot = renderReviewInvitationEmail(undefined);
    const inviteLive = renderReviewInvitationEmail('https://maevelle.bd/reviews/submit?token=SECRET_REV');
    const response = renderReviewResponseEmail(
      'https://maevelle.bd/products/silk-kurti',
      undefined,
      {
        productTitle: 'Embroidered Silk Kurti',
        responseBody: 'Thank you for your kind words <b>Ayesha</b>!',
        supportEmail: 'support@maevelle.bd',
      },
    );

    assertShellContract({ name: 'review-invite-snapshot', html: inviteSnapshot.html, text: inviteSnapshot.text });
    assertShellContract({ name: 'review-invite-live', html: inviteLive.html, text: inviteLive.text });
    assertShellContract({ name: 'review-response', html: response.html, text: response.text });

    expect(inviteSnapshot.text).toContain('Secure review link omitted');
    expect(inviteSnapshot.html).not.toContain('SECRET_REV');
    expect(inviteLive.html).toContain('SECRET_REV');
    expect(response.html).toContain('Embroidered Silk Kurti');
    expect(response.html).toContain('&lt;b&gt;Ayesha&lt;/b&gt;');
  });

  it('upgrades team invitation template with Asia/Dhaka expiry formatting', () => {
    const rendered = renderTeamInvitationEmail({
      displayName: 'Farhana',
      inviteUrl: 'https://admin.maevelle.bd/accept-invitation?token=INV_SECRET',
      expiresAt: '2026-12-26 05:40:00+00',
      organizationName: 'Maevelle',
      invitedByName: 'Devasish',
      capabilityCount: 5,
      supportEmail: 'support@maevelle.bd',
    });
    assertShellContract({ name: 'team-invitation', html: rendered.html, text: rendered.text });
    expect(rendered.html).toContain('26 Dec 2026, 11:40 AM BST');
    expect(rendered.html).toContain('Devasish');
    expect(rendered.html).toContain('5 permissions assigned');
    expect(rendered.html).toContain('Accept invitation');
    expect(rendered.text).toContain('26 Dec 2026, 11:40 AM BST');
  });
});
