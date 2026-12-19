import { afterAll, describe, expect, it } from 'vitest';
import fastify from 'fastify';
import { parseConfig } from '@maevelle/config';
import { createDatabase, sql } from '@maevelle/database';
import { createOrganization } from '@maevelle/database/platform';
import { deliverPendingEmails, getEmailNotification, ingestResendWebhook } from '@maevelle/database/notifications';
import type { createAuth } from '../auth/auth.js';
import { shopperEmailReady } from '../auth/shopper-email.js';
import { registerNotificationRoutes } from './notifications.js';

const database = createDatabase({ connectionString: process.env.TEST_DATABASE_URL!, maxConnections: 3 });
afterAll(async () => database.close());

describe('production email test authorization', () => {
  it('requires an approved recipient, synthetic data, an audit reason, and permission', async () => {
    const organizationCode = `email-api-${crypto.randomUUID().slice(0, 8)}`;
    const organization = await createOrganization(database.db, {
      code: organizationCode,
      displayName: 'Email API test',
      timezone: 'UTC',
      defaultLocale: 'en',
      defaultCurrency: 'BDT',
    });
    const email = `operator-${crypto.randomUUID()}@example.test`;
    const user = await sql<{ id: string }>`insert into iam.users(name,email,email_normalized)
      values('Email operator',${email},${email}) returning id`.execute(database.db);
    await sql`insert into iam.organization_memberships
      (organization_id,user_id,membership_type,status,activated_at)
      values(${organization.id},${user.rows[0]!.id}::uuid,'OWNER','ACTIVE',now())`.execute(database.db);
    const base = parseConfig({
      DATABASE_URL: process.env.TEST_DATABASE_URL!,
      BETTER_AUTH_SECRET: 'a'.repeat(32),
      AUTH_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
    });
    const config = {
      ...base,
      nodeEnv: 'production' as const,
      emailEnvironment: 'production' as const,
      emailEnabled: true,
      emailProvider: 'resend' as const,
      emailFromAddress: 'orders@example.test',
      emailFromName: 'Maevelle',
      emailReplyTo: 'support@example.test',
      resendApiKey: 're_test_key',
      resendWebhookSecret: 'whsec_test_key',
      storefrontOrganizationCode: organizationCode,
      storefrontBaseUrl: 'https://example.test',
      emailAllowedTestRecipients: ['approved@example.test'],
    };
    expect(await shopperEmailReady(config, database, organization.id)).toBe(true);
    await sql`insert into settings.runtime_settings(organization_id,module,setting_key,value_json)
      values(${organization.id}::uuid,'email','email.fromName',${JSON.stringify('Custom Shop')}::jsonb)`.execute(database.db);
    expect(await shopperEmailReady(config, database, organization.id)).toBe(true);
    await sql`update settings.runtime_settings set value_json=${JSON.stringify('Unsafe\nSender')}::jsonb
      where organization_id=${organization.id}::uuid and setting_key='email.fromName'`.execute(database.db);
    expect(await shopperEmailReady(config, database, organization.id)).toBe(false);
    await sql`delete from settings.runtime_settings where organization_id=${organization.id}::uuid and setting_key='email.fromName'`.execute(database.db);
    const app = fastify();
    let sessionUserId = user.rows[0]!.id;
    const auth = {
      api: { getSession: async () => ({ user: { id: sessionUserId } }) },
    } as unknown as ReturnType<typeof createAuth>;
    registerNotificationRoutes(app, database, auth, config);
    const payload = {
      notificationType: 'ORDER_CONFIRMED',
      testRecipient: 'approved@example.test',
      reason: 'Verify delivery',
    };
    try {
      const deniedRecipient = await app.inject({
        method: 'POST',
        url: '/admin/email/test-send',
        payload: { ...payload, testRecipient: 'other@example.test' },
      });
      expect(deniedRecipient.statusCode).toBe(422);
      const deniedOrder = await app.inject({
        method: 'POST',
        url: '/admin/email/test-send',
        payload: { ...payload, orderId: crypto.randomUUID() },
      });
      expect(deniedOrder.statusCode).toBe(422);
      const otherOrganization = await createOrganization(database.db, {
        code: `other-email-${crypto.randomUUID().slice(0, 8)}`,
        displayName: 'Other organization',
        timezone: 'UTC',
        defaultLocale: 'en',
        defaultCurrency: 'BDT',
      });
      const deniedOrganization = await app.inject({
        method: 'POST',
        url: '/admin/email/test-send',
        headers: { 'x-organization-id': otherOrganization.id },
        payload,
      });
      expect(deniedOrganization.statusCode).toBe(403);
      const missingReason = await app.inject({
        method: 'POST',
        url: '/admin/email/test-send',
        payload: { ...payload, reason: '' },
      });
      expect(missingReason.statusCode).toBe(400);
      const accepted = await app.inject({ method: 'POST', url: '/admin/email/test-send', payload });
      expect(accepted.statusCode, accepted.body).toBe(201);
      const notificationId = accepted.json().data.id as string;
      expect(notificationId).toBeTruthy();
      const providerMessageId = `test-${crypto.randomUUID()}`;
      const recipients: string[] = [];
      const deliveredCount = await deliverPendingEmails(database.db, {
        name: 'resend',
        effectiveRecipient: (recipient) => recipient,
        async send(request) {
          recipients.push(request.recipient);
          return { status: 'SENT', providerReference: providerMessageId };
        },
      }, 20, organization.id);
      expect(deliveredCount).toBe(1);
      expect(recipients).toEqual(['approved@example.test']);
      await ingestResendWebhook(database.db, {
        providerEventId: `event-${crypto.randomUUID()}`,
        type: 'email.delivered',
        data: { email_id: providerMessageId, to: ['approved@example.test'] },
        rawPayload: {
          type: 'email.delivered',
          data: { email_id: providerMessageId, to: ['approved@example.test'] },
        },
      });
      expect((await getEmailNotification(database.db, organization.id, notificationId)).status)
        .toBe('DELIVERED');
      const otherEmail = `other-${crypto.randomUUID()}@example.test`;
      const otherUser = await sql<{ id: string }>`insert into iam.users(name,email,email_normalized)
        values('Unprivileged member',${otherEmail},${otherEmail}) returning id`.execute(database.db);
      await sql`insert into iam.organization_memberships
        (organization_id,user_id,membership_type,status,activated_at)
        values(${organization.id},${otherUser.rows[0]!.id}::uuid,'STANDARD','ACTIVE',now())`.execute(database.db);
      sessionUserId = otherUser.rows[0]!.id;
      const deniedPermission = await app.inject({ method: 'POST', url: '/admin/email/test-send', payload });
      expect(deniedPermission.statusCode).toBe(403);
    } finally {
      await app.close();
    }
  });
});
