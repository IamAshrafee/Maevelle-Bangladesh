import { describe, expect, it, vi } from 'vitest';

const send = vi.hoisted(() => vi.fn());
vi.mock('resend', () => ({
  Resend: class {
    emails = { send };
  },
}));

import { createResendEmailProvider } from './resend-email-provider.js';

describe('Resend email provider', () => {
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
});
