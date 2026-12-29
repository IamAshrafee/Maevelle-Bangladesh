import { createHash, randomInt } from 'node:crypto';
import { sql, type Kysely } from 'kysely';
import {
  contactLimits,
  defaultContactSettings,
  isValidGoogleMapsEmbedUrl,
  isValidSafeHttpsUrl,
  normalizeContactEmail,
  type ContactBusinessHourRow,
  type ContactChallengeMode,
  type ContactEmailDeliveryDto,
  type ContactEmailDeliveryKind,
  type ContactEmailDeliveryStatus,
  type ContactFaqItem,
  type ContactMapMode,
  type ContactSettingsDto,
  type ContactSettingsUpdateInput,
  type ContactSocialLink,
  type ContactSubmissionDetailDto,
  type ContactSubmissionEventDto,
  type ContactSubmissionListItemDto,
  type ContactSubmissionsPageDto,
  type ContactSubmissionStatus,
  type ContactSubmissionSummaryDto,
} from '@maevelle/contracts';
import {
  renderContactCustomerAckEmail,
  renderContactStaffAlertEmail,
  renderContactStaffReplyEmail,
} from './contact-email.js';
import { DISPLAY_REFERENCE_ALPHABET, DISPLAY_REFERENCE_LENGTH } from './display-references.js';
import { resolveOrganizationEmailSender, type EmailSenderDefaults } from './email-sender.js';
import { sanitizeEmailHeaderValue } from './email-ui/index.js';
import type { DatabaseSchema, MaevelleTransaction } from './index.js';
import type { EmailAdapter } from './notifications.js';
import { appendAuditEvent } from './platform.js';

export class ContactDomainError extends Error {
  public constructor(
    public readonly code: 'NOT_FOUND' | 'CONFLICT' | 'VALIDATION_FAILED' | 'FORBIDDEN',
    message: string,
  ) {
    super(message);
    this.name = 'ContactDomainError';
  }
}

const INQUIRY_PREFIX = 'INQ';
const EMAIL_REGEX = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

export function generateInquiryReference(): string {
  let suffix = '';
  for (let i = 0; i < DISPLAY_REFERENCE_LENGTH; i++) {
    suffix += DISPLAY_REFERENCE_ALPHABET[randomInt(DISPLAY_REFERENCE_ALPHABET.length)];
  }
  return `${INQUIRY_PREFIX}-${suffix}`;
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function sanitizePlainText(value: string): string {
  return value.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

function sanitizeSingleLine(value: string): string {
  return sanitizeEmailHeaderValue(value).replace(/\s+/g, ' ').trim();
}

function parseJsonArray<T>(raw: unknown, fallback: readonly T[]): readonly T[] {
  return Array.isArray(raw) ? (raw as readonly T[]) : fallback;
}

interface SettingsRow {
  organization_id: string;
  version: number;
  eyebrow: string;
  title: string;
  lead: string;
  response_time_label: string;
  business_hours_json: unknown;
  support_email: string;
  support_phone: string;
  show_live_chat_cta: boolean;
  show_self_service_links: boolean;
  pickup_heading: string;
  pickup_address_line: string;
  pickup_note: string;
  google_maps_url: string;
  map_mode: ContactMapMode;
  map_image_url: string;
  map_embed_url: string;
  social_links_json: unknown;
  topics_json: unknown;
  show_topic_field: boolean;
  show_order_ref_field: boolean;
  faqs_json: unknown;
  form_enabled: boolean;
  paused_message: string;
  challenge_mode: ContactChallengeMode;
  notification_recipients_json: unknown;
  send_staff_email: boolean;
  send_customer_ack: boolean;
  customer_ack_subject: string;
  customer_ack_body: string;
  updated_at: Date;
  updated_by: string | null;
  updated_by_name: string | null;
}

function mapSettingsRow(row: SettingsRow | undefined): ContactSettingsDto {
  if (!row) {
    return {
      version: 1,
      eyebrow: defaultContactSettings.eyebrow,
      title: defaultContactSettings.title,
      lead: defaultContactSettings.lead,
      responseTimeLabel: defaultContactSettings.responseTimeLabel,
      businessHours: defaultContactSettings.businessHours,
      supportEmail: defaultContactSettings.supportEmail,
      supportPhone: defaultContactSettings.supportPhone,
      showLiveChatCta: defaultContactSettings.showLiveChatCta,
      showSelfServiceLinks: defaultContactSettings.showSelfServiceLinks,
      pickupHeading: defaultContactSettings.pickupHeading,
      pickupAddressLine: defaultContactSettings.pickupAddressLine,
      pickupNote: defaultContactSettings.pickupNote,
      googleMapsUrl: defaultContactSettings.googleMapsUrl,
      mapMode: defaultContactSettings.mapMode,
      mapImageUrl: defaultContactSettings.mapImageUrl,
      mapEmbedUrl: defaultContactSettings.mapEmbedUrl,
      socialLinks: defaultContactSettings.socialLinks,
      topics: defaultContactSettings.topics,
      showTopicField: defaultContactSettings.showTopicField,
      showOrderRefField: defaultContactSettings.showOrderRefField,
      faqs: defaultContactSettings.faqs,
      formEnabled: defaultContactSettings.formEnabled,
      pausedMessage: defaultContactSettings.pausedMessage,
      challengeMode: defaultContactSettings.challengeMode,
      notificationRecipients: defaultContactSettings.notificationRecipients,
      sendStaffEmail: defaultContactSettings.sendStaffEmail,
      sendCustomerAck: defaultContactSettings.sendCustomerAck,
      customerAckSubject: defaultContactSettings.customerAckSubject,
      customerAckBody: defaultContactSettings.customerAckBody,
      updatedAt: new Date(0).toISOString(),
      updatedByName: null,
    };
  }
  return {
    version: row.version,
    eyebrow: row.eyebrow,
    title: row.title,
    lead: row.lead,
    responseTimeLabel: row.response_time_label,
    businessHours: parseJsonArray<ContactBusinessHourRow>(
      row.business_hours_json,
      defaultContactSettings.businessHours,
    ),
    supportEmail: row.support_email,
    supportPhone: row.support_phone,
    showLiveChatCta: row.show_live_chat_cta,
    showSelfServiceLinks: row.show_self_service_links,
    pickupHeading: row.pickup_heading,
    pickupAddressLine: row.pickup_address_line,
    pickupNote: row.pickup_note,
    googleMapsUrl: row.google_maps_url,
    mapMode: row.map_mode,
    mapImageUrl: row.map_image_url,
    mapEmbedUrl: row.map_embed_url,
    socialLinks: parseJsonArray<ContactSocialLink>(
      row.social_links_json,
      defaultContactSettings.socialLinks,
    ),
    topics: parseJsonArray<string>(row.topics_json, defaultContactSettings.topics),
    showTopicField: row.show_topic_field,
    showOrderRefField: row.show_order_ref_field,
    faqs: parseJsonArray<ContactFaqItem>(row.faqs_json, defaultContactSettings.faqs),
    formEnabled: row.form_enabled,
    pausedMessage: row.paused_message,
    challengeMode: row.challenge_mode,
    notificationRecipients: parseJsonArray<string>(
      row.notification_recipients_json,
      defaultContactSettings.notificationRecipients,
    ),
    sendStaffEmail: row.send_staff_email,
    sendCustomerAck: row.send_customer_ack,
    customerAckSubject: row.customer_ack_subject,
    customerAckBody: row.customer_ack_body,
    updatedAt: row.updated_at.toISOString(),
    updatedByName: row.updated_by_name,
  };
}

async function ensureSettingsRow(
  db: Kysely<DatabaseSchema> | MaevelleTransaction,
  organizationId: string,
): Promise<void> {
  await sql`
    insert into contact.settings (organization_id)
    values (${organizationId}::uuid)
    on conflict (organization_id) do nothing
  `.execute(db);
}

export async function getContactSettings(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
): Promise<ContactSettingsDto> {
  await ensureSettingsRow(db, organizationId);
  const result = await sql<SettingsRow>`
    select s.*, u.name as updated_by_name
    from contact.settings s
    left join iam.users u on u.id::text = s.updated_by
    where s.organization_id = ${organizationId}::uuid
  `.execute(db);
  return mapSettingsRow(result.rows[0]);
}

function validateAndNormalizeSettings(input: ContactSettingsUpdateInput): ContactSettingsUpdateInput {
  const supportEmail = input.supportEmail.trim().toLowerCase();
  if (supportEmail && !EMAIL_REGEX.test(supportEmail)) {
    throw new ContactDomainError('VALIDATION_FAILED', 'Public support email must be a valid email address.');
  }
  const googleMapsUrl = input.googleMapsUrl.trim();
  if (googleMapsUrl && !isValidSafeHttpsUrl(googleMapsUrl)) {
    throw new ContactDomainError('VALIDATION_FAILED', 'Google Maps link must start with https://.');
  }
  const mapImageUrl = input.mapImageUrl.trim();
  if (mapImageUrl && !isValidSafeHttpsUrl(mapImageUrl)) {
    throw new ContactDomainError('VALIDATION_FAILED', 'Map image URL must start with https://.');
  }
  const mapEmbedUrl = input.mapEmbedUrl.trim();
  if (mapEmbedUrl && !isValidGoogleMapsEmbedUrl(mapEmbedUrl)) {
    throw new ContactDomainError(
      'VALIDATION_FAILED',
      'Map embed URL must be an official https://www.google.com/maps/embed URL.',
    );
  }
  if (input.mapMode === 'static_image' && !mapImageUrl) {
    throw new ContactDomainError('VALIDATION_FAILED', 'Static image mode requires a map image URL.');
  }
  if (input.mapMode === 'facade_embed' && !mapEmbedUrl) {
    throw new ContactDomainError('VALIDATION_FAILED', 'Interactive embed mode requires a Google Maps embed URL.');
  }

  const businessHours = input.businessHours
    .map((row) => ({
      label: sanitizeSingleLine(row.label).slice(0, contactLimits.hoursLabelMax),
      value: sanitizeSingleLine(row.value).slice(0, contactLimits.hoursValueMax),
    }))
    .filter((row) => row.label && row.value)
    .slice(0, contactLimits.maxHoursRows);

  const socialLinks = input.socialLinks
    .map((item) => ({
      label: sanitizeSingleLine(item.label).slice(0, 48),
      url: item.url.trim(),
    }))
    .filter((item) => item.label && item.url)
    .slice(0, contactLimits.maxSocialLinks);
  for (const link of socialLinks) {
    if (!isValidSafeHttpsUrl(link.url)) {
      throw new ContactDomainError(
        'VALIDATION_FAILED',
        `Social link "${link.label}" must start with https://.`,
      );
    }
  }

  const topics = [...new Set(input.topics.map((t) => sanitizeSingleLine(t).slice(0, contactLimits.topicMax)).filter(Boolean))]
    .slice(0, contactLimits.maxTopics);

  const faqs = input.faqs
    .map((item) => ({
      question: sanitizeSingleLine(item.question).slice(0, contactLimits.faqQuestionMax),
      answer: sanitizePlainText(item.answer).slice(0, contactLimits.faqAnswerMax),
    }))
    .filter((item) => item.question && item.answer)
    .slice(0, contactLimits.maxFaqs);

  const recipients = [
    ...new Set(input.notificationRecipients.map((r) => normalizeContactEmail(r)).filter(Boolean)),
  ].slice(0, contactLimits.maxRecipients);
  for (const recipient of recipients) {
    if (!EMAIL_REGEX.test(recipient)) {
      throw new ContactDomainError(
        'VALIDATION_FAILED',
        `Notification recipient "${recipient}" is not a valid email address.`,
      );
    }
  }

  return {
    version: input.version,
    eyebrow: sanitizeSingleLine(input.eyebrow).slice(0, contactLimits.eyebrowMax),
    title: sanitizeSingleLine(input.title).slice(0, contactLimits.titleMax) || defaultContactSettings.title,
    lead: sanitizePlainText(input.lead).slice(0, contactLimits.leadMax),
    responseTimeLabel: sanitizeSingleLine(input.responseTimeLabel).slice(0, contactLimits.responseTimeMax),
    businessHours,
    supportEmail,
    supportPhone: sanitizeSingleLine(input.supportPhone).slice(0, contactLimits.phoneMax),
    showLiveChatCta: input.showLiveChatCta,
    showSelfServiceLinks: input.showSelfServiceLinks,
    pickupHeading: sanitizeSingleLine(input.pickupHeading).slice(0, contactLimits.pickupHeadingMax),
    pickupAddressLine: sanitizeSingleLine(input.pickupAddressLine).slice(0, contactLimits.pickupAddressMax),
    pickupNote: sanitizePlainText(input.pickupNote).slice(0, contactLimits.pickupNoteMax),
    googleMapsUrl,
    mapMode: input.mapMode,
    mapImageUrl,
    mapEmbedUrl,
    socialLinks,
    topics,
    showTopicField: input.showTopicField,
    showOrderRefField: input.showOrderRefField,
    faqs,
    formEnabled: input.formEnabled,
    pausedMessage:
      sanitizePlainText(input.pausedMessage).slice(0, contactLimits.pausedMessageMax) ||
      defaultContactSettings.pausedMessage,
    challengeMode: input.challengeMode,
    notificationRecipients: recipients,
    sendStaffEmail: input.sendStaffEmail,
    sendCustomerAck: input.sendCustomerAck,
    customerAckSubject:
      sanitizeSingleLine(input.customerAckSubject).slice(0, contactLimits.ackSubjectMax) ||
      defaultContactSettings.customerAckSubject,
    customerAckBody:
      sanitizePlainText(input.customerAckBody).slice(0, contactLimits.ackBodyMax) ||
      defaultContactSettings.customerAckBody,
  };
}

export async function updateContactSettings(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  actorId: string,
  rawInput: ContactSettingsUpdateInput,
): Promise<ContactSettingsDto> {
  const input = validateAndNormalizeSettings(rawInput);

  return db.transaction().execute(async (trx) => {
    await ensureSettingsRow(trx, organizationId);
    const updated = await sql<{ version: number }>`
      update contact.settings
      set
        version = version + 1,
        eyebrow = ${input.eyebrow},
        title = ${input.title},
        lead = ${input.lead},
        response_time_label = ${input.responseTimeLabel},
        business_hours_json = ${JSON.stringify(input.businessHours)}::jsonb,
        support_email = ${input.supportEmail},
        support_phone = ${input.supportPhone},
        show_live_chat_cta = ${input.showLiveChatCta},
        show_self_service_links = ${input.showSelfServiceLinks},
        pickup_heading = ${input.pickupHeading},
        pickup_address_line = ${input.pickupAddressLine},
        pickup_note = ${input.pickupNote},
        google_maps_url = ${input.googleMapsUrl},
        map_mode = ${input.mapMode},
        map_image_url = ${input.mapImageUrl},
        map_embed_url = ${input.mapEmbedUrl},
        social_links_json = ${JSON.stringify(input.socialLinks)}::jsonb,
        topics_json = ${JSON.stringify(input.topics)}::jsonb,
        show_topic_field = ${input.showTopicField},
        show_order_ref_field = ${input.showOrderRefField},
        faqs_json = ${JSON.stringify(input.faqs)}::jsonb,
        form_enabled = ${input.formEnabled},
        paused_message = ${input.pausedMessage},
        challenge_mode = ${input.challengeMode},
        notification_recipients_json = ${JSON.stringify(input.notificationRecipients)}::jsonb,
        send_staff_email = ${input.sendStaffEmail},
        send_customer_ack = ${input.sendCustomerAck},
        customer_ack_subject = ${input.customerAckSubject},
        customer_ack_body = ${input.customerAckBody},
        updated_at = now(),
        updated_by = ${actorId}
      where organization_id = ${organizationId}::uuid
        and version = ${input.version}
      returning version
    `.execute(trx);

    if (!updated.rows[0]) {
      throw new ContactDomainError(
        'CONFLICT',
        'Contact Us settings were updated by someone else. Refresh and try again.',
      );
    }

    await appendAuditEvent(trx, {
      organizationId,
      actorType: 'USER',
      actorId,
      action: 'contact.settings.updated',
      targetType: 'contact_settings',
      targetId: organizationId,
      reason: 'Updated Contact Us page settings and intake controls.',
      afterDiff: {
        version: updated.rows[0].version,
        formEnabled: input.formEnabled,
        mapMode: input.mapMode,
        challengeMode: input.challengeMode,
        sendStaffEmail: input.sendStaffEmail,
        sendCustomerAck: input.sendCustomerAck,
        recipientCount: input.notificationRecipients.length,
      },
    });

    const row = await sql<SettingsRow>`
      select s.*, u.name as updated_by_name
      from contact.settings s
      left join iam.users u on u.id::text = s.updated_by
      where s.organization_id = ${organizationId}::uuid
    `.execute(trx);
    return mapSettingsRow(row.rows[0]);
  });
}

export interface SubmitContactInquiryInput {
  readonly organizationId: string;
  readonly fullName: string;
  readonly email: string;
  readonly message: string;
  readonly topic?: string | null;
  readonly orderRef?: string | null;
  readonly sourceIpHash?: string | null;
  readonly userAgentSummary?: string | null;
  readonly storefrontBaseUrl?: string | null;
  readonly adminBaseUrl?: string | null;
  readonly defaultSupportEmail?: string | null;
}

export interface SubmitContactInquiryResult {
  readonly id: string;
  readonly reference: string;
  readonly duplicate: boolean;
  readonly acknowledgementQueued: boolean;
}

export async function submitContactInquiry(
  db: Kysely<DatabaseSchema>,
  input: SubmitContactInquiryInput,
): Promise<SubmitContactInquiryResult> {
  const fullName = sanitizeSingleLine(input.fullName).slice(0, contactLimits.fullNameMax);
  const email = sanitizeSingleLine(input.email).slice(0, contactLimits.emailMax);
  const emailNormalized = normalizeContactEmail(email);
  const message = sanitizePlainText(input.message).slice(0, contactLimits.messageMax);
  const topic = input.topic ? sanitizeSingleLine(input.topic).slice(0, contactLimits.topicMax) : null;
  const orderRef = input.orderRef
    ? sanitizeSingleLine(input.orderRef).slice(0, contactLimits.orderRefMax).toUpperCase()
    : null;
  const userAgentSummary = input.userAgentSummary
    ? sanitizeSingleLine(input.userAgentSummary).slice(0, 180)
    : null;

  if (fullName.length < contactLimits.fullNameMin) {
    throw new ContactDomainError('VALIDATION_FAILED', 'Please enter your full name.');
  }
  if (!EMAIL_REGEX.test(emailNormalized)) {
    throw new ContactDomainError('VALIDATION_FAILED', 'Please enter a valid email address.');
  }
  if (message.length < contactLimits.messageMin) {
    throw new ContactDomainError('VALIDATION_FAILED', 'Please write a short message (at least 10 characters).');
  }

  const contentHash = sha256Hex(`${fullName.toLowerCase()}\n${topic ?? ''}\n${orderRef ?? ''}\n${message}`);

  return db.transaction().execute(async (trx) => {
    const settings = await sql<SettingsRow>`
      select s.*, null::text as updated_by_name
      from contact.settings s
      where s.organization_id = ${input.organizationId}::uuid
    `.execute(trx);
    const config = mapSettingsRow(settings.rows[0]);

    if (!config.formEnabled) {
      throw new ContactDomainError('CONFLICT', config.pausedMessage);
    }

    // Deduplicate identical submissions within 5 minutes so double-taps/retries stay clean.
    const recentDup = await sql<{ id: string; display_ref: string }>`
      select id, display_ref
      from contact.submissions
      where organization_id = ${input.organizationId}::uuid
        and email_normalized = ${emailNormalized}
        and content_hash = ${contentHash}
        and created_at >= now() - interval '5 minutes'
      order by created_at desc
      limit 1
    `.execute(trx);
    if (recentDup.rows[0]) {
      return {
        id: recentDup.rows[0].id,
        reference: recentDup.rows[0].display_ref,
        duplicate: true,
        acknowledgementQueued: false,
      };
    }

    // Resolve staff recipients: explicit configured list, else org public supportEmail, else env fallback.
    const fallbackSupportEmail = (config.supportEmail || input.defaultSupportEmail || '').trim().toLowerCase();
    const staffRecipients =
      config.notificationRecipients.length > 0
        ? config.notificationRecipients
        : fallbackSupportEmail && EMAIL_REGEX.test(fallbackSupportEmail)
          ? [fallbackSupportEmail]
          : [];

    const shouldSendStaff = config.sendStaffEmail && staffRecipients.length > 0;

    // Anti-email-bombing guard: max 2 auto-acknowledgments per recipient email per 24 hours.
    let shouldSendAck = false;
    if (config.sendCustomerAck) {
      const ackCount = await sql<{ total: string }>`
        select count(*)::text as total
        from contact.email_deliveries
        where organization_id = ${input.organizationId}::uuid
          and kind = 'CUSTOMER_ACK'
          and lower(recipient) = ${emailNormalized}
          and created_at >= now() - interval '24 hours'
      `.execute(trx);
      shouldSendAck = Number(ackCount.rows[0]?.total ?? 0) < 2;
    }

    let inserted: { id: string; display_ref: string; created_at: Date } | undefined;
    for (let attempt = 0; attempt < 8; attempt++) {
      const candidate = generateInquiryReference();
      const result = await sql<{ id: string; display_ref: string; created_at: Date }>`
        insert into contact.submissions (
          organization_id, display_ref, full_name, email, email_normalized,
          topic, order_ref, message, status, staff_email_status, ack_email_status,
          source_ip_hash, content_hash, user_agent_summary
        ) values (
          ${input.organizationId}::uuid, ${candidate}, ${fullName}, ${email}, ${emailNormalized},
          ${topic}, ${orderRef}, ${message}, 'NEW',
          ${shouldSendStaff ? 'PENDING' : 'SKIPPED'},
          ${shouldSendAck ? 'PENDING' : 'SKIPPED'},
          ${input.sourceIpHash ?? null}, ${contentHash}, ${userAgentSummary}
        )
        on conflict (organization_id, display_ref) do nothing
        returning id, display_ref, created_at
      `.execute(trx);
      if (result.rows[0]) {
        inserted = result.rows[0];
        break;
      }
    }
    if (!inserted) {
      throw new Error('Could not reserve a unique inquiry reference after eight attempts.');
    }

    await sql`
      insert into contact.submission_events (
        organization_id, submission_id, event_type, summary
      ) values (
        ${input.organizationId}::uuid, ${inserted.id}::uuid, 'CREATED',
        ${'Inquiry submitted via storefront Contact Us form.'}
      )
    `.execute(trx);

    const adminLink = input.adminBaseUrl
      ? `${input.adminBaseUrl.replace(/\/+$/u, '')}/contact?submission=${encodeURIComponent(inserted.id)}`
      : null;

    if (shouldSendStaff) {
      const rendered = renderContactStaffAlertEmail({
        reference: inserted.display_ref,
        fullName,
        email,
        topic,
        orderRef,
        message,
        submittedAt: inserted.created_at,
        adminUrl: adminLink,
        supportEmail: fallbackSupportEmail || null,
      });
      for (const recipient of staffRecipients) {
        await sql`
          insert into contact.email_deliveries (
            organization_id, submission_id, kind, recipient, reply_to,
            subject, html, text_body, idempotency_key, status
          ) values (
            ${input.organizationId}::uuid, ${inserted.id}::uuid, 'STAFF_ALERT',
            ${recipient}, ${emailNormalized}, ${rendered.subject}, ${rendered.html}, ${rendered.text},
            ${`contact:alert:${inserted.id}:${sha256Hex(recipient).slice(0, 16)}`}, 'PENDING'
          )
        `.execute(trx);
      }
    }

    if (shouldSendAck) {
      const renderedAck = renderContactCustomerAckEmail({
        reference: inserted.display_ref,
        fullName,
        subject: config.customerAckSubject,
        body: config.customerAckBody,
        responseTimeLabel: config.responseTimeLabel,
        storefrontBaseUrl: input.storefrontBaseUrl ?? null,
        supportEmail: fallbackSupportEmail || null,
      });
      await sql`
        insert into contact.email_deliveries (
          organization_id, submission_id, kind, recipient, reply_to,
          subject, html, text_body, idempotency_key, status
        ) values (
          ${input.organizationId}::uuid, ${inserted.id}::uuid, 'CUSTOMER_ACK',
          ${emailNormalized}, ${fallbackSupportEmail || null}, ${renderedAck.subject},
          ${renderedAck.html}, ${renderedAck.text},
          ${`contact:ack:${inserted.id}`}, 'PENDING'
        )
      `.execute(trx);
    }

    return {
      id: inserted.id,
      reference: inserted.display_ref,
      duplicate: false,
      acknowledgementQueued: shouldSendAck,
    };
  });
}

export interface ListContactSubmissionsQuery {
  readonly status?: ContactSubmissionStatus | 'ALL' | 'EMAIL_FAILED';
  readonly search?: string;
  readonly page?: number;
  readonly pageSize?: number;
}

export async function listContactSubmissions(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  query: ListContactSubmissionsQuery,
): Promise<ContactSubmissionsPageDto> {
  const pageSize = Math.min(
    contactLimits.pageSizeMax,
    Math.max(1, Math.trunc(query.pageSize ?? contactLimits.defaultPageSize)),
  );
  const page = Math.max(1, Math.trunc(query.page ?? 1));
  const offset = (page - 1) * pageSize;
  const searchTerm = (query.search ?? '').trim();
  const statusFilter = query.status ?? 'ALL';

  const summaryRes = await sql<{
    new_count: string;
    in_progress_count: string;
    replied_count: string;
    resolved_count: string;
    spam_count: string;
    archived_count: string;
    email_failed_count: string;
    last_7_days_count: string;
    last_30_days_count: string;
  }>`
    select
      count(*) filter (where status = 'NEW')::text as new_count,
      count(*) filter (where status = 'IN_PROGRESS')::text as in_progress_count,
      count(*) filter (where status = 'REPLIED')::text as replied_count,
      count(*) filter (where status = 'RESOLVED')::text as resolved_count,
      count(*) filter (where status = 'SPAM')::text as spam_count,
      count(*) filter (where status = 'ARCHIVED')::text as archived_count,
      count(*) filter (where exists (
        select 1 from contact.email_deliveries d
        where d.organization_id = contact.submissions.organization_id
          and d.submission_id = contact.submissions.id
          and d.status = 'FAILED'
      ))::text as email_failed_count,
      count(*) filter (where status <> 'SPAM' and created_at >= now() - interval '7 days')::text as last_7_days_count,
      count(*) filter (where status <> 'SPAM' and created_at >= now() - interval '30 days')::text as last_30_days_count
    from contact.submissions
    where organization_id = ${organizationId}::uuid
  `.execute(db);

  const s = summaryRes.rows[0];
  const summary: ContactSubmissionSummaryDto = {
    newCount: Number(s?.new_count ?? 0),
    inProgressCount: Number(s?.in_progress_count ?? 0),
    repliedCount: Number(s?.replied_count ?? 0),
    resolvedCount: Number(s?.resolved_count ?? 0),
    spamCount: Number(s?.spam_count ?? 0),
    archivedCount: Number(s?.archived_count ?? 0),
    emailFailedCount: Number(s?.email_failed_count ?? 0),
    last7DaysCount: Number(s?.last_7_days_count ?? 0),
    last30DaysCount: Number(s?.last_30_days_count ?? 0),
  };

  const whereClause = sql`
    s.organization_id = ${organizationId}::uuid
    ${
      statusFilter === 'ALL'
        ? sql`and s.status not in ('SPAM', 'ARCHIVED')`
        : statusFilter === 'EMAIL_FAILED'
          ? sql`and exists (
              select 1 from contact.email_deliveries d
              where d.organization_id = s.organization_id
                and d.submission_id = s.id
                and d.status = 'FAILED'
            )`
          : sql`and s.status = ${statusFilter}`
    }
    ${
      searchTerm
        ? sql`and (
            s.display_ref ilike ${`%${escapeLikePattern(searchTerm)}%`} escape '\\'
            or s.full_name ilike ${`%${escapeLikePattern(searchTerm)}%`} escape '\\'
            or s.email_normalized ilike ${`%${escapeLikePattern(searchTerm)}%`} escape '\\'
            or coalesce(s.order_ref, '') ilike ${`%${escapeLikePattern(searchTerm)}%`} escape '\\'
            or s.message ilike ${`%${escapeLikePattern(searchTerm)}%`} escape '\\'
          )`
        : sql``
    }
  `;

  const countRes = await sql<{ total: string }>`
    select count(*)::text as total
    from contact.submissions s
    where ${whereClause}
  `.execute(db);
  const total = Number(countRes.rows[0]?.total ?? 0);

  const rowsRes = await sql<{
    id: string;
    display_ref: string;
    full_name: string;
    email: string;
    topic: string | null;
    order_ref: string | null;
    message: string;
    status: ContactSubmissionStatus;
    staff_email_status: ContactEmailDeliveryStatus;
    ack_email_status: ContactEmailDeliveryStatus;
    internal_note: string;
    first_read_at: Date | null;
    reply_count: string;
    created_at: Date;
    updated_at: Date;
    version: number;
  }>`
    select
      s.id, s.display_ref, s.full_name, s.email, s.topic, s.order_ref,
      left(s.message, 180) as message,
      s.status, s.staff_email_status, s.ack_email_status,
      s.internal_note, s.first_read_at,
      (select count(*)::text from contact.email_deliveries d where d.organization_id = s.organization_id and d.submission_id = s.id and d.kind = 'STAFF_REPLY') as reply_count,
      s.created_at, s.updated_at, s.version
    from contact.submissions s
    where ${whereClause}
    order by s.created_at desc, s.id desc
    limit ${pageSize} offset ${offset}
  `.execute(db);

  const items: ContactSubmissionListItemDto[] = rowsRes.rows.map((row) => ({
    id: row.id,
    reference: row.display_ref,
    fullName: row.full_name,
    email: row.email,
    topic: row.topic,
    orderRef: row.order_ref,
    messagePreview: row.message.replace(/\s+/g, ' ').trim(),
    status: row.status,
    staffEmailStatus: row.staff_email_status,
    ackEmailStatus: row.ack_email_status,
    hasInternalNote: Boolean(row.internal_note.trim()),
    unread: row.first_read_at === null,
    replyCount: Number(row.reply_count ?? 0),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    version: row.version,
  }));

  return {
    items,
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    summary,
  };
}

export async function getContactSubmissionDetail(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  submissionId: string,
  actor?: { readonly userId: string; readonly name: string | null },
): Promise<ContactSubmissionDetailDto> {
  return db.transaction().execute(async (trx) => {
    const res = await sql<{
      id: string;
      display_ref: string;
      full_name: string;
      email: string;
      topic: string | null;
      order_ref: string | null;
      message: string;
      status: ContactSubmissionStatus;
      internal_note: string;
      staff_email_status: ContactEmailDeliveryStatus;
      ack_email_status: ContactEmailDeliveryStatus;
      first_read_at: Date | null;
      replied_at: Date | null;
      resolved_at: Date | null;
      user_agent_summary: string | null;
      created_at: Date;
      updated_at: Date;
      version: number;
    }>`
      select * from contact.submissions
      where organization_id = ${organizationId}::uuid
        and id = ${submissionId}::uuid
    `.execute(trx);
    const row = res.rows[0];
    if (!row) {
      throw new ContactDomainError('NOT_FOUND', 'Contact submission was not found.');
    }

    if (row.first_read_at === null && actor) {
      const readRes = await sql<{ first_read_at: Date }>`
        update contact.submissions
        set first_read_at = now()
        where organization_id = ${organizationId}::uuid
          and id = ${submissionId}::uuid
          and first_read_at is null
        returning first_read_at
      `.execute(trx);
      if (readRes.rows[0]) {
        row.first_read_at = readRes.rows[0].first_read_at;
        await sql`
          insert into contact.submission_events (
            organization_id, submission_id, event_type, actor_user_id, actor_name, summary
          ) values (
            ${organizationId}::uuid, ${submissionId}::uuid, 'READ',
            ${actor.userId}, ${actor.name}, 'Opened submission for review.'
          )
        `.execute(trx);
      }
    }

    const [deliveriesRes, eventsRes] = await Promise.all([
      sql<{
        id: string;
        kind: ContactEmailDeliveryKind;
        recipient: string;
        subject: string;
        status: 'PENDING' | 'PROCESSING' | 'SENT' | 'FAILED' | 'SKIPPED';
        attempt_count: number;
        last_error_code: string | null;
        provider_reference: string | null;
        sent_at: Date | null;
        created_at: Date;
      }>`
        select id, kind, recipient, subject, status, attempt_count, last_error_code, provider_reference, sent_at, created_at
        from contact.email_deliveries
        where organization_id = ${organizationId}::uuid
          and submission_id = ${submissionId}::uuid
        order by created_at desc
      `.execute(trx),
      sql<{
        id: string;
        event_type: ContactSubmissionEventDto['eventType'];
        actor_name: string | null;
        summary: string;
        body: string | null;
        created_at: Date;
      }>`
        select id, event_type, actor_name, summary, body, created_at
        from contact.submission_events
        where organization_id = ${organizationId}::uuid
          and submission_id = ${submissionId}::uuid
        order by created_at asc, id asc
      `.execute(trx),
    ]);

    const deliveries: ContactEmailDeliveryDto[] = deliveriesRes.rows.map((d) => ({
      id: d.id,
      kind: d.kind,
      recipient: d.recipient,
      subject: d.subject,
      status: d.status === 'PROCESSING' ? 'PENDING' : d.status,
      attemptCount: d.attempt_count,
      lastErrorCode: d.last_error_code,
      providerReference: d.provider_reference,
      sentAt: d.sent_at ? d.sent_at.toISOString() : null,
      createdAt: d.created_at.toISOString(),
    }));

    const events: ContactSubmissionEventDto[] = eventsRes.rows.map((e) => ({
      id: e.id,
      eventType: e.event_type,
      actorName: e.actor_name,
      summary: e.summary,
      body: e.body,
      createdAt: e.created_at.toISOString(),
    }));

    return {
      id: row.id,
      reference: row.display_ref,
      fullName: row.full_name,
      email: row.email,
      topic: row.topic,
      orderRef: row.order_ref,
      message: row.message,
      status: row.status,
      internalNote: row.internal_note,
      staffEmailStatus: row.staff_email_status,
      ackEmailStatus: row.ack_email_status,
      firstReadAt: row.first_read_at ? row.first_read_at.toISOString() : null,
      repliedAt: row.replied_at ? row.replied_at.toISOString() : null,
      resolvedAt: row.resolved_at ? row.resolved_at.toISOString() : null,
      userAgentSummary: row.user_agent_summary,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
      version: row.version,
      deliveries,
      events,
    };
  });
}

export async function updateContactSubmission(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  submissionId: string,
  actor: { readonly userId: string; readonly name: string | null },
  input: {
    readonly version: number;
    readonly status?: ContactSubmissionStatus;
    readonly internalNote?: string;
  },
): Promise<ContactSubmissionDetailDto> {
  await db.transaction().execute(async (trx) => {
    const existingRes = await sql<{
      id: string;
      display_ref: string;
      status: ContactSubmissionStatus;
      internal_note: string;
      version: number;
    }>`
      select id, display_ref, status, internal_note, version
      from contact.submissions
      where organization_id = ${organizationId}::uuid
        and id = ${submissionId}::uuid
      for update
    `.execute(trx);
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new ContactDomainError('NOT_FOUND', 'Contact submission was not found.');
    }
    if (existing.version !== input.version) {
      throw new ContactDomainError(
        'CONFLICT',
        'This inquiry was updated by someone else. Refresh and try again.',
      );
    }

    const nextStatus = input.status ?? existing.status;
    const nextNote =
      input.internalNote !== undefined
        ? sanitizePlainText(input.internalNote).slice(0, contactLimits.noteMax)
        : existing.internal_note;

    const statusChanged = nextStatus !== existing.status;
    const noteChanged = nextNote !== existing.internal_note;
    if (!statusChanged && !noteChanged) return;

    await sql`
      update contact.submissions
      set
        status = ${nextStatus},
        internal_note = ${nextNote},
        resolved_at = case
          when ${nextStatus} = 'RESOLVED' and resolved_at is null then now()
          when ${nextStatus} <> 'RESOLVED' then null
          else resolved_at
        end,
        updated_at = now(),
        version = version + 1
      where organization_id = ${organizationId}::uuid
        and id = ${submissionId}::uuid
    `.execute(trx);

    if (statusChanged) {
      await sql`
        insert into contact.submission_events (
          organization_id, submission_id, event_type, actor_user_id, actor_name, summary
        ) values (
          ${organizationId}::uuid, ${submissionId}::uuid,
          ${nextStatus === 'SPAM' ? 'MARKED_SPAM' : 'STATUS_CHANGED'},
          ${actor.userId}, ${actor.name},
          ${`Status changed from ${existing.status.replace('_', ' ')} to ${nextStatus.replace('_', ' ')}.`}
        )
      `.execute(trx);
    }

    if (noteChanged) {
      await sql`
        insert into contact.submission_events (
          organization_id, submission_id, event_type, actor_user_id, actor_name, summary, body
        ) values (
          ${organizationId}::uuid, ${submissionId}::uuid, 'NOTE_UPDATED',
          ${actor.userId}, ${actor.name}, 'Updated internal note.', ${nextNote || null}
        )
      `.execute(trx);
    }

    await appendAuditEvent(trx, {
      organizationId,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'contact.submission.updated',
      targetType: 'contact_submission',
      targetId: submissionId,
      reason: `Updated inquiry ${existing.display_ref}.`,
      afterDiff: { status: nextStatus, noteChanged, statusChanged },
    });
  });

  return getContactSubmissionDetail(db, organizationId, submissionId);
}

export async function replyToContactSubmission(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  submissionId: string,
  actor: { readonly userId: string; readonly name: string | null },
  input: {
    readonly version: number;
    readonly subject: string;
    readonly body: string;
    readonly markStatus?: 'REPLIED' | 'RESOLVED';
    readonly storefrontBaseUrl?: string | null;
    readonly defaultSupportEmail?: string | null;
  },
): Promise<ContactSubmissionDetailDto> {
  const cleanSubject = sanitizeSingleLine(input.subject).slice(0, contactLimits.replySubjectMax);
  const cleanBody = sanitizePlainText(input.body).slice(0, contactLimits.replyBodyMax);
  if (!cleanSubject) {
    throw new ContactDomainError('VALIDATION_FAILED', 'Please enter a reply subject.');
  }
  if (cleanBody.length < contactLimits.replyBodyMin) {
    throw new ContactDomainError('VALIDATION_FAILED', 'Please write a reply message.');
  }

  await db.transaction().execute(async (trx) => {
    const existingRes = await sql<{
      id: string;
      display_ref: string;
      full_name: string;
      email_normalized: string;
      status: ContactSubmissionStatus;
      version: number;
    }>`
      select id, display_ref, full_name, email_normalized, status, version
      from contact.submissions
      where organization_id = ${organizationId}::uuid
        and id = ${submissionId}::uuid
      for update
    `.execute(trx);
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new ContactDomainError('NOT_FOUND', 'Contact submission was not found.');
    }
    if (existing.version !== input.version) {
      throw new ContactDomainError(
        'CONFLICT',
        'This inquiry was updated by someone else. Refresh and try again.',
      );
    }

    const settingsRes = await sql<{ support_email: string }>`
      select support_email from contact.settings where organization_id = ${organizationId}::uuid
    `.execute(trx);
    const replyTo = (settingsRes.rows[0]?.support_email || input.defaultSupportEmail || '').trim().toLowerCase() || null;

    const rendered = renderContactStaffReplyEmail({
      reference: existing.display_ref,
      fullName: existing.full_name,
      subject: cleanSubject,
      replyBody: cleanBody,
      storefrontBaseUrl: input.storefrontBaseUrl ?? null,
      supportEmail: replyTo,
    });

    const idempotencyKey = `contact:reply:${existing.id}:v${existing.version}:${sha256Hex(cleanBody).slice(0, 12)}`;
    await sql`
      insert into contact.email_deliveries (
        organization_id, submission_id, kind, recipient, reply_to,
        subject, html, text_body, idempotency_key, status
      ) values (
        ${organizationId}::uuid, ${existing.id}::uuid, 'STAFF_REPLY',
        ${existing.email_normalized}, ${replyTo},
        ${rendered.subject}, ${rendered.html}, ${rendered.text},
        ${idempotencyKey}, 'PENDING'
      )
      on conflict (idempotency_key) do nothing
    `.execute(trx);

    const nextStatus = input.markStatus ?? 'REPLIED';
    await sql`
      update contact.submissions
      set
        status = ${nextStatus},
        replied_at = coalesce(replied_at, now()),
        resolved_at = case when ${nextStatus} = 'RESOLVED' then now() else resolved_at end,
        updated_at = now(),
        version = version + 1
      where organization_id = ${organizationId}::uuid
        and id = ${submissionId}::uuid
    `.execute(trx);

    await sql`
      insert into contact.submission_events (
        organization_id, submission_id, event_type, actor_user_id, actor_name, summary, body
      ) values (
        ${organizationId}::uuid, ${submissionId}::uuid, 'REPLY_QUEUED',
        ${actor.userId}, ${actor.name},
        ${`Queued email reply: ${rendered.subject}`},
        ${cleanBody}
      )
    `.execute(trx);

    await appendAuditEvent(trx, {
      organizationId,
      actorType: 'USER',
      actorId: actor.userId,
      action: 'contact.submission.reply_queued',
      targetType: 'contact_submission',
      targetId: submissionId,
      reason: `Queued email reply for inquiry ${existing.display_ref}.`,
      afterDiff: { nextStatus, recipient: existing.email_normalized },
    });
  });

  return getContactSubmissionDetail(db, organizationId, submissionId);
}

export async function retryContactEmailDelivery(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  submissionId: string,
  deliveryId: string,
  actor: { readonly userId: string; readonly name: string | null },
): Promise<ContactSubmissionDetailDto> {
  await db.transaction().execute(async (trx) => {
    const updated = await sql<{ id: string; kind: ContactEmailDeliveryKind; recipient: string }>`
      update contact.email_deliveries
      set
        status = 'PENDING',
        next_attempt_at = now(),
        last_error_code = null,
        updated_at = now()
      where organization_id = ${organizationId}::uuid
        and submission_id = ${submissionId}::uuid
        and id = ${deliveryId}::uuid
        and status in ('FAILED', 'SKIPPED')
      returning id, kind, recipient
    `.execute(trx);
    const row = updated.rows[0];
    if (!row) {
      throw new ContactDomainError('NOT_FOUND', 'No failed email delivery found to retry.');
    }

    await syncSubmissionEmailRollup(trx, submissionId, row.kind);

    await sql`
      insert into contact.submission_events (
        organization_id, submission_id, event_type, actor_user_id, actor_name, summary
      ) values (
        ${organizationId}::uuid, ${submissionId}::uuid, 'EMAIL_RETRIED',
        ${actor.userId}, ${actor.name},
        ${`Re-queued ${row.kind.replace('_', ' ').toLowerCase()} email to ${row.recipient}.`}
      )
    `.execute(trx);
  });

  return getContactSubmissionDetail(db, organizationId, submissionId);
}

async function syncSubmissionEmailRollup(
  db: Kysely<DatabaseSchema> | MaevelleTransaction,
  submissionId: string,
  kind: ContactEmailDeliveryKind,
): Promise<void> {
  if (kind === 'STAFF_REPLY') return;
  const statuses = await sql<{ status: string }>`
    select status from contact.email_deliveries
    where submission_id = ${submissionId}::uuid and kind = ${kind}
  `.execute(db);
  const all = statuses.rows.map((r) => r.status);
  let rollup: ContactEmailDeliveryStatus = 'SKIPPED';
  if (all.includes('FAILED')) rollup = 'FAILED';
  else if (all.includes('PENDING') || all.includes('PROCESSING')) rollup = 'PENDING';
  else if (all.includes('SENT')) rollup = 'SENT';

  if (kind === 'STAFF_ALERT') {
    await sql`
      update contact.submissions
      set staff_email_status = ${rollup}, updated_at = now()
      where id = ${submissionId}::uuid
    `.execute(db);
  } else {
    await sql`
      update contact.submissions
      set ack_email_status = ${rollup}, updated_at = now()
      where id = ${submissionId}::uuid
    `.execute(db);
  }
}

export async function deliverPendingContactEmails(
  db: Kysely<DatabaseSchema>,
  adapter: EmailAdapter,
  limit = 15,
  senderDefaults?: EmailSenderDefaults,
): Promise<number> {
  // Reclaim stuck PROCESSING leases older than 5 minutes safely and sync submission rollups.
  const expiredLeases = await sql<{ submission_id: string; kind: ContactEmailDeliveryKind }>`
    update contact.email_deliveries
    set status = 'FAILED', last_error_code = 'PROCESSING_LEASE_EXPIRED_OUTCOME_UNKNOWN', updated_at = now()
    where status = 'PROCESSING' and processing_started_at < now() - interval '5 minutes'
    returning submission_id, kind
  `.execute(db);
  for (const row of expiredLeases.rows) {
    await syncSubmissionEmailRollup(db, row.submission_id, row.kind);
  }

  let processed = 0;
  for (let i = 0; i < limit; i++) {
    const claimed = await db.transaction().execute(async (trx) => {
      const pick = await sql<{
        id: string;
        organization_id: string;
        submission_id: string;
        kind: ContactEmailDeliveryKind;
        recipient: string;
        reply_to: string | null;
        subject: string;
        html: string;
        text_body: string;
        idempotency_key: string;
        attempt_count: number;
      }>`
        select id, organization_id, submission_id, kind, recipient, reply_to,
               subject, html, text_body, idempotency_key, attempt_count
        from contact.email_deliveries
        where status = 'PENDING' and next_attempt_at <= now()
        order by next_attempt_at asc, created_at asc
        limit 1
        for update skip locked
      `.execute(trx);
      const row = pick.rows[0];
      if (!row) return undefined;
      await sql`
        update contact.email_deliveries
        set status = 'PROCESSING', processing_started_at = now(), attempt_count = attempt_count + 1, updated_at = now()
        where id = ${row.id}::uuid
      `.execute(trx);
      return row;
    });

    if (!claimed) break;
    processed += 1;

    let senderFrom: string | undefined;
    let defaultReplyTo: string | undefined;
    if (senderDefaults) {
      try {
        const resolved = await resolveOrganizationEmailSender(
          db,
          claimed.organization_id,
          senderDefaults,
          'support',
        );
        senderFrom = resolved.senderFrom;
        defaultReplyTo = resolved.replyTo;
      } catch {
        // Fall back to adapter defaults if org sender override is incomplete.
      }
    }

    const effectiveReplyTo = claimed.reply_to || defaultReplyTo;
    try {
      const result = await adapter.send({
        notificationId: claimed.id,
        recipient: claimed.recipient,
        subject: claimed.subject,
        html: claimed.html,
        text: claimed.text_body,
        idempotencyKey: claimed.idempotency_key,
        ...(senderFrom ? { senderFrom } : {}),
        ...(effectiveReplyTo ? { replyTo: effectiveReplyTo } : {}),
        category:
          claimed.kind === 'STAFF_ALERT'
            ? 'contact_alert'
            : claimed.kind === 'STAFF_REPLY'
              ? 'contact_reply'
              : 'contact_ack',
      });

      if (result.status === 'SENT') {
        await sql`
          update contact.email_deliveries
          set status = 'SENT', sent_at = now(),
              provider_reference = ${result.providerReference ?? null},
              last_error_code = null, updated_at = now()
          where id = ${claimed.id}::uuid
        `.execute(db);
      } else if (result.status === 'UNKNOWN') {
        // Never blindly retry uncertain provider outcomes to avoid duplicate sends.
        await sql`
          update contact.email_deliveries
          set status = 'FAILED',
              last_error_code = 'PROVIDER_OUTCOME_UNKNOWN_REQUIRES_REVIEW',
              updated_at = now()
          where id = ${claimed.id}::uuid
        `.execute(db);
      } else {
        const nextAttempt = claimed.attempt_count + 1;
        const canRetry = result.retryable && nextAttempt < 5;
        const delayMs = Math.min(60 * 60_000, 15_000 * 2 ** nextAttempt);
        await sql`
          update contact.email_deliveries
          set status = ${canRetry ? 'PENDING' : 'FAILED'},
              last_error_code = ${result.errorCode ?? 'EMAIL_SEND_FAILED'},
              next_attempt_at = ${new Date(Date.now() + delayMs)},
              updated_at = now()
          where id = ${claimed.id}::uuid
        `.execute(db);
      }
    } catch {
      const nextAttempt = claimed.attempt_count + 1;
      const canRetry = nextAttempt < 5;
      const delayMs = Math.min(60 * 60_000, 15_000 * 2 ** nextAttempt);
      await sql`
        update contact.email_deliveries
        set status = ${canRetry ? 'PENDING' : 'FAILED'},
            last_error_code = 'CONTACT_EMAIL_DISPATCH_EXCEPTION',
            next_attempt_at = ${new Date(Date.now() + delayMs)},
            updated_at = now()
        where id = ${claimed.id}::uuid
      `.execute(db);
    }

    await syncSubmissionEmailRollup(db, claimed.submission_id, claimed.kind);
  }

  return processed;
}

export async function purgeExpiredContactSpam(
  db: Kysely<DatabaseSchema>,
  limit = 100,
): Promise<number> {
  const deleted = await sql<{ id: string }>`
    delete from contact.submissions
    where id in (
      select id from contact.submissions
      where status = 'SPAM' and updated_at < now() - interval '30 days'
      limit ${limit}
    )
    returning id
  `.execute(db);
  return deleted.rows.length;
}
