import { afterAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { createDatabase } from './index.js';
import { createOrganization } from './platform.js';
import { enqueueShopperAuthEmail } from './shopper-auth-email.js';
import {
  createOrderEmailTemplateDraft,
  publishOrderEmailTemplateVersion,
  listOrderEmailTemplateVersions,
  deliverPendingEmails,
} from './notifications.js';

const database = createDatabase({
  connectionString: process.env.TEST_DATABASE_URL!,
  maxConnections: 3,
});
const encryptionKey = { id: 'shopper-security-test', value: Buffer.alloc(32, 12) };
afterAll(async () => database.close());

describe('security email versions', () => {
  it('keeps the queued shopper copy and never stores the real link in message history', async () => {
    const org = await createOrganization(database.db, {
      code: `security-${crypto.randomUUID().slice(0, 8)}`,
      displayName: 'Security email test',
      timezone: 'UTC',
      defaultLocale: 'en',
      defaultCurrency: 'BDT',
    });
    const email = `shopper-${crypto.randomUUID()}@example.test`;
    const shopper = await sql<{
      id: string;
    }>`insert into iam.users(name,email,email_normalized,email_verified,auth_realm,shopper_organization_id) values('Shopper',${email},${email},false,'SHOPPER',${org.id}::uuid) returning id`.execute(
      database.db,
    );
    const customer = await sql<{
      id: string;
    }>`insert into customers.customers(organization_id,customer_number,display_name) values(${org.id}::uuid,${crypto.randomUUID()},'Shopper') returning id`.execute(
      database.db,
    );
    await sql`insert into customers.customer_accounts(organization_id,customer_id,user_id,link_type,status) values(${org.id}::uuid,${customer.rows[0]!.id}::uuid,${shopper.rows[0]!.id}::uuid,'GUEST_CONVERSION','ACTIVE')`.execute(
      database.db,
    );
    const actorEmail = `owner-${crypto.randomUUID()}@example.test`;
    const actor = await sql<{
      id: string;
    }>`insert into iam.users(name,email,email_normalized) values('Owner',${actorEmail},${actorEmail}) returning id`.execute(
      database.db,
    );
    const key = 'shopper-account-verification';
    const base = (await listOrderEmailTemplateVersions(database.db, org.id, key)).defaultCopy;
    const first = await createOrderEmailTemplateDraft(database.db, {
      organizationId: org.id,
      actorId: actor.rows[0]!.id,
      key,
      copy: { ...base, heading: 'First shopper heading' },
    });
    await publishOrderEmailTemplateVersion(database.db, {
      organizationId: org.id,
      actorId: actor.rows[0]!.id,
      key,
      versionId: first.id,
      reason: 'Publish first copy',
    });
    const link = `https://shop.example.test/verify?token=${crypto.randomUUID()}`;
    await enqueueShopperAuthEmail(database.db, {
      organizationId: org.id,
      userId: shopper.rows[0]!.id,
      recipient: email,
      type: 'SHOPPER_ACCOUNT_VERIFICATION',
      link,
      key: encryptionKey,
      expiresAt: new Date(Date.now() + 600000),
      idempotencySecret: 'local-test-secret',
    });
    const second = await createOrderEmailTemplateDraft(database.db, {
      organizationId: org.id,
      actorId: actor.rows[0]!.id,
      key,
      copy: { ...base, heading: 'Second shopper heading' },
    });
    await publishOrderEmailTemplateVersion(database.db, {
      organizationId: org.id,
      actorId: actor.rows[0]!.id,
      key,
      versionId: second.id,
      reason: 'Publish second copy',
    });
    const messages: Array<{ html: string; text: string }> = [];
    await deliverPendingEmails(
      database.db,
      {
        name: 'resend',
        effectiveRecipient: (recipient) => recipient,
        async send(message) {
          messages.push(message);
          return { status: 'SENT' };
        },
      },
      20,
      org.id,
      encryptionKey,
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]!.html).toContain('First shopper heading');
    expect(messages[0]!.html).not.toContain('Second shopper heading');
    expect(messages[0]!.text).toContain(link);
    expect(messages[0]!.text).toContain('If you did not request this email');
    const saved = await sql<{
      rendered_body: string;
      rendered_html: string;
      email_template_version_id: string;
    }>`select rendered_body,rendered_html,email_template_version_id from notifications.notifications where organization_id=${org.id}::uuid and notification_type='SHOPPER_ACCOUNT_VERIFICATION'`.execute(
      database.db,
    );
    expect(saved.rows[0]!.email_template_version_id).toBe(first.id);
    expect(saved.rows[0]!.rendered_body).not.toContain(link);
    expect(saved.rows[0]!.rendered_html).not.toContain(link);
  });
});
