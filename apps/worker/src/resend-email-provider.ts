import { Resend } from 'resend';
import type { EmailAdapter, DeliveryResult } from '@maevelle/database/notifications';

export interface ResendEmailProviderOptions {
  readonly apiKey: string;
  readonly fromName: string;
  readonly fromAddress: string;
  readonly replyTo: string;
  readonly testRecipientOverride?: string;
  readonly shopperTestRecipients?: readonly string[];
}

const transientErrors = new Set([
  'rate_limit_exceeded',
  'application_error',
  'internal_server_error',
  'concurrent_idempotent_requests',
  'network_error',
]);

function failure(name: string, message?: string): DeliveryResult {
  return {
    status: 'FAILED',
    retryable: transientErrors.has(name),
    errorCode: `RESEND_${name.replaceAll(/[^a-zA-Z0-9]+/g, '_').toUpperCase()}`,
    metadata: { providerError: name, ...(message ? { message: message.slice(0, 300) } : {}) },
  };
}

function unknownOutcome(message?: string): DeliveryResult {
  return {
    status: 'UNKNOWN',
    errorCode: 'RESEND_NETWORK_OUTCOME_UNKNOWN',
    metadata: { ...(message ? { message: message.slice(0, 300) } : {}) },
  };
}

export function createResendEmailProvider(options: ResendEmailProviderOptions): EmailAdapter {
  const resend = new Resend(options.apiKey);
  return {
    name: 'resend',
    effectiveRecipient: (recipient) => options.testRecipientOverride ?? recipient,
    async send(request) {
      if (request.shopperSecurityMessage && options.shopperTestRecipients &&
          !options.shopperTestRecipients.includes(request.recipient.toLowerCase()))
        return { status: 'FAILED', retryable: false, errorCode: 'SHOPPER_TEST_RECIPIENT_NOT_ALLOWED' };
      try {
        const result = await resend.emails.send(
          {
            from: request.senderFrom ?? `${options.fromName} <${options.fromAddress}>`,
            to: [request.recipient],
            replyTo: request.replyTo ?? options.replyTo,
            subject: request.subject,
            html: request.html,
            text: request.text,
            tags: [
              { name: 'notification_id', value: request.notificationId },
              { name: 'category', value: 'transactional' },
            ],
          },
          { idempotencyKey: request.idempotencyKey.slice(0, 256) },
        );
        if (result.error) return failure(result.error.name, result.error.message);
        if (!result.data?.id) return failure('invalid_provider_response');
        return {
          status: 'SENT',
          providerReference: result.data.id,
          metadata: { acceptedBy: 'resend' },
        };
      } catch (error) {
        // A transport exception does not prove Resend rejected the request. The
        // stable idempotency key and provider reconciliation must resolve it.
        return unknownOutcome(error instanceof Error ? error.message : undefined);
      }
    },
  };
}
