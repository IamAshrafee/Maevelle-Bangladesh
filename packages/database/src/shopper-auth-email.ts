import { sql, type Kysely } from 'kysely';
import { encryptSecret, hmacSha256, type EncryptionKey } from '@maevelle/security';
import type { DatabaseSchema } from './index.js';

const templates = {
  SHOPPER_ACCOUNT_VERIFICATION: {
    key: 'shopper-account-verification',
    subject: 'Verify your Maevelle account',
    action: 'Verify email',
    message: 'Confirm your email address to finish creating your account.',
  },
  SHOPPER_EMAIL_CHANGE_VERIFICATION: {
    key: 'shopper-email-change-verification',
    subject: 'Confirm your new Maevelle sign-in email',
    action: 'Confirm email change',
    message: 'Confirm this email address to change how you sign in to Maevelle.',
  },
  SHOPPER_EMAIL_CHANGED_NOTICE: {
    key: 'shopper-email-changed-notice',
    subject: 'Your Maevelle sign-in email changed',
    action: '',
    message:
      'Your sign-in email was changed. If you did not make this change, contact Maevelle Support through the Storefront immediately.',
  },
  SHOPPER_PASSWORD_RESET: {
    key: 'shopper-password-reset',
    subject: 'Reset your Maevelle password',
    action: 'Reset password',
    message: 'Choose a new password for your Maevelle account.',
  },
} as const;

export type ShopperEmailType = keyof typeof templates;
export function isShopperEmailType(value: string): value is ShopperEmailType {
  return Object.hasOwn(templates, value);
}

export const shopperEmailTemplates = Object.values(templates).map((template) => ({
  key: template.key,
  version: 1,
  subject: template.subject,
  description: template.message,
}));

export function renderShopperAuthEmail(type: ShopperEmailType, link?: string) {
  const template = templates[type];
  if (type === 'SHOPPER_EMAIL_CHANGED_NOTICE')
    return {
      templateKey: template.key,
      templateVersion: 1,
      subject: template.subject,
      text: template.message,
      html: `<p>${template.message}</p>`,
    };
  const safeLink = link?.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  const action = safeLink
    ? `<a href="${safeLink}">${template.action}</a>`
    : `${template.action} (secure link omitted)`;
  const footer =
    'This link expires in 15 minutes. If you did not request this email, you can ignore it.';
  return {
    templateKey: template.key,
    templateVersion: 1,
    subject: template.subject,
    text: [
      'Maevelle',
      template.message,
      link ?? `${template.action} (secure link omitted)`,
      footer,
    ].join('\n\n'),
    html: `<!doctype html><html><body style="font:16px/1.5 Arial,sans-serif;color:#25211d"><main style="max-width:560px;margin:auto;padding:24px"><h1>${template.subject}</h1><p>${template.message}</p><p>${action}</p><p>${footer}</p></main></body></html>`,
  };
}

export async function purgeExpiredShopperAuthEmail(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`delete from notifications.shopper_auth_email_payloads where expires_at<=now()`.execute(
    db,
  );
  await sql`delete from iam.shopper_auth_verifications where expires_at<=now()`.execute(db);
  await sql`delete from iam.shopper_email_changes where expires_at<now()-interval '7 days'`.execute(
    db,
  );
}

export async function enqueueShopperAuthEmail(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    userId: string;
    recipient: string;
    type: 'SHOPPER_ACCOUNT_VERIFICATION' | 'SHOPPER_PASSWORD_RESET';
    link: string;
    key: EncryptionKey;
    expiresAt: Date;
    idempotencySecret: string;
    actorId?: string;
  },
) {
  const snapshot = renderShopperAuthEmail(input.type);
  const encrypted = encryptSecret(input.link, input.key);
  const digest = hmacSha256(input.idempotencySecret, input.link);
  return db.transaction().execute(async (tx) => {
    const created = await sql<{ id: string }>`
      insert into notifications.notifications(
        organization_id,notification_type,recipient_type,customer_id,channel,template_key,
        template_version,rendered_subject,rendered_body,rendered_html,intended_recipient,
        category,priority,status,trigger_type,triggered_by_actor_id,idempotency_key,
        queued_at,expires_at,source_domain,source_id
      )
      select ${input.organizationId}::uuid,${input.type},'CUSTOMER',account.customer_id,'EMAIL',
        ${snapshot.templateKey},1,${snapshot.subject},${snapshot.text},${snapshot.html},
        shopper.email,'SECURITY','HIGH','QUEUED',${input.actorId ? 'MANUAL' : 'AUTOMATIC'},
        ${input.actorId ?? null}::uuid,${`shopper-auth:${input.organizationId}:${digest}`},
        now(),${input.expiresAt},'shopper_auth',shopper.id
      from iam.users shopper
      left join customers.customer_accounts account
        on account.organization_id=shopper.shopper_organization_id and account.user_id=shopper.id
      where shopper.id=${input.userId}::uuid and shopper.auth_realm='SHOPPER'
        and shopper.shopper_organization_id=${input.organizationId}::uuid
        and shopper.status='ACTIVE' and shopper.email_normalized=${input.recipient.toLowerCase()}
        and shopper.email_verified=${input.type === 'SHOPPER_PASSWORD_RESET'}
      on conflict(idempotency_key) do nothing returning id::text`.execute(tx);
    const id = created.rows[0]?.id;
    if (!id) return;
    await sql`insert into notifications.shopper_auth_email_payloads
      (notification_id,encrypted_link,expires_at) values(${id}::uuid,${encrypted},${input.expiresAt})`.execute(
      tx,
    );
    await sql`insert into notifications.delivery_events(organization_id,notification_id,event_type,source,metadata)
      values(${input.organizationId}::uuid,${id}::uuid,'QUEUED','APPLICATION','{}'::jsonb)`.execute(
      tx,
    );
  });
}
