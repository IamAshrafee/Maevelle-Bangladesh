import { describe, expect, it } from 'vitest';
import {
  classifyEmailTemplate,
  hasTemplateCopyChanges,
  validateTemplateCopyDraft,
} from './email-template-meta';

describe('email template metadata & copy validation', () => {
  it('classifies order, shopper-auth, staff-security, and review templates accurately', () => {
    const order = classifyEmailTemplate('order-confirmed');
    expect(order.category).toBe('orders');
    expect(order.isProtected).toBe(false);
    expect(order.supportsOrderPreview).toBe(true);
    expect(order.supportsOrderNumberVariable).toBe(true);
    expect(order.isUnsubscribeEligible).toBe(false);

    const shopperChanged = classifyEmailTemplate('shopper-email-changed-notice');
    expect(shopperChanged.category).toBe('shopper-auth');
    expect(shopperChanged.isProtected).toBe(true);
    expect(shopperChanged.supportsCustomCta).toBe(false);
    expect(shopperChanged.supportsOrderPreview).toBe(false);

    const staffNotice = classifyEmailTemplate('staff-security-notice');
    expect(staffNotice.category).toBe('staff-security');
    expect(staffNotice.isProtected).toBe(true);
    expect(staffNotice.supportsCustomSubject).toBe(false);
    expect(staffNotice.supportsCustomCta).toBe(false);

    const review = classifyEmailTemplate('review-invitation');
    expect(review.category).toBe('reviews');
    expect(review.isProtected).toBe(true);
    expect(review.isUnsubscribeEligible).toBe(true);
    expect(review.supportsManualSend).toBe(false);
  });

  it('validates copy drafts identically to server rules', () => {
    const orderMeta = classifyEmailTemplate('order-confirmed');
    expect(
      validateTemplateCopyDraft(
        {
          subject: 'Order {{orderNumber}} confirmed',
          heading: 'Your order is confirmed',
          message: 'Line 1\nLine 2',
          cta: 'Track order',
        },
        orderMeta,
      ),
    ).toEqual({});

    const orderErrors = validateTemplateCopyDraft(
      {
        subject: 'Hi {{customerName}}\nExtra',
        heading: ' ',
        message: 'Bad\u0000char',
        cta: 'Go\nNow',
      },
      orderMeta,
    );
    expect(orderErrors.subject).toBeDefined();
    expect(orderErrors.heading).toBeDefined();
    expect(orderErrors.message).toBeDefined();
    expect(orderErrors.cta).toBeDefined();

    // Non-order templates reject even {{orderNumber}}
    const shopperErrors = validateTemplateCopyDraft(
      {
        subject: 'Verify {{orderNumber}}',
        heading: 'Verify email',
        message: 'Confirm your address.',
        cta: 'Verify',
      },
      classifyEmailTemplate('shopper-account-verification'),
    );
    expect(shopperErrors.subject).toContain('curly-brace');
  });

  it('detects unsaved copy edits cleanly', () => {
    const base = {
      subject: 'Order {{orderNumber}}',
      heading: 'Confirmed',
      message: 'Thanks.',
      cta: 'Track order',
    };
    expect(hasTemplateCopyChanges(base, { ...base })).toBe(false);
    expect(hasTemplateCopyChanges({ ...base, heading: 'Confirmed!' }, base)).toBe(true);
    expect(hasTemplateCopyChanges(undefined, base)).toBe(false);
  });
});
