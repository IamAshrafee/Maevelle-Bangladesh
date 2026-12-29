import type { RuntimeConfig } from '@maevelle/config';
import { sql, type DatabaseClient } from '@maevelle/database';
import { enqueueShopperAuthEmail, enqueueShopperSecurityNotice } from '@maevelle/database/notifications';
import { resolveEmailSettings, resolveOrganizationEmailSender } from '@maevelle/database/settings';
import { resolveStorefrontContext } from '@maevelle/database/storefront';
import type { ShopperAuthEmailSender } from './shopper-auth.js';
import { SHOPPER_AUTH_LINK_COPY_MINUTES } from './shopper-auth.js';

export async function shopperEmailReady(
  config: RuntimeConfig,
  database: DatabaseClient,
  organizationId?: string,
) {
  if (
    !config.emailEnabled ||
    config.emailProvider !== 'resend' ||
    !config.resendApiKey ||
    config.emailTestRecipientOverride ||
    new URL(config.storefrontBaseUrl).protocol !== 'https:'
  )
    return false;
  const storefront = await resolveStorefrontContext(database.db, config.storefrontOrganizationCode);
  if (!storefront || (organizationId && storefront.organizationId !== organizationId)) return false;
  const { settings } = await resolveEmailSettings(database.db, storefront.organizationId, config);
  if (
    !settings.enabled ||
    settings.provider !== 'resend' ||
    settings.testRecipientOverride
  )
    return false;
  try {
    await resolveOrganizationEmailSender(database.db, storefront.organizationId, {
      fromName: config.emailFromName,
      fromAddress: config.emailFromAddress,
      replyTo: config.emailReplyTo,
    }, 'accounts');
  } catch {
    return false;
  }
  const control = await sql`select 1 from platform.operational_controls
    where organization_id=${storefront.organizationId}::uuid
      and control_key='email_delivery_enabled' and not enabled`.execute(database.db);
  return !control.rows.length;
}

export function createShopperAuthEmailSender(
  config: RuntimeConfig,
  database: DatabaseClient,
  actorId?: string,
): ShopperAuthEmailSender {
  return async ({ to, kind, organizationId, userId, url, verificationCode }) => {
    if (kind !== 'verification' && kind !== 'reset') return;
    if (
      config.emailEnvironment !== 'production' &&
      !config.emailAllowedTestRecipients.includes(to.toLowerCase())
    )
      return;
    const source = new URL(url);
    const endpoint = source.pathname.slice(source.pathname.indexOf('/shopper-auth/'));
    if (!endpoint.startsWith('/shopper-auth/')) throw new Error('Invalid shopper email endpoint.');
    const link = new URL(`/api${endpoint}`, config.storefrontBaseUrl);
    const token = source.searchParams.get('token');
    if (kind === 'verification' && token) link.searchParams.set('token', token);
    await enqueueShopperAuthEmail(database.db, {
      organizationId,
      userId,
      recipient: to,
      type: kind === 'verification' ? 'SHOPPER_ACCOUNT_VERIFICATION' : 'SHOPPER_PASSWORD_RESET',
      link: link.href,
      ...(verificationCode ? { verificationCode } : {}),
      key: { id: 'runtime-auth-key', value: Buffer.from(config.authEncryptionKey, 'base64') },
      expiresAt: new Date(Date.now() + SHOPPER_AUTH_LINK_COPY_MINUTES * 60_000),
      idempotencySecret: config.betterAuthSecret,
      ...(actorId ? { actorId } : {}),
    });
  };
}

export async function dispatchShopperSecurityNotice(
  config: RuntimeConfig,
  database: DatabaseClient,
  input: {
    organizationId: string;
    userId: string;
    type: 'SHOPPER_PASSWORD_CHANGED_NOTICE' | 'SHOPPER_NEW_DEVICE_SIGN_IN_NOTICE';
    deviceLabel?: string | undefined;
    methodLabel?: string | undefined;
    dedupeKey: string;
  },
): Promise<void> {
  if (config.emailEnvironment !== 'production' && config.nodeEnv !== 'test') {
    const recipientRow = (
      await sql<{ email_normalized: string }>`
        select email_normalized from iam.users where id = ${input.userId}::uuid
      `.execute(database.db)
    ).rows[0];
    if (
      !recipientRow ||
      !config.emailAllowedTestRecipients.includes(recipientRow.email_normalized)
    ) {
      return;
    }
  }
  await enqueueShopperSecurityNotice(database.db, {
    organizationId: input.organizationId,
    userId: input.userId,
    type: input.type,
    deviceLabel: input.deviceLabel,
    methodLabel: input.methodLabel,
    dedupeKey: input.dedupeKey,
    storefrontUrl: config.storefrontBaseUrl,
    supportEmail: config.emailReplyTo || null,
  });
}
