import { afterAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { createDatabase } from './index.js';
import { createOrganization } from './platform.js';
import {
  requestUserEmailVerification,
  requestUserEmailChange,
  confirmUserEmailVerification,
  confirmUserEmailChange,
} from './iam-account.js';
import { deliverPendingEmails, getEmailNotification, createOrderEmailTemplateDraft, publishOrderEmailTemplateVersion, listOrderEmailTemplateVersions } from './notifications.js';
import { enqueueMemberSecurityNotification } from './iam-common.js';

const database = createDatabase({
  connectionString: process.env.TEST_DATABASE_URL!,
  maxConnections: 3,
});
const encryptionKey = { id: 'runtime-auth-key', value: Buffer.alloc(32, 17) };
afterAll(async () => database.close());

async function fixture() {
  const org = await createOrganization(database.db, {
    code: `staff-mail-${crypto.randomUUID().slice(0, 8)}`,
    displayName: 'Staff mail test',
    timezone: 'UTC',
    defaultLocale: 'en',
    defaultCurrency: 'BDT',
  });
  const email = `staff-${crypto.randomUUID()}@example.test`;
  const user = await sql<{
    id: string;
  }>`insert into iam.users(name,email,email_normalized) values('Staff',${email},${email}) returning id`.execute(
    database.db,
  );
  await sql`insert into iam.organization_memberships(organization_id,user_id,membership_type,status,activated_at) values(${org.id},${user.rows[0]!.id}::uuid,'OWNER','ACTIVE',now())`.execute(
    database.db,
  );
  return { organizationId: org.id, userId: user.rows[0]!.id, email, encryptionKey };
}

describe('staff verification emails', () => {
  it('does not redirect staff security notices to a test recipient', async () => {
    const data = await fixture();
    const membership = await sql<{ id: string }>`select id from iam.organization_memberships where organization_id=${data.organizationId}::uuid and user_id=${data.userId}::uuid`.execute(database.db);
    await enqueueMemberSecurityNotification(database.db, { organizationId: data.organizationId, membershipId: membership.rows[0]!.id, notificationType: 'IAM_PASSWORD_CHANGED', subject: 'Password changed', body: 'Original event details.', sourceId: membership.rows[0]!.id });
    const sent: unknown[] = [];
    await deliverPendingEmails(database.db, { name: 'resend', effectiveRecipient: () => 'redirect@example.test', async send(message) { sent.push(message); return { status: 'SENT' }; } }, 20, data.organizationId, encryptionKey);
    const row = await sql<{ status: string; category: string }>`select status,category from notifications.notifications where organization_id=${data.organizationId}::uuid and notification_type='IAM_PASSWORD_CHANGED' and channel='EMAIL'`.execute(database.db);
    expect(sent).toHaveLength(0);
    expect(row.rows[0]).toMatchObject({ status: 'FAILED', category: 'SECURITY' });
  });
  it('keeps security event details and the in-app notice when the email layout is customized', async () => {
    const data = await fixture();
    const membership = await sql<{ id: string }>`select id from iam.organization_memberships where organization_id=${data.organizationId}::uuid and user_id=${data.userId}::uuid`.execute(database.db);
    const key = 'staff-security-notice';
    const base = (await listOrderEmailTemplateVersions(database.db, data.organizationId, key)).defaultCopy;
    const draft = await createOrderEmailTemplateDraft(database.db, { organizationId: data.organizationId, actorId: data.userId, key, copy: { ...base, heading: '<Account alert>' } });
    await publishOrderEmailTemplateVersion(database.db, { organizationId: data.organizationId, actorId: data.userId, key, versionId: draft.id, reason: 'Publish security layout' });
    await enqueueMemberSecurityNotification(database.db, { organizationId: data.organizationId, membershipId: membership.rows[0]!.id, notificationType: 'IAM_PASSWORD_CHANGED', subject: 'Password changed', body: 'Original event details.', sourceId: membership.rows[0]!.id });
    const rows = await sql<{ channel: string; rendered_subject: string; rendered_body: string; rendered_html: string | null; email_template_version_id: string | null }>`select channel,rendered_subject,rendered_body,rendered_html,email_template_version_id from notifications.notifications where organization_id=${data.organizationId}::uuid and notification_type='IAM_PASSWORD_CHANGED'`.execute(database.db);
    expect(rows.rows.find((item) => item.channel === 'IN_APP')?.rendered_body).toBe('Original event details.');
    const email = rows.rows.find((item) => item.channel === 'EMAIL')!;
    expect(email.rendered_subject).toBe('Password changed');
    expect(email.rendered_body).toContain('Original event details.');
    expect(email.rendered_body).toContain('contact your organization owner');
    expect(email.rendered_html).toContain('&lt;Account alert&gt;');
    expect(email.email_template_version_id).toBe(draft.id);
  });
  it('keeps built-in copy for a message queued before the first custom version', async () => {
    const data = await fixture();
    const request = await requestUserEmailVerification(database.db, data);
    const key = 'staff-email-verification-code';
    const base = (await listOrderEmailTemplateVersions(database.db, data.organizationId, key)).defaultCopy;
    const draft = await createOrderEmailTemplateDraft(database.db, { organizationId: data.organizationId, actorId: data.userId, key, copy: { ...base, heading: 'Later custom heading' } });
    await publishOrderEmailTemplateVersion(database.db, { organizationId: data.organizationId, actorId: data.userId, key, versionId: draft.id, reason: 'Publish later copy' });
    const sent: Array<{ text: string }> = [];
    await deliverPendingEmails(database.db, { name: 'resend', effectiveRecipient: (recipient) => recipient, async send(message) { sent.push(message); return { status: 'SENT' }; } }, 20, data.organizationId, encryptionKey);
    expect(sent[0]?.text).not.toContain('Later custom heading');
    expect(sent[0]?.text).toContain(request.token);
  });
  it('pins protected staff email copy to the published version when queued', async () => {
    const data = await fixture();
    const key = 'staff-email-verification-code';
    const base = (await listOrderEmailTemplateVersions(database.db, data.organizationId, key)).defaultCopy;
    const first = await createOrderEmailTemplateDraft(database.db, { organizationId: data.organizationId, actorId: data.userId, key, copy: { ...base, heading: 'First staff heading' } });
    await publishOrderEmailTemplateVersion(database.db, { organizationId: data.organizationId, actorId: data.userId, key, versionId: first.id, reason: 'Publish first staff copy' });
    const request = await requestUserEmailVerification(database.db, data);
    const second = await createOrderEmailTemplateDraft(database.db, { organizationId: data.organizationId, actorId: data.userId, key, copy: { ...base, heading: 'Second staff heading' } });
    await publishOrderEmailTemplateVersion(database.db, { organizationId: data.organizationId, actorId: data.userId, key, versionId: second.id, reason: 'Publish second staff copy' });
    const sent: Array<{ text: string }> = [];
    await deliverPendingEmails(database.db, { name: 'resend', effectiveRecipient: (recipient) => recipient, async send(message) { sent.push(message); return { status: 'SENT' }; } }, 20, data.organizationId, encryptionKey);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain('First staff heading');
    expect(sent[0]!.text).not.toContain('Second staff heading');
    expect(sent[0]!.text).toContain(request.token);
    expect(sent[0]!.text).toContain('If you did not request this code');
    const saved = await sql<{ rendered_body: string; email_template_version_id: string }>`select rendered_body,email_template_version_id from notifications.notifications where organization_id=${data.organizationId}::uuid and notification_type='IAM_EMAIL_VERIFICATION_CODE'`.execute(database.db);
    expect(saved.rows[0]!.email_template_version_id).toBe(first.id);
    expect(saved.rows[0]!.rendered_body).not.toContain(request.token);
  });
  it('uses the organization sender for staff verification', async () => {
    const data = await fixture();
    await sql`insert into settings.runtime_settings(organization_id,module,setting_key,value_json)
      values(${data.organizationId}::uuid,'email','email.fromName',${JSON.stringify('Staff Mail')}::jsonb)`.execute(
      database.db,
    );
    await requestUserEmailVerification(database.db, data);
    let sender: string | undefined;
    await deliverPendingEmails(
      database.db,
      {
        name: 'resend',
        effectiveRecipient: (recipient) => recipient,
        async send(message) {
          sender = message.senderFrom;
          return { status: 'SENT' };
        },
      },
      20,
      data.organizationId,
      encryptionKey,
      false,
      { fromName: 'Default', fromAddress: 'default@example.test', replyTo: 'reply@example.test' },
    );
    expect(sender).toBe('Staff Mail <default@example.test>');
  });
  it('uses the configured Team sender and reply address for staff verification', async () => {
    const data = await fixture();
    const profiles = { team: { fromName: 'Maevelle Team', fromAddress: 'team@example.test', replyTo: 'team-help@example.test' } };
    await sql`insert into settings.runtime_settings(organization_id,module,setting_key,value_json)
      values(${data.organizationId}::uuid,'email','email.senderIdentities',${JSON.stringify(profiles)}::jsonb)`.execute(database.db);
    await requestUserEmailVerification(database.db, data);
    const sent: Array<{ senderFrom?: string; replyTo?: string }> = [];
    await deliverPendingEmails(database.db, { name: 'resend', effectiveRecipient: (recipient) => recipient,
      async send(message) { sent.push(message); return { status: 'SENT' }; } }, 20, data.organizationId, encryptionKey, false,
      { fromName: 'Default', fromAddress: 'default@example.test', replyTo: 'default-help@example.test' });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ senderFrom: 'Maevelle Team <team@example.test>', replyTo: 'team-help@example.test' });
  });
  it('accepts a still-valid token created before token hashing was introduced', async () => {
    const data = await fixture();
    const token = 'legacy-verification-token';
    await sql`insert into iam.auth_verifications(identifier,value,expires_at)
      values(${`email-verification:${data.userId}`},${token},now()+interval '1 hour')`.execute(
      database.db,
    );
    await expect(confirmUserEmailVerification(database.db, { ...data, token })).resolves.toEqual({
      verified: true,
    });
  });
  it('consumes verification and email-change tokens only once under concurrent confirmation', async () => {
    const data = await fixture();
    const verify = await requestUserEmailVerification(database.db, data);
    const verifyResults = await Promise.allSettled([
      confirmUserEmailVerification(database.db, { ...data, token: verify.token }),
      confirmUserEmailVerification(database.db, { ...data, token: verify.token }),
    ]);
    expect(verifyResults.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const change = await requestUserEmailChange(database.db, {
      ...data,
      newEmail: `new-staff-${crypto.randomUUID()}@example.test`,
    });
    const changeResults = await Promise.allSettled([
      confirmUserEmailChange(database.db, { ...data, token: change.token }),
      confirmUserEmailChange(database.db, { ...data, token: change.token }),
    ]);
    expect(changeResults.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  });
  it('delivers the protected code only to its intended address and removes the encrypted payload', async () => {
    const data = await fixture();
    const request = await requestUserEmailVerification(database.db, data);
    const stored = await sql<{
      rendered_body: string;
      encrypted_token: string;
    }>`select n.rendered_body,p.encrypted_token from notifications.notifications n join notifications.staff_verification_email_payloads p on p.notification_id=n.id where n.organization_id=${data.organizationId}::uuid`.execute(
      database.db,
    );
    expect(stored.rows).toHaveLength(1);
    expect(stored.rows[0]!.rendered_body).not.toContain(request.token);
    expect(stored.rows[0]!.encrypted_token).not.toContain(request.token);
    const verification = await sql<{
      value: string;
    }>`select value from iam.auth_verifications where identifier=${`email-verification:${data.userId}`}`.execute(
      database.db,
    );
    expect(verification.rows[0]!.value).not.toContain(request.token);
    const sent: Array<{ recipient: string; text: string }> = [];
    await deliverPendingEmails(
      database.db,
      {
        name: 'resend',
        effectiveRecipient: (recipient) => recipient,
        async send(message) {
          sent.push({ recipient: message.recipient, text: message.text });
          return { status: 'SENT' };
        },
      },
      20,
      data.organizationId,
      encryptionKey,
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]!.recipient).toBe(data.email);
    expect(sent[0]!.text).toContain(request.token);
    const notification = await sql<{ id: string }>`select id::text from notifications.notifications where organization_id=${data.organizationId}::uuid and notification_type='IAM_EMAIL_VERIFICATION_CODE'`.execute(database.db);
    const detail = await getEmailNotification(database.db, data.organizationId, notification.rows[0]!.id);
    expect(detail).toMatchObject({ availableActions: { canResend: false } });
    const remaining = await sql<{
      count: string;
    }>`select count(*)::text count from notifications.staff_verification_email_payloads p join notifications.notifications n on n.id=p.notification_id where n.organization_id=${data.organizationId}::uuid`.execute(
      database.db,
    );
    expect(remaining.rows[0]!.count).toBe('0');
  });

  it('does not send a replaced code', async () => {
    const data = await fixture();
    const first = await requestUserEmailChange(database.db, {
      ...data,
      newEmail: 'first@example.test',
    });
    const second = await requestUserEmailChange(database.db, {
      ...data,
      newEmail: 'second@example.test',
    });
    const sent: Array<{ recipient: string; text: string }> = [];
    await deliverPendingEmails(
      database.db,
      {
        name: 'resend',
        effectiveRecipient: (recipient) => recipient,
        async send(message) {
          sent.push({ recipient: message.recipient, text: message.text });
          return { status: 'SENT' };
        },
      },
      20,
      data.organizationId,
      encryptionKey,
    );
    expect(sent.some((message) => message.text.includes(first.token))).toBe(false);
    expect(sent.find((message) => message.text.includes(second.token))?.recipient).toBe(
      'second@example.test',
    );
  });

  it('never redirects a verification code to a test recipient', async () => {
    const data = await fixture();
    const request = await requestUserEmailVerification(database.db, data);
    const sent: string[] = [];
    await deliverPendingEmails(
      database.db,
      {
        name: 'resend',
        effectiveRecipient: () => 'redirect@example.test',
        async send(message) {
          sent.push(message.text);
          return { status: 'SENT' };
        },
      },
      20,
      data.organizationId,
      encryptionKey,
    );
    expect(sent.some((text) => text.includes(request.token))).toBe(false);
  });

  it('does not send an expired verification code and purges its delivery copy', async () => {
    const data = await fixture();
    const request = await requestUserEmailVerification(database.db, data);
    await sql`update notifications.staff_verification_email_payloads set expires_at=now()-interval '1 second'
      where notification_id in (select id from notifications.notifications where organization_id=${data.organizationId}::uuid)`.execute(
      database.db,
    );
    const sent: string[] = [];
    await deliverPendingEmails(
      database.db,
      {
        name: 'resend',
        effectiveRecipient: (recipient) => recipient,
        async send(message) {
          sent.push(message.text);
          return { status: 'SENT' };
        },
      },
      20,
      data.organizationId,
      encryptionKey,
    );
    expect(sent.some((text) => text.includes(request.token))).toBe(false);
    const remaining = await sql<{
      count: string;
    }>`select count(*)::text count from notifications.staff_verification_email_payloads p join notifications.notifications n on n.id=p.notification_id where n.organization_id=${data.organizationId}::uuid`.execute(
      database.db,
    );
    expect(remaining.rows[0]!.count).toBe('0');
  });
});
