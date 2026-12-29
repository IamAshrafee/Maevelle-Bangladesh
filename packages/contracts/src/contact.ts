/**
 * Shared contracts for the Contact Us module (Storefront, Admin, API, Worker).
 */

export const contactLimits = {
  fullNameMin: 2,
  fullNameMax: 120,
  emailMax: 254,
  messageMin: 10,
  messageMax: 4000,
  topicMax: 80,
  orderRefMax: 40,
  noteMax: 2000,
  replySubjectMax: 180,
  replyBodyMin: 5,
  replyBodyMax: 5000,
  eyebrowMax: 60,
  titleMax: 120,
  leadMax: 400,
  responseTimeMax: 160,
  pausedMessageMax: 400,
  pickupHeadingMax: 120,
  pickupAddressMax: 280,
  pickupNoteMax: 500,
  urlMax: 2048,
  phoneMax: 40,
  hoursLabelMax: 80,
  hoursValueMax: 100,
  maxHoursRows: 7,
  maxTopics: 10,
  maxSocialLinks: 8,
  maxFaqs: 8,
  faqQuestionMax: 180,
  faqAnswerMax: 600,
  maxRecipients: 10,
  ackSubjectMax: 160,
  ackBodyMax: 1000,
  pageSizeMax: 50,
  defaultPageSize: 20,
} as const;

export const contactSubmissionStatuses = [
  'NEW',
  'IN_PROGRESS',
  'REPLIED',
  'RESOLVED',
  'SPAM',
  'ARCHIVED',
] as const;
export type ContactSubmissionStatus = (typeof contactSubmissionStatuses)[number];

export const contactMapModes = ['none', 'link_only', 'static_image', 'facade_embed'] as const;
export type ContactMapMode = (typeof contactMapModes)[number];

export const contactChallengeModes = ['auto', 'always', 'off'] as const;
export type ContactChallengeMode = (typeof contactChallengeModes)[number];

export const contactEmailDeliveryStatuses = ['PENDING', 'SENT', 'FAILED', 'SKIPPED'] as const;
export type ContactEmailDeliveryStatus = (typeof contactEmailDeliveryStatuses)[number];

export const contactEmailDeliveryKinds = ['STAFF_ALERT', 'CUSTOMER_ACK', 'STAFF_REPLY'] as const;
export type ContactEmailDeliveryKind = (typeof contactEmailDeliveryKinds)[number];

export interface ContactBusinessHourRow {
  readonly label: string;
  readonly value: string;
}

export interface ContactSocialLink {
  readonly label: string;
  readonly url: string;
}

export interface ContactFaqItem {
  readonly question: string;
  readonly answer: string;
}

export interface ContactSettingsDto {
  readonly version: number;
  readonly eyebrow: string;
  readonly title: string;
  readonly lead: string;
  readonly responseTimeLabel: string;
  readonly businessHours: readonly ContactBusinessHourRow[];
  readonly supportEmail: string;
  readonly supportPhone: string;
  readonly showLiveChatCta: boolean;
  readonly showSelfServiceLinks: boolean;
  readonly pickupHeading: string;
  readonly pickupAddressLine: string;
  readonly pickupNote: string;
  readonly googleMapsUrl: string;
  readonly mapMode: ContactMapMode;
  readonly mapImageUrl: string;
  readonly mapEmbedUrl: string;
  readonly socialLinks: readonly ContactSocialLink[];
  readonly topics: readonly string[];
  readonly showTopicField: boolean;
  readonly showOrderRefField: boolean;
  readonly faqs: readonly ContactFaqItem[];
  readonly formEnabled: boolean;
  readonly pausedMessage: string;
  readonly challengeMode: ContactChallengeMode;
  readonly notificationRecipients: readonly string[];
  readonly sendStaffEmail: boolean;
  readonly sendCustomerAck: boolean;
  readonly customerAckSubject: string;
  readonly customerAckBody: string;
  readonly updatedAt: string;
  readonly updatedByName: string | null;
}

export interface ContactSettingsUpdateInput {
  readonly version: number;
  readonly eyebrow: string;
  readonly title: string;
  readonly lead: string;
  readonly responseTimeLabel: string;
  readonly businessHours: readonly ContactBusinessHourRow[];
  readonly supportEmail: string;
  readonly supportPhone: string;
  readonly showLiveChatCta: boolean;
  readonly showSelfServiceLinks: boolean;
  readonly pickupHeading: string;
  readonly pickupAddressLine: string;
  readonly pickupNote: string;
  readonly googleMapsUrl: string;
  readonly mapMode: ContactMapMode;
  readonly mapImageUrl: string;
  readonly mapEmbedUrl: string;
  readonly socialLinks: readonly ContactSocialLink[];
  readonly topics: readonly string[];
  readonly showTopicField: boolean;
  readonly showOrderRefField: boolean;
  readonly faqs: readonly ContactFaqItem[];
  readonly formEnabled: boolean;
  readonly pausedMessage: string;
  readonly challengeMode: ContactChallengeMode;
  readonly notificationRecipients: readonly string[];
  readonly sendStaffEmail: boolean;
  readonly sendCustomerAck: boolean;
  readonly customerAckSubject: string;
  readonly customerAckBody: string;
}

export interface PublicContactPageDto {
  readonly eyebrow: string;
  readonly title: string;
  readonly lead: string;
  readonly responseTimeLabel: string;
  readonly businessHours: readonly ContactBusinessHourRow[];
  readonly supportEmail: string;
  readonly supportPhone: string;
  readonly showLiveChatCta: boolean;
  readonly showSelfServiceLinks: boolean;
  readonly pickupHeading: string;
  readonly pickupAddressLine: string;
  readonly pickupNote: string;
  readonly googleMapsUrl: string;
  readonly mapMode: ContactMapMode;
  readonly mapImageUrl: string;
  readonly mapEmbedUrl: string;
  readonly socialLinks: readonly ContactSocialLink[];
  readonly topics: readonly string[];
  readonly showTopicField: boolean;
  readonly showOrderRefField: boolean;
  readonly faqs: readonly ContactFaqItem[];
  readonly formEnabled: boolean;
  readonly pausedMessage: string;
  readonly challenge: {
    readonly required: boolean;
    readonly siteKey: string | null;
    readonly action: string;
  };
  readonly formToken: string;
}

export interface PublicContactSubmissionInput {
  readonly fullName: string;
  readonly email: string;
  readonly message: string;
  readonly topic?: string;
  readonly orderRef?: string;
  readonly formToken: string;
  readonly maevelleFax?: string;
}

export interface PublicContactSubmissionResultDto {
  readonly reference: string;
  readonly message: string;
  readonly acknowledgementQueued: boolean;
}

export interface ContactEmailDeliveryDto {
  readonly id: string;
  readonly kind: ContactEmailDeliveryKind;
  readonly recipient: string;
  readonly subject: string;
  readonly status: ContactEmailDeliveryStatus;
  readonly attemptCount: number;
  readonly lastErrorCode: string | null;
  readonly providerReference: string | null;
  readonly sentAt: string | null;
  readonly createdAt: string;
}

export interface ContactSubmissionEventDto {
  readonly id: string;
  readonly eventType:
    | 'CREATED'
    | 'READ'
    | 'STATUS_CHANGED'
    | 'NOTE_UPDATED'
    | 'REPLY_QUEUED'
    | 'EMAIL_RETRIED'
    | 'MARKED_SPAM';
  readonly actorName: string | null;
  readonly summary: string;
  readonly body: string | null;
  readonly createdAt: string;
}

export interface ContactSubmissionListItemDto {
  readonly id: string;
  readonly reference: string;
  readonly fullName: string;
  readonly email: string;
  readonly topic: string | null;
  readonly orderRef: string | null;
  readonly messagePreview: string;
  readonly status: ContactSubmissionStatus;
  readonly staffEmailStatus: ContactEmailDeliveryStatus;
  readonly ackEmailStatus: ContactEmailDeliveryStatus;
  readonly hasInternalNote: boolean;
  readonly unread: boolean;
  readonly replyCount: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly version: number;
}

export interface ContactSubmissionDetailDto {
  readonly id: string;
  readonly reference: string;
  readonly fullName: string;
  readonly email: string;
  readonly topic: string | null;
  readonly orderRef: string | null;
  readonly message: string;
  readonly status: ContactSubmissionStatus;
  readonly internalNote: string;
  readonly staffEmailStatus: ContactEmailDeliveryStatus;
  readonly ackEmailStatus: ContactEmailDeliveryStatus;
  readonly firstReadAt: string | null;
  readonly repliedAt: string | null;
  readonly resolvedAt: string | null;
  readonly userAgentSummary: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly version: number;
  readonly deliveries: readonly ContactEmailDeliveryDto[];
  readonly events: readonly ContactSubmissionEventDto[];
}

export interface ContactSubmissionSummaryDto {
  readonly newCount: number;
  readonly inProgressCount: number;
  readonly repliedCount: number;
  readonly resolvedCount: number;
  readonly spamCount: number;
  readonly archivedCount: number;
  readonly emailFailedCount: number;
  readonly last7DaysCount: number;
  readonly last30DaysCount: number;
}

export interface ContactSubmissionsPageDto {
  readonly items: readonly ContactSubmissionListItemDto[];
  readonly page: number;
  readonly pageSize: number;
  readonly total: number;
  readonly totalPages: number;
  readonly summary: ContactSubmissionSummaryDto;
}

export const defaultContactSettings = {
  eyebrow: 'Customer Care',
  title: 'Contact Us',
  lead: 'Questions about an order, sizing, delivery, or picking up your parcel in person? Send us a message and our team will respond promptly.',
  responseTimeLabel: 'We typically reply within 24 hours (Asia/Dhaka).',
  businessHours: [
    { label: 'Saturday – Thursday', value: '10:00 AM – 8:00 PM' },
    { label: 'Friday', value: '2:00 PM – 8:00 PM' },
  ],
  supportEmail: '',
  supportPhone: '',
  showLiveChatCta: true,
  showSelfServiceLinks: true,
  pickupHeading: 'Business & Pickup Location',
  pickupAddressLine: 'Mirpur, Kazipara, Dhaka',
  pickupNote:
    'Maevelle is an online-first store (not a walk-in retail shop). You can coordinate with us to meet or pick up your order directly from Mirpur, Kazipara.',
  googleMapsUrl: 'https://maps.google.com/?q=Kazipara,Mirpur,Dhaka,Bangladesh',
  mapMode: 'link_only' as ContactMapMode,
  mapImageUrl: '',
  mapEmbedUrl: '',
  socialLinks: [] as readonly ContactSocialLink[],
  topics: ['Order help', 'Pickup / Meetup', 'Product question', 'Returns & exchanges', 'Other'],
  showTopicField: false,
  showOrderRefField: false,
  faqs: [
    {
      question: 'Do you have a physical showroom?',
      answer:
        'No — we operate online-first across all 64 districts of Bangladesh. In-person meetups and order pickups can be arranged in Mirpur, Kazipara, Dhaka.',
    },
    {
      question: 'How fast will I get a reply?',
      answer:
        'Most inquiries receive a reply within 24 hours. For quicker updates on an active order, try Live Chat or our Track Order page.',
    },
  ],
  formEnabled: true,
  pausedMessage:
    'Our contact form is temporarily paused. Please reach out via Live Chat or our support email for assistance.',
  challengeMode: 'auto' as ContactChallengeMode,
  notificationRecipients: [] as readonly string[],
  sendStaffEmail: true,
  sendCustomerAck: true,
  customerAckSubject: 'We received your message — Maevelle',
  customerAckBody:
    'Thank you for reaching out to Maevelle. Our team has received your inquiry and will reply within our business hours.',
} as const;

export const safeHttpsUrlPattern = /^https:\/\/[^\s<>"]+$/i;

export function isValidSafeHttpsUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.length > contactLimits.urlMax || !safeHttpsUrlPattern.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function isValidGoogleMapsEmbedUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (!isValidSafeHttpsUrl(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    return (
      (host === 'www.google.com' || host === 'maps.google.com' || host === 'google.com') &&
      parsed.pathname.startsWith('/maps/embed')
    );
  } catch {
    return false;
  }
}

export function normalizeContactEmail(value: string): string {
  return value.trim().toLowerCase();
}
