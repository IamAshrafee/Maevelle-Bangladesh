import {
  emailEyebrow,
  emailHeading,
  emailParagraph,
  emailStack,
  renderEmailDocument,
} from '@maevelle/database/email-ui';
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
      const html =
        request.html ??
        renderEmailDocument({
          title: request.subject,
          preheader: request.body.replace(/\s+/g, ' ').trim().slice(0, 110),
          headerTag: 'Team invitation',
          body: emailStack([
            emailEyebrow('Team invitation'),
            emailHeading(request.subject),
            emailParagraph(request.body),
          ]),
          footerNote: 'This invitation was sent by Maevelle.',
          ...(request.replyTo ? { supportEmail: request.replyTo } : {}),
        }).html;
      const result = await emailAdapter.send({
        notificationId: request.notificationId,
        recipient: request.recipient,
        subject: request.subject,
        html,
        text: request.body,
        idempotencyKey: request.idempotencyKey,
        ...(request.senderFrom ? { senderFrom: request.senderFrom } : {}),
        ...(request.replyTo ? { replyTo: request.replyTo } : {}),
        category: 'team_invitation',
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
