import { Resend } from 'resend';
import type { EmailAdapter, DeliveryResult } from '@maevelle/database/notifications';
import { createEmailRateLimiter, type EmailRateLimiter } from './email-rate-limiter.js';

export interface ResendEmailProviderOptions {
  readonly apiKey: string;
  readonly fromName: string;
  readonly fromAddress: string;
  readonly replyTo: string;
  readonly testRecipientOverride?: string;
  readonly allowedTestRecipients?: readonly string[];
  readonly maxRequestsPerSecond?: number;
  readonly rateLimiter?: EmailRateLimiter;
}

const transientErrors = new Set([
  'rate_limit_exceeded',
  'application_error',
  'internal_server_error',
  'concurrent_idempotent_requests',
  'network_error',
]);

function parseRetryAfterSeconds(headers: Record<string, string> | null | undefined): number | undefined {
  if (!headers) return undefined;
  const raw = Object.entries(headers).find(([key]) => key.toLowerCase() === 'retry-after')?.[1]?.trim();
  if (!raw) return undefined;
  const numeric = Number(raw);
  if (Number.isFinite(numeric) && numeric > 0) {
    return Math.min(3600, Math.ceil(numeric));
  }
  const timestamp = Date.parse(raw);
  if (Number.isFinite(timestamp)) {
    const seconds = Math.ceil((timestamp - Date.now()) / 1000);
    if (seconds > 0) return Math.min(3600, seconds);
  }
  return undefined;
}

function failure(name: string, message?: string, retryAfterSeconds?: number): DeliveryResult {
  return {
    status: 'FAILED',
    retryable: transientErrors.has(name),
    errorCode: `RESEND_${name.replaceAll(/[^a-zA-Z0-9]+/g, '_').toUpperCase()}`,
    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
    metadata: {
      providerError: name,
      ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
      ...(message ? { message: message.slice(0, 300) } : {}),
    },
  };
}

function unknownOutcome(message?: string): DeliveryResult {
  return {
    status: 'UNKNOWN',
    errorCode: 'RESEND_NETWORK_OUTCOME_UNKNOWN',
    metadata: { ...(message ? { message: message.slice(0, 300) } : {}) },
  };
}

export function createResendEmailProvider(
  options: ResendEmailProviderOptions,
): EmailAdapter & { readonly rateLimiter: EmailRateLimiter } {
  const resend = new Resend(options.apiKey);
  const rateLimiter =
    options.rateLimiter ??
    createEmailRateLimiter({ maxPerSecond: options.maxRequestsPerSecond ?? 2 });
  return {
    name: 'resend',
    rateLimiter,
    effectiveRecipient: (recipient) => options.testRecipientOverride ?? recipient,
    async send(request) {
      if (
        options.allowedTestRecipients &&
        !options.allowedTestRecipients.includes(request.recipient.toLowerCase())
      )
        return { status: 'FAILED', retryable: false, errorCode: 'TEST_RECIPIENT_NOT_ALLOWED' };

      await rateLimiter.acquire();

      try {
        const result = await resend.emails.send(
          {
            from: request.senderFrom ?? `${options.fromName} <${options.fromAddress}>`,
            to: [request.recipient],
            replyTo: request.replyTo ?? options.replyTo,
            subject: request.subject,
            html: request.html,
            text: request.text,
            ...(request.headers && Object.keys(request.headers).length > 0
              ? { headers: { ...request.headers } }
              : {}),
            tags: [
              { name: 'notification_id', value: request.notificationId },
              { name: 'category', value: request.category ?? 'transactional' },
            ],
          },
          { idempotencyKey: request.idempotencyKey.slice(0, 256) },
        );
        if (result.error) {
          const retryAfterSeconds =
            result.error.name === 'rate_limit_exceeded'
              ? parseRetryAfterSeconds(result.headers)
              : undefined;
          if (retryAfterSeconds !== undefined) {
            rateLimiter.deferUntilRetryAfter(retryAfterSeconds);
          } else if (result.error.name === 'rate_limit_exceeded') {
            rateLimiter.deferUntilRetryAfter(1);
          }
          return failure(result.error.name, result.error.message, retryAfterSeconds);
        }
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
