import { describe, expect, it, vi } from 'vitest';

const send = vi.hoisted(() => vi.fn());
vi.mock('resend', () => ({
  Resend: class {
    emails = { send };
  },
}));

import { createResendEmailProvider } from './resend-email-provider.js';

describe('Resend email provider', () => {
  it('blocks all emails to recipients outside the non-production allowlist', async () => {
    send.mockClear();
    const adapter = createResendEmailProvider({
      apiKey: 'test-key',
      fromName: 'Test',
      fromAddress: 'from@example.test',
      replyTo: 'reply@example.test',
      allowedTestRecipients: ['approved@example.test'],
    });
    const result = await adapter.send({
      notificationId: 'security',
      recipient: 'other@example.test',
      subject: 'Test',
      html: '',
      text: '',
      idempotencyKey: 'security-1',
      securityMessage: true,
    });
    expect(result).toMatchObject({
      status: 'FAILED',
      retryable: false,
      errorCode: 'TEST_RECIPIENT_NOT_ALLOWED',
    });
    const ordinary = await adapter.send({ notificationId: 'order', recipient: 'other@example.test', subject: 'Order', html: '', text: '', idempotencyKey: 'order-1' });
    expect(ordinary).toMatchObject({ status: 'FAILED', retryable: false, errorCode: 'TEST_RECIPIENT_NOT_ALLOWED' });
    send.mockResolvedValue({ data: { id: 'approved-id' }, error: null });
    const approved = await adapter.send({ notificationId: 'order', recipient: 'approved@example.test', subject: 'Order', html: '', text: '', idempotencyKey: 'order-2' });
    expect(approved.status).toBe('SENT');
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('uses the saved sender and reply-to for the notification', async () => {
    send.mockResolvedValue({ data: { id: 'provider-message' }, error: null });
    const adapter = createResendEmailProvider({
      apiKey: 'test-key',
      fromName: 'Default',
      fromAddress: 'default@example.test',
      replyTo: 'default-reply@example.test',
    });
    const result = await adapter.send({
      notificationId: 'test-notification',
      recipient: 'recipient@example.test',
      subject: 'Test',
      html: '<p>Test</p>',
      text: 'Test',
      idempotencyKey: 'notification:test',
      senderFrom: 'Maevelle <orders@example.test>',
      replyTo: 'help@example.test',
    });
    expect(result.status).toBe('SENT');
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'Maevelle <orders@example.test>',
        replyTo: 'help@example.test',
        to: ['recipient@example.test'],
      }),
      { idempotencyKey: 'notification:test' },
    );
  });

  it('forwards RFC 8058 headers, custom category tags, and Retry-After on 429', async () => {
    send.mockClear();
    send.mockResolvedValueOnce({
      data: null,
      error: { name: 'rate_limit_exceeded', message: 'Too many requests' },
      headers: { 'retry-after': '7' },
    });
    const deferred: number[] = [];
    const adapter = createResendEmailProvider({
      apiKey: 'test-key',
      fromName: 'Maevelle',
      fromAddress: 'orders@example.test',
      replyTo: 'support@example.test',
      rateLimiter: {
        maxPerSecond: 2,
        minIntervalMs: 500,
        async acquire() {},
        deferUntilRetryAfter(seconds) {
          deferred.push(seconds);
        },
        dispose() {},
      },
    });
    const result = await adapter.send({
      notificationId: 'review-1',
      recipient: 'customer@example.test',
      subject: 'Review',
      html: '<p>Hi</p>',
      text: 'Hi',
      idempotencyKey: 'review-idem-1',
      category: 'review',
      headers: {
        'List-Unsubscribe': '<https://api.example.test/public/email/unsubscribe?token=abc>',
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    });
    expect(result).toMatchObject({
      status: 'FAILED',
      retryable: true,
      errorCode: 'RESEND_RATE_LIMIT_EXCEEDED',
      retryAfterSeconds: 7,
    });
    expect(deferred).toEqual([7]);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: {
          'List-Unsubscribe': '<https://api.example.test/public/email/unsubscribe?token=abc>',
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
        tags: [
          { name: 'notification_id', value: 'review-1' },
          { name: 'category', value: 'review' },
        ],
      }),
      { idempotencyKey: 'review-idem-1' },
    );
  });
});
