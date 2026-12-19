import type { EmailAdapter } from '@maevelle/database/notifications';
import type { InvitationEmailAdapter } from '@maevelle/database/iam';

export function createInvitationEmailAdapter(emailAdapter: EmailAdapter): InvitationEmailAdapter {
  return {
    name: emailAdapter.name,
    async send(request) {
      if (
        emailAdapter.name !== 'resend' ||
        emailAdapter.effectiveRecipient(request.recipient) !== request.recipient
      ) {
        return {
          status: 'FAILED',
          retryable: false,
          errorCode: 'INVITATION_RECIPIENT_UNAVAILABLE',
        };
      }
      const result = await emailAdapter.send({
        notificationId: request.notificationId,
        recipient: request.recipient,
        subject: request.subject,
        html: `<pre>${request.body.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')}</pre>`,
        text: request.body,
        idempotencyKey: request.idempotencyKey,
        ...(request.senderFrom ? { senderFrom: request.senderFrom } : {}),
        ...(request.replyTo ? { replyTo: request.replyTo } : {}),
        securityMessage: true,
      });
      if (result.status === 'UNKNOWN') {
        return {
          status: 'FAILED',
          retryable: false,
          errorCode: 'PROVIDER_OUTCOME_UNKNOWN_REQUIRES_RECONCILIATION',
        };
      }
      if (result.status === 'FAILED') {
        return { status: 'FAILED', retryable: result.retryable, errorCode: result.errorCode };
      }
      return {
        status: 'SENT',
        ...(result.providerReference ? { providerReference: result.providerReference } : {}),
      };
    },
  };
}
