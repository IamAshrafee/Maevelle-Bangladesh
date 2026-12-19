import { createHash, timingSafeEqual } from 'node:crypto';
import { sql, type Kysely } from 'kysely';
import { decryptSecret, encryptSecret, type EncryptionKey } from '@maevelle/security';
import type { DatabaseSchema } from './index.js';

export type StaffVerificationEmailType = 'IAM_EMAIL_VERIFICATION_CODE' | 'IAM_EMAIL_CHANGE_CODE';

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
  const subject =
    input.type === 'IAM_EMAIL_CHANGE_CODE'
      ? 'Confirm your new Maevelle administrator email'
      : 'Verify your Maevelle administrator email';
  const result = await sql<{ id: string }>`
    insert into notifications.notifications
      (organization_id,notification_type,recipient_type,membership_id,channel,
       rendered_subject,rendered_body,intended_recipient,category,priority,status,
       queued_at,expires_at,source_domain,source_id)
    select ${input.organizationId}::uuid,${input.type},'MEMBERSHIP',membership.id,'EMAIL',
      ${subject},'A verification code is available for this account.',${input.recipient},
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
  const subject =
    input.type === 'IAM_EMAIL_CHANGE_CODE'
      ? 'Confirm your new Maevelle administrator email'
      : 'Verify your Maevelle administrator email';
  const text = `Your Maevelle verification code is: ${token}\n\nIf you did not request this code, ignore this email.`;
  const safeToken = token.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return {
    subject,
    text,
    html: `<p>Your Maevelle verification code is:</p><p><strong>${safeToken}</strong></p><p>If you did not request this code, ignore this email.</p>`,
  };
}
