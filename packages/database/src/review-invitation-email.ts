import { createHash } from 'node:crypto';
import { decryptSecret, type EncryptionKey } from '@maevelle/security';
import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from './index.js';
import type { TransactionalEmailCopy } from './email-templates.js';
import { securityEmailCopy } from './security-email-copy.js';
import { estimateSmsLength, normalizeBangladeshPhone } from './sms.js';

export const reviewInvitationEmailTemplate = {
  key: 'review-invitation',
  version: 1,
  subject: 'Share your Maevelle review',
  description: 'Invites a customer to review a verified purchase.',
};

export function renderReviewInvitationEmail(link?: string, custom?: TransactionalEmailCopy) {
  const template = custom ?? securityEmailCopy('review-invitation');
  const action = link ?? 'Secure review link omitted';
  const escape = (value: string) =>
    value
      .replaceAll('&', '&amp;')
      .replaceAll('"', '&quot;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;');
  return {
    subject: template.subject,
    text: `Maevelle\n\n${template.heading}\n\n${template.message}\n\n${action}\n\nIf you did not make this purchase, you can ignore this email.`,
    html: `<h1>${escape(template.heading)}</h1><p>${escape(template.message).replace(/\r\n|\r|\n/g, '<br>')}</p><p>${link ? `<a href="${escape(link)}">${escape(template.cta)}</a>` : escape(action)}</p><p>If you did not make this purchase, you can ignore this email.</p>`,
  };
}

export async function purgeExpiredReviewInvitationPayloads(
  db: Kysely<DatabaseSchema>,
): Promise<void> {
  await sql`delete from reviews.invitation_delivery_payloads where expires_at<=now()`.execute(db);
}

export async function readReviewInvitationEmail(
  db: Kysely<DatabaseSchema>,
  input: {
    notificationId: string;
    organizationId: string;
    recipient: string;
    encryptionKey: EncryptionKey;
    copy?: TransactionalEmailCopy;
  },
) {
  const result = await sql<{
    encrypted_token: string;
    storefront_base_url: string;
    token_hash: string;
  }>`select
      payload.encrypted_token,payload.storefront_base_url,access.token_hash
    from notifications.notifications notification
    join reviews.invitation_delivery_payloads payload on payload.source_event_id=notification.source_event_id
      and payload.organization_id=notification.organization_id and payload.expires_at>now()
    join reviews.review_access_tokens access on access.id=payload.access_token_id and access.organization_id=payload.organization_id
      and access.expires_at>now() and access.revoked_at is null and access.used_at is null and access.customer_id=notification.customer_id
    join orders.order_lines line on line.id=access.order_line_id and line.organization_id=access.organization_id and line.order_id=notification.source_id
    join orders.order_customer_snapshots snapshot on snapshot.order_id=line.order_id and snapshot.organization_id=line.organization_id
    where notification.id=${input.notificationId}::uuid and notification.organization_id=${input.organizationId}::uuid
      and notification.notification_type='REVIEW_REQUEST' and notification.channel='EMAIL'
      and lower(trim(snapshot.email))=lower(trim(${input.recipient})) and lower(trim(notification.intended_recipient))=lower(trim(${input.recipient}))`.execute(
    db,
  );
  const row = result.rows[0];
  if (!row) return undefined;
  const token = decryptSecret(row.encrypted_token, input.encryptionKey);
  if (createHash('sha256').update(token).digest('hex') !== row.token_hash) return undefined;
  const link = new URL('/reviews/submit', row.storefront_base_url);
  link.searchParams.set('organizationId', input.organizationId);
  link.searchParams.set('token', token);
  return renderReviewInvitationEmail(link.toString(), input.copy);
}

export function renderReviewInvitationSms(link?: string) {
  const renderedText = `Maevelle: Please review your purchase. ${link ?? 'Secure review link omitted'}`;
  return { templateKey: 'review-request', templateVersion: 1, event: 'REVIEW_REQUEST', renderedText, ...estimateSmsLength(renderedText) };
}

export async function readReviewInvitationSms(db: Kysely<DatabaseSchema>, input: {
  notificationId: string; organizationId: string; recipient: string; encryptionKey: EncryptionKey;
}) {
  const result = await sql<{ encrypted_token: string; storefront_base_url: string; token_hash: string; phone: string | null; intended_recipient: string }>`select
      payload.encrypted_token,payload.storefront_base_url,access.token_hash,snapshot.normalized_phone phone,notification.intended_recipient
    from notifications.notifications notification
    join reviews.invitation_delivery_payloads payload on payload.source_event_id=notification.source_event_id and payload.organization_id=notification.organization_id and payload.expires_at>now()
    join reviews.review_access_tokens access on access.id=payload.access_token_id and access.organization_id=payload.organization_id and access.expires_at>now() and access.revoked_at is null and access.used_at is null and access.customer_id=notification.customer_id
    join orders.order_lines line on line.id=access.order_line_id and line.organization_id=access.organization_id and line.order_id=notification.source_id
    join orders.order_customer_snapshots snapshot on snapshot.order_id=line.order_id and snapshot.organization_id=line.organization_id
    where notification.id=${input.notificationId}::uuid and notification.organization_id=${input.organizationId}::uuid and notification.notification_type='REVIEW_REQUEST' and notification.channel='SMS'`.execute(db);
  const row = result.rows[0];
  if (!row) return undefined;
  const phone = normalizeBangladeshPhone(row.phone);
  if (!phone.valid || phone.normalized !== input.recipient || row.intended_recipient !== input.recipient) return undefined;
  const token = decryptSecret(row.encrypted_token, input.encryptionKey);
  if (createHash('sha256').update(token).digest('hex') !== row.token_hash) return undefined;
  const link = new URL('/reviews/submit', row.storefront_base_url);
  link.searchParams.set('organizationId', input.organizationId); link.searchParams.set('token', token);
  return renderReviewInvitationSms(link.toString());
}

export async function finishReviewInvitationChannel(db: Kysely<DatabaseSchema>, notificationId: string, organizationId: string) {
  await sql`update reviews.review_access_tokens access set invitation_sent_at=coalesce(access.invitation_sent_at,now())
    from reviews.invitation_delivery_payloads payload join notifications.notifications notification on notification.source_event_id=payload.source_event_id
    where notification.id=${notificationId}::uuid and payload.organization_id=${organizationId}::uuid and access.id=payload.access_token_id and access.organization_id=payload.organization_id`.execute(db);
  await sql`delete from reviews.invitation_delivery_payloads payload using notifications.notifications notification
    where notification.id=${notificationId}::uuid and payload.source_event_id=notification.source_event_id and payload.organization_id=${organizationId}::uuid
      and not exists (select 1 from notifications.notifications pending where pending.organization_id=payload.organization_id and pending.source_event_id=payload.source_event_id
        and pending.channel in ('EMAIL','SMS') and pending.status in ('QUEUED','PROCESSING','FAILED','UNKNOWN_PROVIDER_OUTCOME'))`.execute(db);
}
