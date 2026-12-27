import { afterAll, describe, expect, it } from 'vitest';
import fastify from 'fastify';
import { parseConfig } from '@maevelle/config';
import { createDatabase, sql } from '@maevelle/database';
import { createOrganization } from '@maevelle/database/platform';
import { invalidateSettingsCache } from '@maevelle/database/settings';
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
    await sql`insert into settings.runtime_settings(organization_id,module,setting_key,value_json)
      values(${organization.id}::uuid,'email','email.enabled','true'::jsonb)`.execute(database.db);
    invalidateSettingsCache(organization.id);
    const disabledApp = fastify();
    registerNotificationRoutes(disabledApp, database, auth, { ...config, emailEnabled: false });
    const disabledDiagnostics = await disabledApp.inject({ method: 'GET', url: '/admin/email/diagnostics' });
    expect(disabledDiagnostics.statusCode).toBe(200);
    expect(disabledDiagnostics.json().data.enabled).toBe(false);
    await disabledApp.close();
    await sql`delete from settings.runtime_settings where organization_id=${organization.id}::uuid and setting_key='email.enabled'`.execute(database.db);
    invalidateSettingsCache(organization.id);
    await sql`insert into notifications.organization_policy_overrides(organization_id,notification_type,channel,enabled,automatic_enabled,manual_allowed)
      values(${organization.id}::uuid,'ORDER_CONFIRMED','EMAIL',true,false,false)`.execute(database.db);
    const payload = {
      notificationType: 'ORDER_CONFIRMED',
      testRecipient: 'approved@example.test',
      reason: 'Verify delivery',
    };
    try {
      const templateCopy = { subject: 'Order {{orderNumber}}', heading: 'Thanks for your order', message: 'We are preparing it.', cta: 'View order' };
      const securityPreview = await app.inject({ method: 'POST', url: '/admin/email/templates/IAM_EMAIL_VERIFICATION_CODE/preview', payload: {} });
      expect(securityPreview.statusCode, securityPreview.body).toBe(200);
      expect(securityPreview.json().data.text).toContain('Secure code omitted');
      const reviewSmsPreview = await app.inject({ method: 'POST', url: '/admin/sms/templates/REVIEW_REQUEST/preview', payload: {} });
      expect(reviewSmsPreview.statusCode, reviewSmsPreview.body).toBe(200);
      expect(reviewSmsPreview.json().data.renderedText).toContain('Secure review link omitted');
      const staffNoticePreview = await app.inject({ method: 'POST', url: '/admin/email/templates/STAFF_SECURITY_NOTICE_PREVIEW/preview', payload: {} });
      expect(staffNoticePreview.statusCode, staffNoticePreview.body).toBe(200);
      expect(staffNoticePreview.json().data.text).toContain('Other active sessions were signed out');
      const securityCopy = { subject: 'Verify your account', heading: 'Welcome securely', message: 'Please check your account.', cta: 'Verify' };
      const securityDraft = await app.inject({ method: 'POST', url: '/admin/email/templates/staff-email-verification-code/versions', payload: securityCopy });
      expect(securityDraft.statusCode, securityDraft.body).toBe(200);
      const securityDraftPreview = await app.inject({ method: 'POST', url: '/admin/email/templates/IAM_EMAIL_VERIFICATION_CODE/preview', payload: { previewVersionId: securityDraft.json().data.id } });
      expect(securityDraftPreview.statusCode, securityDraftPreview.body).toBe(200);
      expect(securityDraftPreview.json().data.html).toContain('Welcome securely');
      expect(securityDraftPreview.json().data.text).toContain('Secure code omitted');
      const securityPublish = await app.inject({ method: 'POST', url: `/admin/email/templates/staff-email-verification-code/versions/${securityDraft.json().data.id}/publish`, payload: { reason: 'Publish tested security wording' } });
      expect(securityPublish.statusCode, securityPublish.body).toBe(200);
      const changedEmailPreview = await app.inject({ method: 'POST', url: '/admin/email/templates/SHOPPER_EMAIL_CHANGED_NOTICE/preview', payload: {} });
      expect(changedEmailPreview.statusCode, changedEmailPreview.body).toBe(200);
      const policyList = await app.inject({ method: 'GET', url: '/admin/email/policies' });
      expect(policyList.statusCode).toBe(200);
      expect(policyList.json().data.find((item: { notification_type: string }) => item.notification_type === 'REVIEW_REQUEST').template_supported).toBe(true);
      expect(policyList.json().data.find((item: { notification_type: string }) => item.notification_type === 'REVIEW_RESPONSE').template_supported).toBe(true);
      const draft = await app.inject({ method: 'POST', url: '/admin/email/templates/order-confirmed/versions', payload: templateCopy });
      expect(draft.statusCode, draft.body).toBe(200);
      const draftId = draft.json().data.id as string;
      const preview = await app.inject({ method: 'POST', url: '/admin/email/templates/ORDER_CONFIRMED/preview', payload: { fixtureKey: 'multi-item', previewVersionId: draftId } });
      expect(preview.statusCode, preview.body).toBe(200);
      expect(preview.json().data.html).toContain('Thanks for your order');
      const publish = await app.inject({ method: 'POST', url: `/admin/email/templates/order-confirmed/versions/${draftId}/publish`, payload: { reason: 'Publish reviewed copy' } });
      expect(publish.statusCode, publish.body).toBe(200);
      const summary = await app.inject({ method: 'GET', url: '/admin/email/templates' });
      expect(summary.json().data.find((item: { key: string }) => item.key === 'order-confirmed').version).toBe(2);
      const toggle = await app.inject({ method: 'PATCH', url: '/admin/email/policies/ORDER_CONFIRMED/enabled', payload: { enabled: false, reason: 'Verify channel controls' } });
      expect(toggle.statusCode, toggle.body).toBe(200);
      expect(toggle.json().data).toMatchObject({ enabled: false, automatic_enabled: false, manual_allowed: false });
      const restore = await app.inject({ method: 'PATCH', url: '/admin/email/policies/ORDER_CONFIRMED/enabled', payload: { enabled: true, reason: 'Restore channel' } });
      expect(restore.statusCode).toBe(200);
      await sql`delete from notifications.organization_policy_overrides where organization_id=${organization.id}::uuid and notification_type='ORDER_CONFIRMED' and channel='EMAIL'`.execute(database.db);
      const smsToggle = await app.inject({ method: 'PATCH', url: '/admin/sms/policies/ORDER_CONFIRMED/enabled', payload: { enabled: false, reason: 'Verify SMS channel controls' } });
      expect(smsToggle.statusCode, smsToggle.body).toBe(200);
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
      const deniedPolicyOrganization = await app.inject({ method: 'PATCH', url: '/admin/email/policies/ORDER_CONFIRMED/enabled', headers: { 'x-organization-id': otherOrganization.id }, payload: { enabled: false, reason: 'Cross-organization test' } });
      expect(deniedPolicyOrganization.statusCode).toBe(403);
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
      const senderProfiles = Object.fromEntries(['accounts', 'orders', 'team', 'support'].map((name) => [name, {
        fromName: `Maevelle ${name}`, fromAddress: `${name}@example.test`, replyTo: `${name}-replies@example.test`,
      }]));
      await sql`insert into settings.runtime_settings(organization_id,module,setting_key,value_json)
        values(${organization.id}::uuid,'email','email.senderIdentities',${JSON.stringify(senderProfiles)}::jsonb)`.execute(database.db);
      for (const senderIdentity of Object.keys(senderProfiles)) {
        const test = await app.inject({ method: 'POST', url: '/admin/email/test-send', payload: { ...payload, senderIdentity } });
        expect(test.statusCode, test.body).toBe(201);
      }
      const invalidIdentity = await app.inject({ method: 'POST', url: '/admin/email/test-send', payload: { ...payload, senderIdentity: 'unknown' } });
      expect(invalidIdentity.statusCode).toBe(400);
      const senderRequests: Array<{ senderFrom?: string; replyTo?: string }> = [];
      await deliverPendingEmails(database.db, {
        name: 'resend', effectiveRecipient: (recipient) => recipient,
        async send(request) { senderRequests.push(request); return { status: 'SENT', providerReference: `sender-${crypto.randomUUID()}` }; },
      }, 20, organization.id);
      expect(senderRequests).toHaveLength(4);
      for (const name of Object.keys(senderProfiles)) {
        expect(senderRequests).toContainEqual(expect.objectContaining({ senderFrom: `Maevelle ${name} <${name}@example.test>`, replyTo: `${name}-replies@example.test` }));
      }
      await sql`update notifications.notifications set status='FAILED' where id=${notificationId}::uuid`.execute(database.db);
      const issues = await app.inject({ method: 'GET', url: `/admin/notifications/history?issuesOnly=true&search=${notificationId}` });
      expect(issues.statusCode, issues.body).toBe(200);
      expect(issues.json().pagination.totalItems).toBe(1);
      const otherEmail = `other-${crypto.randomUUID()}@example.test`;
      const otherUser = await sql<{ id: string }>`insert into iam.users(name,email,email_normalized)
        values('Unprivileged member',${otherEmail},${otherEmail}) returning id`.execute(database.db);
      const otherMembership = await sql<{ id: string }>`insert into iam.organization_memberships
        (organization_id,user_id,membership_type,status,activated_at)
        values(${organization.id},${otherUser.rows[0]!.id}::uuid,'STANDARD','ACTIVE',now()) returning id`.execute(database.db);
      await sql`insert into iam.membership_capability_grants(membership_id,capability_code) values(${otherMembership.rows[0]!.id}::uuid,'notifications.view')`.execute(database.db);
      sessionUserId = otherUser.rows[0]!.id;
      await sql`update notifications.notifications set source_domain='shopper_auth', intended_recipient='shopper@example.test', effective_recipient='shopper@example.test' where id=${notificationId}::uuid`.execute(database.db);
      const maskedDetail = await app.inject({ method: 'GET', url: `/admin/notifications/history/${notificationId}` });
      expect(maskedDetail.statusCode, maskedDetail.body).toBe(200);
      expect(maskedDetail.json().data.intended_recipient).toBe('s•••@example.test');
      expect(maskedDetail.headers['cache-control']).toBe('private, no-store');
      const ownPreference = await app.inject({ method: 'POST', url: '/admin/notifications/preferences/me', payload: { notificationType: 'MESSAGING_FOLLOW_UP_DUE', channel: 'IN_APP', enabled: false } });
      expect(ownPreference.statusCode, ownPreference.body).toBe(204);
      const unsupportedEmail = await app.inject({ method: 'POST', url: '/admin/notifications/preferences/me', payload: { notificationType: 'MESSAGING_FOLLOW_UP_DUE', channel: 'EMAIL', enabled: false } });
      expect(unsupportedEmail.statusCode).toBe(422);
      const customerPreference = await app.inject({ method: 'POST', url: '/admin/notifications/preferences/me', payload: { notificationType: 'ORDER_PLACED', channel: 'IN_APP', enabled: false } });
      expect(customerPreference.statusCode).toBe(422);
      const requiredPreference = await app.inject({ method: 'POST', url: '/admin/notifications/preferences/me', payload: { notificationType: 'ORDER_AWAITING_REVIEW', channel: 'IN_APP', enabled: false } });
      expect(requiredPreference.statusCode).toBe(409);
      const deniedTemplate = await app.inject({ method: 'POST', url: '/admin/email/templates/order-confirmed/versions', payload: templateCopy });
      expect(deniedTemplate.statusCode).toBe(403);
      const deniedPublish = await app.inject({ method: 'POST', url: `/admin/email/templates/order-confirmed/versions/${draftId}/publish`, payload: { reason: 'Unauthorized change' } });
      expect(deniedPublish.statusCode).toBe(403);
      const deniedToggle = await app.inject({ method: 'PATCH', url: '/admin/email/policies/ORDER_CONFIRMED/enabled', payload: { enabled: false, reason: 'Unauthorized change' } });
      expect(deniedToggle.statusCode).toBe(403);
      const deniedSmsToggle = await app.inject({ method: 'PATCH', url: '/admin/sms/policies/ORDER_CONFIRMED/enabled', payload: { enabled: true, reason: 'Unauthorized SMS change' } });
      expect(deniedSmsToggle.statusCode).toBe(403);
      const deniedPermission = await app.inject({ method: 'POST', url: '/admin/email/test-send', payload });
      expect(deniedPermission.statusCode).toBe(403);
      await sql`insert into iam.membership_capability_grants(membership_id,capability_code) values(${otherMembership.rows[0]!.id}::uuid,'notifications.manage')`.execute(database.db);
      const deniedSecurityTemplate = await app.inject({ method: 'POST', url: '/admin/email/templates/staff-email-verification-code/versions', payload: templateCopy });
      expect(deniedSecurityTemplate.statusCode).toBe(403);
      const allowedOrderTemplate = await app.inject({ method: 'POST', url: '/admin/email/templates/order-confirmed/versions', payload: templateCopy });
      expect(allowedOrderTemplate.statusCode, allowedOrderTemplate.body).toBe(200);
    } finally {
      await app.close();
    }
  });
});
