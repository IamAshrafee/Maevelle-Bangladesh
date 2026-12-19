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
import { deliverPendingEmails } from './notifications.js';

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
