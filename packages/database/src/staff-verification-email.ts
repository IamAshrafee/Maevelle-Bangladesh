import { createHash, timingSafeEqual } from 'node:crypto';
import { sql, type Kysely } from 'kysely';
import { decryptSecret, encryptSecret, type EncryptionKey } from '@maevelle/security';
import type { DatabaseSchema } from './index.js';
import type { TransactionalEmailCopy } from './email-templates.js';
import { securityEmailCopy } from './security-email-copy.js';
import { securityEmailVersion } from './email-template-versions.js';

export type StaffVerificationEmailType = 'IAM_EMAIL_VERIFICATION_CODE' | 'IAM_EMAIL_CHANGE_CODE';

export function isStaffVerificationEmailType(type: string): type is StaffVerificationEmailType {
  return type === 'IAM_EMAIL_VERIFICATION_CODE' || type === 'IAM_EMAIL_CHANGE_CODE';
}

export const staffVerificationEmailTemplates = [
  { key: 'staff-email-verification-code', version: 1, subject: 'Verify your Maevelle administrator email', description: 'Verification code for a staff email address.' },
  { key: 'staff-email-change-code', version: 1, subject: 'Confirm your new Maevelle administrator email', description: 'Verification code for a staff email change.' },
];

export function staffVerificationTemplateKey(type: StaffVerificationEmailType): string {
  return type === 'IAM_EMAIL_CHANGE_CODE' ? 'staff-email-change-code' : 'staff-email-verification-code';
}

export function renderStaffVerificationEmail(type: StaffVerificationEmailType, token?: string, custom?: TransactionalEmailCopy) {
  const template = custom ?? securityEmailCopy(type === 'IAM_EMAIL_CHANGE_CODE' ? 'staff-email-change-code' : 'staff-email-verification-code');
  const subject = template.subject;
  const code = token ?? 'Secure code omitted';
  const text = `${template.heading}\n\n${template.message}\n\nVerification code: ${code}\n\nIf you did not request this code, ignore this email.`;
  const safeCode = code.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  return { subject, text, html: `<h1>${escape(template.heading)}</h1><p>${escape(template.message).replace(/\r\n|\r|\n/g, '<br>')}</p><p>Verification code: <strong>${safeCode}</strong></p><p>If you did not request this code, ignore this email.</p>` };
}

export async function purgeExpiredStaffVerificationEmail(
  db: Kysely<DatabaseSchema>,
): Promise<void> {
  await sql`delete from notifications.staff_verification_email_payloads where expires_at <= now()`.execute(
    db,
  );
}

export function hashStaffVerificationToken(token: string): string {
  return `sha256:${createHash('sha256').update(token).digest('hex')}`;
}

export function matchesStaffVerificationToken(stored: string, token: string): boolean {
  // Existing requests used plaintext tokens; keep them valid until they expire.
  const candidate = stored.startsWith('sha256:') ? hashStaffVerificationToken(token) : token;
  const left = Buffer.from(stored);
  const right = Buffer.from(candidate);
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function enqueueStaffVerificationEmail(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    membershipId: string;
    userId: string;
    recipient: string;
    type: StaffVerificationEmailType;
    token: string;
    expiresAt: string;
    encryptionKey: EncryptionKey;
  },
) {
  const version = await securityEmailVersion(db, input.organizationId, staffVerificationTemplateKey(input.type));
  const snapshot = renderStaffVerificationEmail(input.type, undefined, version.copy);
  const result = await sql<{ id: string }>`
    insert into notifications.notifications
      (organization_id,notification_type,recipient_type,membership_id,channel,
       template_key,template_version,email_template_version_id,rendered_subject,rendered_body,intended_recipient,category,priority,status,
       queued_at,expires_at,source_domain,source_id)
    select ${input.organizationId}::uuid,${input.type},'MEMBERSHIP',membership.id,'EMAIL',
      ${staffVerificationTemplateKey(input.type)},${version.version},${version.id}::uuid,${snapshot.subject},${snapshot.text},${input.recipient},
      'SECURITY','HIGH','QUEUED',now(),${input.expiresAt}::timestamptz,'iam_auth',${input.userId}::uuid
    from iam.organization_memberships membership
    where membership.id=${input.membershipId}::uuid
      and membership.organization_id=${input.organizationId}::uuid
      and membership.user_id=${input.userId}::uuid and membership.status='ACTIVE'
    returning id::text
  `.execute(db);
  const notificationId = result.rows[0]?.id;
  if (!notificationId)
    throw new Error('An active membership is required for staff email verification.');
  await sql`insert into notifications.staff_verification_email_payloads
    (notification_id,encrypted_token,expires_at)
    values(${notificationId}::uuid,${encryptSecret(input.token, input.encryptionKey)},${input.expiresAt}::timestamptz)`.execute(
    db,
  );
}

export async function readStaffVerificationEmail(
  db: Kysely<DatabaseSchema>,
  input: {
    notificationId: string;
    userId: string;
    organizationId: string;
    recipient: string;
    type: StaffVerificationEmailType;
    encryptionKey: EncryptionKey;
    copy?: TransactionalEmailCopy;
  },
) {
  const identifier = `${input.type === 'IAM_EMAIL_CHANGE_CODE' ? 'email-change' : 'email-verification'}:${input.userId}`;
  const row = await sql<{
    encrypted_token: string;
    value: string;
    email_normalized: string;
    email_verified: boolean;
  }>`
    select payload.encrypted_token,verification.value,staff.email_normalized,staff.email_verified
    from notifications.staff_verification_email_payloads payload
    join notifications.notifications notification on notification.id=payload.notification_id
    join iam.organization_memberships membership on membership.id=notification.membership_id
      and membership.organization_id=notification.organization_id and membership.status='ACTIVE'
    join iam.users staff on staff.id=membership.user_id and staff.auth_realm='STAFF' and staff.status='ACTIVE'
    join iam.auth_verifications verification on verification.identifier=${identifier} and verification.expires_at>now()
    where payload.notification_id=${input.notificationId}::uuid and payload.expires_at>now()
      and notification.organization_id=${input.organizationId}::uuid
      and notification.source_id=${input.userId}::uuid and staff.id=${input.userId}::uuid
      and lower(notification.intended_recipient)=lower(${input.recipient})
    order by verification.created_at desc limit 1
  `.execute(db);
  const match = row.rows[0];
  if (!match) return undefined;
  const token = decryptSecret(match.encrypted_token, input.encryptionKey);
  if (input.type === 'IAM_EMAIL_VERIFICATION_CODE') {
    if (
      match.email_verified ||
      match.email_normalized !== input.recipient.toLowerCase() ||
      !matchesStaffVerificationToken(match.value, token)
    )
      return undefined;
  } else {
    let change: { token?: unknown; newEmail?: unknown };
    try {
      change = JSON.parse(match.value) as typeof change;
    } catch {
      return undefined;
    }
    if (
      typeof change.token !== 'string' ||
      !matchesStaffVerificationToken(change.token, token) ||
      change.newEmail !== input.recipient.toLowerCase()
    )
      return undefined;
  }
  return renderStaffVerificationEmail(input.type, token, input.copy);
}
