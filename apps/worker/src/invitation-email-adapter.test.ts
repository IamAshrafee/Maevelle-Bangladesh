import { describe, expect, it, vi } from 'vitest';
import { createInvitationEmailAdapter } from './invitation-email-adapter.js';

const request = {
  notificationId: 'test',
  recipient: 'staff@example.test',
  subject: 'Invite',
  body: 'Secret invitation link',
  idempotencyKey: 'invite-1',
};

describe('invitation email adapter', () => {
  it('passes the saved sender and reply address to the provider', async () => {
    const send = vi.fn().mockResolvedValue({ status: 'SENT', providerReference: 'sent-id' });
    const adapter = createInvitationEmailAdapter({
      name: 'resend',
      effectiveRecipient: (recipient) => recipient,
      send,
    });
    await adapter.send({
      ...request,
      senderFrom: 'Maevelle <orders@example.test>',
      replyTo: 'help@example.test',
    });
    expect(send.mock.calls[0]![0]).toMatchObject({
      senderFrom: 'Maevelle <orders@example.test>',
      replyTo: 'help@example.test',
    });
  });
  it('does not send invitation links through the local provider or to an override address', async () => {
    const send = vi.fn();
    for (const adapter of [
      { name: 'local', effectiveRecipient: (recipient: string) => recipient, send },
      { name: 'resend', effectiveRecipient: () => 'other@example.test', send },
    ]) {
      expect(await createInvitationEmailAdapter(adapter).send(request)).toMatchObject({
        status: 'FAILED',
        retryable: false,
      });
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('treats provider uncertainty as terminal and does not expose provider metadata', async () => {
    const send = vi.fn().mockResolvedValue({ status: 'UNKNOWN', metadata: { body: request.body } });
    const result = await createInvitationEmailAdapter({
      name: 'resend',
      effectiveRecipient: (recipient) => recipient,
      send,
    }).send(request);
    expect(result).toEqual({
      status: 'FAILED',
      retryable: false,
      errorCode: 'PROVIDER_OUTCOME_UNKNOWN_REQUIRES_RECONCILIATION',
    });
    expect(send.mock.calls[0]![0]).toMatchObject({
      securityMessage: true,
      recipient: request.recipient,
    });
  });

  it('renders a Maevelle HTML shell instead of a <pre> wrapper when html is omitted', async () => {
    const send = vi.fn().mockResolvedValue({ status: 'SENT', providerReference: 'sent-id' });
    await createInvitationEmailAdapter({
      name: 'resend',
      effectiveRecipient: (recipient) => recipient,
      send,
    }).send(request);
    const html = send.mock.calls[0]![0].html as string;
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).not.toContain('<pre');
  });
});
