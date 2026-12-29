import { sql, type Kysely } from 'kysely';
import { encryptSecret, hmacSha256, type EncryptionKey } from '@maevelle/security';
import {
  emailButton,
  emailCallout,
  emailCodeSpotlight,
  emailEyebrow,
  emailFallbackUrl,
  emailHeading,
  emailInlineLink,
  emailMetaGrid,
  emailParagraph,
  emailSpacer,
  emailStack,
  formatEmailDateTime,
  renderEmailDocument,
  renderEmailText,
  sanitizeEmailAddress,
  sanitizeEmailUrl,
  textButton,
  textCallout,
  textCodeBlock,
  textKeyValue,
  toSafeHtml,
} from './email-ui/index.js';
import type { DatabaseSchema } from './index.js';
import { securityEmailCopy, type SecurityEmailKey } from './security-email-copy.js';
import { securityEmailVersion } from './email-template-versions.js';
import type { TransactionalEmailCopy } from './email-templates.js';
import { purgeExpiredShopperVerificationCodes } from './shopper-verification-code.js';

const templates = {
  SHOPPER_ACCOUNT_VERIFICATION: {
    key: 'shopper-account-verification',
    subject: 'Your Maevelle verification code',
    action: 'Verify email',
    eyebrow: 'Verification',
    preheader: 'Use this 6-digit code within 14 minutes to verify your Maevelle email address.',
    expiryMinutes: 14,
    message: 'Enter this 6-digit code on Maevelle to verify your email address.',
  },
  SHOPPER_EMAIL_CHANGE_VERIFICATION: {
    key: 'shopper-email-change-verification',
    subject: 'Confirm your new Maevelle sign-in email',
    action: 'Confirm email change',
    eyebrow: 'Account security',
    preheader: 'Confirm this email address within 15 minutes to update your Maevelle sign-in.',
    expiryMinutes: 15,
    message: 'Confirm this address to finish updating how you sign in to Maevelle.',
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
    preheader: 'Use this link within 14 minutes to choose a new password for your Maevelle account.',
    expiryMinutes: 14,
    message: 'Use the button below to choose a new password for your Maevelle account.',
  },
  SHOPPER_PASSWORD_CHANGED_NOTICE: {
    key: 'shopper-password-changed-notice',
    subject: 'Your Maevelle password was changed',
    action: 'View account',
    eyebrow: 'Security notice',
    preheader: 'Your Maevelle account password was updated.',
    expiryMinutes: 0,
    message: 'Your Maevelle account password was updated. Other active sessions were signed out.',
  },
  SHOPPER_NEW_DEVICE_SIGN_IN_NOTICE: {
    key: 'shopper-new-device-sign-in-notice',
    subject: 'New sign-in to your Maevelle account',
    action: 'Review active sessions',
    eyebrow: 'Security notice',
    preheader: 'A new browser or device signed in to your Maevelle account.',
    expiryMinutes: 0,
    message: 'Your Maevelle account was signed in from a browser or device we have not seen before.',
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
  readonly verificationCode?: string | null;
  readonly deviceLabel?: string | null;
  readonly methodLabel?: string | null;
  readonly occurredAt?: string | Date | null;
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
  const rawCode = context?.verificationCode?.trim() || null;
  const safeCode = rawCode && /^\d{6}$/.test(rawCode) ? rawCode : null;

  if (
    type === 'SHOPPER_EMAIL_CHANGED_NOTICE' ||
    type === 'SHOPPER_PASSWORD_CHANGED_NOTICE' ||
    type === 'SHOPPER_NEW_DEVICE_SIGN_IN_NOTICE'
  ) {
    const isPasswordChanged = type === 'SHOPPER_PASSWORD_CHANGED_NOTICE';
    const isNewDevice = type === 'SHOPPER_NEW_DEVICE_SIGN_IN_NOTICE';
    const formattedTime = context?.occurredAt
      ? formatEmailDateTime(context.occurredAt, { style: 'datetime' })
      : null;
    const metaEntries = [
      ...(context?.deviceLabel?.trim()
        ? [{ label: 'Device', value: context.deviceLabel.trim().slice(0, 120) }]
        : []),
      ...(context?.methodLabel?.trim()
        ? [{ label: 'Action', value: context.methodLabel.trim().slice(0, 80) }]
        : []),
      ...(formattedTime ? [{ label: 'Time (BST)', value: formattedTime }] : []),
    ];
    const targetPath = isNewDevice ? '/account/profile' : '/account';
    const buttonLabel = isNewDevice ? 'Review active sessions' : template.cta || 'View account';
    const warningText = isNewDevice
      ? 'If this was not you, change your password right away and sign out other sessions.'
      : isPasswordChanged
        ? 'If you did not make this change, reset your password immediately or contact Maevelle Support.'
        : 'If you did not make this change, contact Maevelle Support immediately.';

    const supportInstruction = safeSupport
      ? emailStack([
          toSafeHtml(`${warningText} Support: `),
          emailInlineLink(safeSupport, `mailto:${safeSupport}`),
          toSafeHtml('.'),
        ])
      : safeStorefront
        ? emailStack([
            toSafeHtml(`${warningText} `),
            emailInlineLink('Open Maevelle', `${safeStorefront.replace(/\/+$/, '')}${targetPath}`),
            toSafeHtml('.'),
          ])
        : warningText;

    const supportTextLine = safeSupport
      ? `${warningText} Support: ${safeSupport}.`
      : safeStorefront
        ? `${warningText} ${safeStorefront.replace(/\/+$/, '')}${targetPath}`
        : warningText;

    const footerNote = isNewDevice
      ? 'Security alert for your Maevelle account sign-in activity.'
      : isPasswordChanged
        ? 'Security alert confirming your Maevelle password update.'
        : 'Security alert confirming your Maevelle sign-in email update.';

    const body = emailStack([
      emailEyebrow(definition.eyebrow),
      emailHeading(template.heading),
      emailParagraph(template.message, { tone: 'muted', marginBottomPx: 20 }),
      metaEntries.length > 0 ? emailStack([emailMetaGrid(metaEntries), emailSpacer(20)]) : null,
      emailCallout({
        tone: 'warning',
        title: isNewDevice ? 'Was this you?' : 'Did you make this change?',
        body: supportInstruction,
      }),
      safeStorefront
        ? emailStack([
            emailSpacer(24),
            emailButton({
              label: buttonLabel,
              href: `${safeStorefront.replace(/\/+$/, '')}${targetPath}`,
              variant: 'outline',
            }),
          ])
        : safeSupport
          ? emailStack([
              emailSpacer(24),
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
        metaEntries.length > 0
          ? textKeyValue(metaEntries.map((entry) => ({ label: entry.label, value: entry.value })))
          : null,
        textCallout(isNewDevice ? 'Was this you?' : 'Did you make this change?', supportTextLine),
        safeStorefront
          ? textButton(buttonLabel, `${safeStorefront.replace(/\/+$/, '')}${targetPath}`)
          : safeSupport
            ? textButton('Contact support', `mailto:${safeSupport}`)
            : null,
      ],
      footerNote,
      ...(safeSupport ? { supportEmail: safeSupport } : {}),
      ...(safeStorefront ? { storefrontUrl: safeStorefront } : {}),
    });

    const doc = renderEmailDocument({
      title: template.subject,
      preheader: definition.preheader,
      headerTag: definition.eyebrow,
      body,
      text,
      footerNote,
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

  const expiryText = `This ${safeCode ? 'code and link expire' : 'link expires'} in ${definition.expiryMinutes} minutes. If you did not request this email, you can safely ignore it.`;
  const body = emailStack([
    emailEyebrow(definition.eyebrow),
    emailHeading(template.heading),
    emailParagraph(template.message, { tone: 'muted', marginBottomPx: safeCode ? 20 : 24 }),
    safeCode
      ? emailStack([
          emailCodeSpotlight({
            code: safeCode,
            label: 'Verification code',
            expiresNote: `Expires in ${definition.expiryMinutes} minutes`,
          }),
          emailSpacer(22),
        ])
      : null,
    safeActionUrl
      ? emailStack([
          safeCode
            ? emailParagraph('Or verify directly using the link below:', {
                tone: 'subtle',
                size: 'sm',
                marginBottomPx: 12,
              })
            : null,
          emailButton({
            label: template.cta,
            href: safeActionUrl,
            variant: safeCode ? 'outline' : 'primary',
          }),
          emailSpacer(22),
          emailFallbackUrl(safeActionUrl),
        ])
      : !safeCode
        ? emailCallout({
            tone: 'neutral',
            title: template.cta,
            body: 'Secure verification payload omitted from stored delivery history.',
          })
        : null,
    emailSpacer(18),
    emailParagraph(expiryText, { tone: 'subtle', size: 'sm', marginBottomPx: 0 }),
  ]);

  const text = renderEmailText({
    eyebrow: definition.eyebrow,
    body: [
      template.heading,
      template.message,
      safeCode ? textCodeBlock(safeCode, 'Verification code') : null,
      safeActionUrl
        ? textButton(safeCode ? 'Or verify via link' : template.cta, safeActionUrl)
        : !safeCode
          ? `${template.cta} (secure link omitted)`
          : null,
      expiryText,
    ],
    footerNote: 'Transactional security email from Maevelle.',
    ...(safeSupport ? { supportEmail: safeSupport } : {}),
    ...(safeStorefront ? { storefrontUrl: safeStorefront } : {}),
  });

  const doc = renderEmailDocument({
    title: template.subject,
    preheader: safeCode
      ? `Your Maevelle verification code expires in ${definition.expiryMinutes} minutes.`
      : definition.preheader,
    headerTag: definition.eyebrow,
    body,
    text,
    footerNote: 'Transactional security email from Maevelle.',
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
  await purgeExpiredShopperVerificationCodes(db);
}

export async function enqueueShopperAuthEmail(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    userId: string;
    recipient: string;
    type: 'SHOPPER_ACCOUNT_VERIFICATION' | 'SHOPPER_PASSWORD_RESET';
    link: string;
    verificationCode?: string;
    key: EncryptionKey;
    expiresAt: Date;
    idempotencySecret: string;
    actorId?: string;
  },
) {
  const encrypted = encryptSecret(input.link, input.key);
  const encryptedCode = input.verificationCode
    ? encryptSecret(input.verificationCode, input.key)
    : null;
  const digest = hmacSha256(
    input.idempotencySecret,
    input.verificationCode ? `${input.link}:${input.verificationCode}` : input.link,
  );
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
      (notification_id,encrypted_link,encrypted_code,expires_at) values(${id}::uuid,${encrypted},${encryptedCode},${input.expiresAt})`.execute(
      tx,
    );
    await sql`insert into notifications.delivery_events(organization_id,notification_id,event_type,source,metadata)
      values(${input.organizationId}::uuid,${id}::uuid,'QUEUED','APPLICATION','{}'::jsonb)`.execute(
      tx,
    );
  });
}

/**
 * Enqueues a mandatory, secret-free security alert email for shopper password
 * updates or new-device sign-ins (deduplicated per hour for new-device notices).
 */
export async function enqueueShopperSecurityNotice(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    userId: string;
    type: 'SHOPPER_PASSWORD_CHANGED_NOTICE' | 'SHOPPER_NEW_DEVICE_SIGN_IN_NOTICE';
    deviceLabel?: string | undefined;
    methodLabel?: string | undefined;
    occurredAt?: Date | undefined;
    dedupeKey: string;
    storefrontUrl?: string | null;
    supportEmail?: string | null;
  },
): Promise<void> {
  const occurredAt = input.occurredAt ?? new Date();
  await db.transaction().execute(async (tx) => {
    const version = await securityEmailVersion(tx, input.organizationId, templates[input.type].key);
    const rendered = renderShopperAuthEmail(input.type, undefined, version.copy, {
      ...(input.deviceLabel ? { deviceLabel: input.deviceLabel } : {}),
      ...(input.methodLabel ? { methodLabel: input.methodLabel } : {}),
      ...(input.storefrontUrl ? { storefrontUrl: input.storefrontUrl } : {}),
      ...(input.supportEmail ? { supportEmail: input.supportEmail } : {}),
      occurredAt,
    });
    const priority = input.type === 'SHOPPER_PASSWORD_CHANGED_NOTICE' ? 'HIGH' : 'NORMAL';
    const metadataJson = JSON.stringify({
      ...(input.deviceLabel ? { deviceLabel: input.deviceLabel.slice(0, 120) } : {}),
      ...(input.methodLabel ? { methodLabel: input.methodLabel.slice(0, 80) } : {}),
    });
    const created = await sql<{ id: string }>`
      insert into notifications.notifications(
        organization_id,notification_type,recipient_type,customer_id,channel,template_key,
        template_version,email_template_version_id,rendered_subject,rendered_body,rendered_html,intended_recipient,
        category,priority,status,trigger_type,idempotency_key,
        queued_at,expires_at,source_domain,source_id
      )
      select ${input.organizationId}::uuid,${input.type},'CUSTOMER',account.customer_id,'EMAIL',
        ${rendered.templateKey},${version.version},${version.id}::uuid,${rendered.subject},${rendered.text},${rendered.html},
        shopper.email,'SECURITY',${priority},'QUEUED','AUTOMATIC',
        ${`shopper-security:${input.organizationId}:${input.dedupeKey}`},
        now(),now()+interval '24 hours','shopper_auth',shopper.id
      from iam.users shopper
      left join customers.customer_accounts account
        on account.organization_id=shopper.shopper_organization_id and account.user_id=shopper.id
      where shopper.id=${input.userId}::uuid and shopper.auth_realm='SHOPPER'
        and shopper.shopper_organization_id=${input.organizationId}::uuid
        and shopper.status='ACTIVE' and shopper.email_verified=true
      on conflict(idempotency_key) do nothing returning id::text`.execute(tx);
    const id = created.rows[0]?.id;
    if (!id) return;
    await sql`insert into notifications.delivery_events(organization_id,notification_id,event_type,source,metadata)
      values(${input.organizationId}::uuid,${id}::uuid,'QUEUED','APPLICATION',${metadataJson}::jsonb)`.execute(
      tx,
    );
  });
}
