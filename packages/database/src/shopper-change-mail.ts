import { sql, type Kysely } from 'kysely';
import { encryptSecret, hmacSha256, type EncryptionKey } from '@maevelle/security';
import type { DatabaseSchema } from './index.js';
import { renderShopperAuthEmail, shopperEmailTemplateKey } from './shopper-auth-email.js';
import { securityEmailVersion } from './email-template-versions.js';

export type ShopperEmailChangeDelivery = {
  link?: string;
  key: EncryptionKey;
  idempotencySecret: string;
};

export async function enqueueShopperEmailChange(
  tx: Kysely<DatabaseSchema>,
  owner: { organizationId: string; customerId: string; userId: string },
  change: { id: string; oldEmail: string; newEmail: string; expiresAt: Date },
  type: 'SHOPPER_EMAIL_CHANGE_VERIFICATION' | 'SHOPPER_EMAIL_CHANGED_NOTICE',
  delivery: ShopperEmailChangeDelivery,
) {
  const notice = type === 'SHOPPER_EMAIL_CHANGED_NOTICE';
  const version = await securityEmailVersion(tx, owner.organizationId, shopperEmailTemplateKey(type));
  const snapshot = renderShopperAuthEmail(type, undefined, version.copy);
  const digest = hmacSha256(delivery.idempotencySecret, type + ':' + change.id);
  const expiry = notice ? new Date(Date.now() + 24 * 60 * 60 * 1000) : change.expiresAt;
  const created = await sql<{ id: string }>`
    insert into notifications.notifications(
      organization_id,notification_type,recipient_type,customer_id,channel,template_key,
      template_version,email_template_version_id,rendered_subject,rendered_body,rendered_html,intended_recipient,
      category,priority,status,trigger_type,idempotency_key,queued_at,expires_at,source_domain,source_id,shopper_email_change_id
    ) values (
      ${owner.organizationId},${type},'CUSTOMER',${owner.customerId},'EMAIL',
      ${snapshot.templateKey},${version.version},${version.id}::uuid,${snapshot.subject},${snapshot.text},${snapshot.html},
      ${notice ? change.oldEmail : change.newEmail},'SECURITY','HIGH','QUEUED','AUTOMATIC',
      ${'shopper-auth:' + owner.organizationId + ':' + digest},now(),${expiry},'shopper_auth',${owner.userId},${change.id}
    ) on conflict(idempotency_key) do nothing returning id`.execute(tx);
  const id = created.rows[0]?.id;
  if (!id) return;
  if (!notice) {
    if (!delivery.link) throw new Error('Email confirmation link is required.');
    const encrypted = encryptSecret(delivery.link, delivery.key);
    await sql`insert into notifications.shopper_auth_email_payloads(notification_id,encrypted_link,expires_at)
      values(${id},${encrypted},${expiry})`.execute(tx);
  }
  await sql`insert into notifications.delivery_events(organization_id,notification_id,event_type,source,metadata)
    values(${owner.organizationId},${id},'QUEUED','APPLICATION','{}'::jsonb)`.execute(tx);
}

export async function readShopperEmailChangeDelivery(
  db: Kysely<DatabaseSchema>,
  input: {
    notificationId: string;
    requestId: string;
    userId: string;
    organizationId: string;
    recipient: string;
    notice: boolean;
  },
) {
  return (
    await sql<{ encrypted_link: string | null }>`select p.encrypted_link
    from iam.shopper_email_changes change join iam.users shopper on shopper.id=change.user_id
    left join notifications.shopper_auth_email_payloads p on p.notification_id=${input.notificationId}::uuid and p.expires_at>now()
    where change.id=${input.requestId}::uuid and change.organization_id=${input.organizationId}::uuid
      and change.user_id=${input.userId}::uuid
      and shopper.auth_realm='SHOPPER' and shopper.shopper_organization_id=change.organization_id
      and (${input.notice} and change.completed_at is not null and change.old_email=lower(${input.recipient}) or
        not ${input.notice} and p.encrypted_link is not null and change.closed_at is null
        and change.expires_at>now() and change.new_email=lower(${input.recipient})
        and shopper.status='ACTIVE' and shopper.email_verified and shopper.email_normalized=change.old_email
        and shopper.shopper_session_version=change.session_version)`.execute(db)
  ).rows[0];
}
