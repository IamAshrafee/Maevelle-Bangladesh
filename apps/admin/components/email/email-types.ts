import type {
  EmailNotificationStatus,
  EmailTriggerType,
  EmailNotificationRowDto,
  EmailNotificationDetailDto,
  EmailDeliveryAttemptDto,
  EmailTimelineEventDto,
  EmailPolicyDto,
  EmailSuppressionDto,
  EmailDiagnosticsDto,
  OrderEmailEligibilityDto,
  OrderEmailEventEligibilityDto,
  EmailPreviewQa,
  EmailPreviewQaWarning,
} from '@maevelle/contracts';
import { apiRequest } from '@/lib/api';

export type {
  EmailNotificationStatus,
  EmailTriggerType,
  EmailNotificationRowDto,
  EmailNotificationDetailDto,
  EmailDeliveryAttemptDto,
  EmailTimelineEventDto,
  EmailPolicyDto,
  EmailSuppressionDto,
  EmailDiagnosticsDto,
  OrderEmailEligibilityDto,
  OrderEmailEventEligibilityDto,
  EmailPreviewQa,
  EmailPreviewQaWarning,
};

export type EmailTabKey =
  | 'overview'
  | 'activity'
  | 'templates'
  | 'test-lab'
  | 'policies'
  | 'suppressions'
  | 'diagnostics'
  | 'settings';

export interface EmailTemplateSummary {
  readonly key: string;
  readonly version: number;
  readonly subject: string;
  readonly description: string;
}

export interface SampleFixtureOption {
  readonly key: string;
  readonly label: string;
  readonly description: string;
}

export interface EmailPreviewResponse {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
  readonly templateKey: string;
  readonly templateVersion: number;
  readonly intendedRecipient: string | null;
  readonly isSampleFixture: boolean;
  readonly fixtureKey?: string;
  readonly availableFixtures?: readonly SampleFixtureOption[];
  readonly qa?: EmailPreviewQa;
}

export const templateKeyToEventMap: Record<string, string> = {
  'shopper-account-verification': 'SHOPPER_ACCOUNT_VERIFICATION',
  'shopper-password-reset': 'SHOPPER_PASSWORD_RESET',
  'shopper-email-change-verification': 'SHOPPER_EMAIL_CHANGE_VERIFICATION',
  'shopper-email-changed-notice': 'SHOPPER_EMAIL_CHANGED_NOTICE',
  'staff-email-verification-code': 'IAM_EMAIL_VERIFICATION_CODE',
  'staff-email-change-code': 'IAM_EMAIL_CHANGE_CODE',
  'staff-security-notice': 'STAFF_SECURITY_NOTICE_PREVIEW',
  'review-invitation': 'REVIEW_REQUEST',
  'review-response': 'REVIEW_RESPONSE',
  'order-received': 'ORDER_PLACED',
  'order-confirmed': 'ORDER_CONFIRMED',
  'payment-confirmed': 'PAYMENT_VERIFIED',
  'order-shipped': 'ORDER_DISPATCHED',
  'order-delivered': 'DELIVERY_COMPLETED',
  'order-cancelled': 'ORDER_CANCELLED',
  'refund-completed': 'REFUND_COMPLETED',
};

export const eventToTemplateKeyMap: Record<string, string> = {
  ORDER_PLACED: 'order-received',
  ORDER_CONFIRMED: 'order-confirmed',
  PAYMENT_VERIFIED: 'payment-confirmed',
  ORDER_DISPATCHED: 'order-shipped',
  DELIVERY_COMPLETED: 'order-delivered',
  ORDER_CANCELLED: 'order-cancelled',
  REFUND_COMPLETED: 'refund-completed',
};

export const eventDisplayLabels: Record<string, string> = {
  SHOPPER_ACCOUNT_VERIFICATION: 'Shopper account verification',
  SHOPPER_PASSWORD_RESET: 'Shopper password reset',
  SHOPPER_EMAIL_CHANGE_VERIFICATION: 'Shopper email change verification',
  SHOPPER_EMAIL_CHANGED_NOTICE: 'Shopper email change notice',
  IAM_EMAIL_VERIFICATION_CODE: 'Staff email verification',
  IAM_EMAIL_CHANGE_CODE: 'Staff email change verification',
  STAFF_SECURITY_NOTICE_PREVIEW: 'Staff security notices',
  REVIEW_REQUEST: 'Review invitation',
  REVIEW_RESPONSE: 'Review response',
  ORDER_PLACED: 'Order Received',
  ORDER_CONFIRMED: 'Order Confirmed',
  PAYMENT_VERIFIED: 'Payment Confirmed',
  ORDER_DISPATCHED: 'Order Dispatched / Shipped',
  DELIVERY_COMPLETED: 'Order Delivered',
  ORDER_CANCELLED: 'Order Cancelled',
  REFUND_COMPLETED: 'Refund Completed',
};

export const statusExplanations: Record<EmailNotificationStatus, string> = {
  QUEUED: 'Maevelle is waiting for the background email worker to send this message.',
  PROCESSING: 'The email worker has claimed this message and is delivering it to Resend.',
  SENT: 'Resend accepted the message and is attempting delivery to the recipient mail server.',
  ACCEPTED: 'The provider accepted the message; final mailbox delivery is not yet confirmed.',
  DELIVERED: "The recipient's email provider confirmed successful delivery of the message.",
  DELIVERY_DELAYED:
    "The recipient's email provider reported a temporary delay, but is still attempting delivery.",
  FAILED: 'Maevelle or Resend could not complete the send due to a technical error.',
  REJECTED: 'The provider rejected the message before accepting it for delivery.',
  EXPIRED: 'The delivery window ended before this message could safely be sent.',
  UNDELIVERABLE: 'The provider determined that this recipient cannot receive the message.',
  UNKNOWN_PROVIDER_OUTCOME:
    'Provider acceptance is uncertain. Automatic retry is blocked until the outcome is reconciled.',
  BOUNCED:
    "The recipient's email provider permanently rejected the message (invalid mailbox or domain).",
  COMPLAINED: 'The recipient marked this email as spam or reported a complaint to their provider.',
  SUPPRESSED:
    'Maevelle intentionally prevents future sending to this address to protect sender reputation.',
  CANCELLED: 'The underlying notification intent was cancelled before this delivery was sent.',
  SKIPPED_NO_EMAIL: 'Skipped because the customer does not have an email address on file.',
  PENDING_MANUAL: 'Automatic delivery is disabled by policy. Manual send is available.',
  NOT_APPLICABLE: 'Not applicable for this order state.',
  READ: 'In-app notification was marked as read by the recipient.',
};

/**
 * Standard API fetcher for email module delegating to authoritative apiRequest.
 */
export async function fetchEmailApi<T>(path: string, init?: RequestInit): Promise<T> {
  return apiRequest<T>(path, init);
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return 'Never';
  return new Intl.DateTimeFormat('en-BD', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}
