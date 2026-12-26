import { sql, type Kysely } from 'kysely';
import { encryptSecret, hmacSha256, type EncryptionKey } from '@maevelle/security';
import {
  emailButton,
  emailCallout,
  emailEyebrow,
  emailFallbackUrl,
  emailHeading,
  emailInlineLink,
  emailParagraph,
  emailSpacer,
  emailStack,
  renderEmailDocument,
  renderEmailText,
  sanitizeEmailAddress,
  sanitizeEmailUrl,
  textButton,
  textCallout,
  toSafeHtml,
} from './email-ui/index.js';
import type { DatabaseSchema } from './index.js';
import { securityEmailCopy, type SecurityEmailKey } from './security-email-copy.js';
import { securityEmailVersion } from './email-template-versions.js';
import type { TransactionalEmailCopy } from './email-templates.js';

const templates = {
  SHOPPER_ACCOUNT_VERIFICATION: {
    key: 'shopper-account-verification',
    subject: 'Verify your Maevelle account',
    action: 'Verify email',
    eyebrow: 'Verify email',
    preheader: 'Confirm your email address to activate your Maevelle account.',
    expiryMinutes: 14,
    message: 'Confirm your email address to finish creating your account.',
  },
  SHOPPER_EMAIL_CHANGE_VERIFICATION: {
    key: 'shopper-email-change-verification',
    subject: 'Confirm your new Maevelle sign-in email',
    action: 'Confirm email change',
    eyebrow: 'Account security',
    preheader: 'Confirm your new email address to update your Maevelle sign-in.',
    expiryMinutes: 15,
    message: 'Confirm this email address to change how you sign in to Maevelle.',
  },
  SHOPPER_EMAIL_CHANGED_NOTICE: {
    key: 'shopper-email-changed-notice',
    subject: 'Your Maevelle sign-in email changed',
    action: '',
    eyebrow: 'Security notice',
    preheader: 'Your Maevelle sign-in email address was updated.',
    expiryMinutes: 0,
    message:
      'Your sign-in email was changed. If you did not make this change, contact Maevelle Support immediately.',
  },
  SHOPPER_PASSWORD_RESET: {
    key: 'shopper-password-reset',
    subject: 'Reset your Maevelle password',
    action: 'Reset password',
    eyebrow: 'Password reset',
    preheader: 'Use this secure link to choose a new password for your Maevelle account.',
    expiryMinutes: 14,
    message: 'Choose a new password for your Maevelle account.',
  },
} as const;

export type ShopperEmailType = keyof typeof templates;
export function isShopperEmailType(value: string): value is ShopperEmailType {
  return Object.hasOwn(templates, value);
}
export function shopperEmailTemplateKey(type: ShopperEmailType): string {
  return templates[type].key;
}

export const shopperEmailTemplates = Object.values(templates).map((template) => ({
  key: template.key,
  version: 1,
  subject: template.subject,
  description: template.message,
}));

export interface ShopperAuthEmailContext {
  readonly supportEmail?: string | null;
  readonly storefrontUrl?: string | null;
}

export function renderShopperAuthEmail(
  type: ShopperEmailType,
  link?: string,
  custom?: TransactionalEmailCopy,
  context?: ShopperAuthEmailContext,
) {
  const definition = templates[type];
  const template = custom ?? securityEmailCopy(definition.key as SecurityEmailKey);
  const safeSupport = sanitizeEmailAddress(context?.supportEmail);
  const safeStorefront = sanitizeEmailUrl(context?.storefrontUrl);
  const safeActionUrl = link ? sanitizeEmailUrl(link) : null;

  if (type === 'SHOPPER_EMAIL_CHANGED_NOTICE') {
    const supportInstruction = safeSupport
      ? emailStack([
          toSafeHtml('If you did not make this change, please contact Maevelle Support immediately at '),
          emailInlineLink(safeSupport, `mailto:${safeSupport}`),
          toSafeHtml('.'),
        ])
      : safeStorefront
        ? emailStack([
            toSafeHtml('If you did not make this change, please visit '),
            emailInlineLink('Maevelle Support', safeStorefront),
            toSafeHtml(' immediately to secure your account.'),
          ])
        : 'If you did not make this change, please contact Maevelle Support immediately.';

    const supportTextLine = safeSupport
      ? `If you did not make this change, contact Maevelle Support immediately at ${safeSupport}.`
      : safeStorefront
        ? `If you did not make this change, visit Maevelle Support immediately: ${safeStorefront}`
        : 'If you did not make this change, contact Maevelle Support through the Storefront immediately.';

    const body = emailStack([
      emailEyebrow(definition.eyebrow),
      emailHeading(template.heading),
      emailParagraph(template.message, { tone: 'muted' }),
      emailCallout({
        tone: 'warning',
        title: 'Did you make this change?',
        body: supportInstruction,
      }),
      safeStorefront
        ? emailStack([
            emailSpacer(22),
            emailButton({
              label: template.cta || 'View account',
              href: `${safeStorefront.replace(/\/+$/, '')}/account`,
              variant: 'outline',
            }),
          ])
        : safeSupport
          ? emailStack([
              emailSpacer(22),
              emailButton({
                label: 'Contact support',
                href: `mailto:${safeSupport}`,
                variant: 'outline',
              }),
            ])
          : null,
    ]);

    const text = renderEmailText({
      eyebrow: definition.eyebrow,
      body: [
        template.heading,
        template.message,
        textCallout('Did you make this change?', supportTextLine),
        safeStorefront
          ? textButton(template.cta || 'View account', `${safeStorefront.replace(/\/+$/, '')}/account`)
          : safeSupport
            ? textButton('Contact support', `mailto:${safeSupport}`)
            : null,
      ],
      footerNote: 'You received this security alert because your Maevelle sign-in email changed.',
      ...(safeSupport ? { supportEmail: safeSupport } : {}),
      ...(safeStorefront ? { storefrontUrl: safeStorefront } : {}),
    });

    const doc = renderEmailDocument({
      title: template.subject,
      preheader: definition.preheader,
      headerTag: definition.eyebrow,
      body,
      text,
      footerNote: 'You received this security alert because your Maevelle sign-in email changed.',
      ...(safeSupport ? { supportEmail: safeSupport } : {}),
      ...(safeStorefront ? { storefrontUrl: safeStorefront } : {}),
    });

    return {
      templateKey: definition.key,
      templateVersion: 1,
      subject: template.subject,
      text: doc.text,
      html: doc.html,
    };
  }

  const expiryText = `This link expires in ${definition.expiryMinutes} minutes. If you did not request this email, you can safely ignore it.`;
  const body = emailStack([
    emailEyebrow(definition.eyebrow),
    emailHeading(template.heading),
    emailParagraph(template.message, { tone: 'muted', marginBottomPx: 22 }),
    safeActionUrl
      ? emailStack([
          emailButton({ label: template.cta, href: safeActionUrl, variant: 'primary' }),
          emailSpacer(20),
          emailFallbackUrl(safeActionUrl),
        ])
      : emailCallout({
          tone: 'info',
          title: template.cta,
          body: `${template.cta} (secure link omitted from stored history)`,
        }),
    emailSpacer(20),
    emailCallout({
      tone: 'neutral',
      title: 'Security reminder',
      body: expiryText,
    }),
  ]);

  const text = renderEmailText({
    eyebrow: definition.eyebrow,
    body: [
      template.heading,
      template.message,
      safeActionUrl ? textButton(template.cta, safeActionUrl) : `${template.cta} (secure link omitted)`,
      expiryText,
    ],
    footerNote: 'This is a transactional security email from Maevelle.',
    ...(safeSupport ? { supportEmail: safeSupport } : {}),
    ...(safeStorefront ? { storefrontUrl: safeStorefront } : {}),
  });

  const doc = renderEmailDocument({
    title: template.subject,
    preheader: definition.preheader,
    headerTag: definition.eyebrow,
    body,
    text,
    footerNote: 'This is a transactional security email from Maevelle.',
    ...(safeSupport ? { supportEmail: safeSupport } : {}),
    ...(safeStorefront ? { storefrontUrl: safeStorefront } : {}),
  });

  return {
    templateKey: definition.key,
    templateVersion: 1,
    subject: template.subject,
    text: doc.text,
    html: doc.html,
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
  const encrypted = encryptSecret(input.link, input.key);
  const digest = hmacSha256(input.idempotencySecret, input.link);
  return db.transaction().execute(async (tx) => {
    const version = await securityEmailVersion(tx, input.organizationId, templates[input.type].key);
    const snapshot = renderShopperAuthEmail(input.type, undefined, version.copy);
    const created = await sql<{ id: string }>`
      insert into notifications.notifications(
        organization_id,notification_type,recipient_type,customer_id,channel,template_key,
        template_version,email_template_version_id,rendered_subject,rendered_body,rendered_html,intended_recipient,
        category,priority,status,trigger_type,triggered_by_actor_id,idempotency_key,
        queued_at,expires_at,source_domain,source_id
      )
      select ${input.organizationId}::uuid,${input.type},'CUSTOMER',account.customer_id,'EMAIL',
        ${snapshot.templateKey},${version.version},${version.id}::uuid,${snapshot.subject},${snapshot.text},${snapshot.html},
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
