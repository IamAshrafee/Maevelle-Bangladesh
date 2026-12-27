import { afterAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { createDatabase } from './index.js';
import { createOrganization } from './platform.js';
import { dispatchPostDeliveryReviewInvitations, checkReviewEligibility } from './reviews.js';
import {
  createNotificationFromOutbox,
  deliverPendingEmails,
  setNotificationPreference,
  createOrderEmailTemplateDraft,
  publishOrderEmailTemplateVersion,
  listOrderEmailTemplateVersions,
  deliverPendingSms,
  type EmailAdapter,
  type SmsRuntimeOptions,
} from './notifications.js';
import type { SmsProvider, SmsSendRequest } from './sms.js';

const database = createDatabase({
  connectionString: process.env.TEST_DATABASE_URL!,
  maxConnections: 6,
});
const encryptionKey = { id: 'local-review-test', value: Buffer.alloc(32, 17) };
afterAll(async () => database.close());

async function fixture() {
  const organization = await createOrganization(database.db, {
    code: `review-mail-${crypto.randomUUID().slice(0, 8)}`,
    displayName: 'Review email test',
    timezone: 'UTC',
    defaultLocale: 'en',
    defaultCurrency: 'BDT',
  });
  const type = await sql<{
    id: string;
  }>`insert into catalog.product_types(organization_id,code,name) values(${organization.id}::uuid,'MAIL','Mail test') returning id`.execute(
    database.db,
  );
  const product = await sql<{
    id: string;
  }>`insert into catalog.products(organization_id,product_type_id,handle,title,status,publication_status,published_at) values(${organization.id}::uuid,${type.rows[0]!.id}::uuid,${crypto.randomUUID()},'Test item','ACTIVE','PUBLISHED',now()) returning id`.execute(
    database.db,
  );
  const customer = await sql<{
    id: string;
  }>`insert into customers.customers(organization_id,customer_number,display_name) values(${organization.id}::uuid,${crypto.randomUUID()},'Test customer') returning id`.execute(
    database.db,
  );
  const order = await sql<{
    id: string;
  }>`insert into orders.orders(organization_id,order_number,customer_id,currency_code,payment_method,subtotal_amount,discount_amount,total_amount) values(${organization.id}::uuid,${crypto.randomUUID()},${customer.rows[0]!.id}::uuid,'BDT','COD',100,0,100) returning id`.execute(
    database.db,
  );
  const recipient = `review-${crypto.randomUUID()}@example.test`;
  await sql`insert into orders.order_customer_snapshots(order_id,organization_id,customer_id,display_name,phone,normalized_phone,email) values(${order.rows[0]!.id}::uuid,${organization.id}::uuid,${customer.rows[0]!.id}::uuid,'Test customer','01700000000','01700000000',${recipient})`.execute(
    database.db,
  );
  const line = await sql<{
    id: string;
  }>`insert into orders.order_lines(organization_id,order_id,product_id,quantity,sku_snapshot,product_title_snapshot,option_snapshot,unit_price,gross_amount,discount_amount,net_amount) values(${organization.id}::uuid,${order.rows[0]!.id}::uuid,${product.rows[0]!.id}::uuid,1,'MAIL','Test item','[]'::jsonb,100,100,0,100) returning id`.execute(
    database.db,
  );
  const location = await sql<{
    id: string;
  }>`insert into warehouse.locations(organization_id,code,name,location_type,status) values(${organization.id}::uuid,'MAIN','Main','WAREHOUSE','ACTIVE') returning id`.execute(
    database.db,
  );
  const fulfillment = await sql<{
    id: string;
  }>`insert into fulfillment.fulfillments(organization_id,fulfillment_number,order_id,location_id,status,dispatched_at) values(${organization.id}::uuid,${crypto.randomUUID()},${order.rows[0]!.id}::uuid,${location.rows[0]!.id}::uuid,'DISPATCHED',now()-interval '2 days') returning id`.execute(
    database.db,
  );
  await sql`insert into fulfillment.fulfillment_lines(organization_id,fulfillment_id,order_line_id,quantity) values(${organization.id}::uuid,${fulfillment.rows[0]!.id}::uuid,${line.rows[0]!.id}::uuid,1)`.execute(
    database.db,
  );
  const method = await sql<{
    id: string;
  }>`insert into delivery.delivery_methods(organization_id,code,name,method_type) values(${organization.id}::uuid,'HOME_DELIVERY','Home','HOME_DELIVERY') returning id`.execute(
    database.db,
  );
  const delivery = await sql<{
    id: string;
  }>`insert into delivery.deliveries(organization_id,delivery_number,order_id,fulfillment_id,delivery_method_id,operational_status,outcome_status,recipient_name,recipient_phone,address_snapshot,currency_code,delivered_at)
    values(${organization.id}::uuid,${crypto.randomUUID()},${order.rows[0]!.id}::uuid,${fulfillment.rows[0]!.id}::uuid,${method.rows[0]!.id}::uuid,'DELIVERED','DELIVERED','Test customer','01700000000','{}'::jsonb,'BDT',now()-interval '2 days') returning id`.execute(
    database.db,
  );
  return {
    organizationId: organization.id,
    recipient,
    lineId: line.rows[0]!.id,
    customerId: customer.rows[0]!.id,
    deliveryId: delivery.rows[0]!.id,
  };
}

describe('protected review invitation delivery', () => {
  it('never sends a protected SMS link when a recipient override is active', async () => {
    const data = await fixture();
    await sql`insert into notifications.organization_policy_overrides(organization_id,notification_type,channel,enabled,automatic_enabled,manual_allowed) values(${data.organizationId}::uuid,'REVIEW_REQUEST','SMS',true,true,false)`.execute(database.db);
    await dispatchPostDeliveryReviewInvitations(database.db, { organizationId: data.organizationId, delayHours: 0, encryptionKey, storefrontBaseUrl: 'https://shop.example.test', emailEnabled: false, smsEnabled: true });
    const event = await sql<{ id: string }>`select id::text from platform.outbox_events where organization_id=${data.organizationId}::uuid and event_type='reviews.invitation.dispatched'`.execute(database.db);
    await createNotificationFromOutbox(database.db, Number(event.rows[0]!.id), { smsEnabled: true, smsProviderConfigured: true });
    let sends = 0;
    const provider: SmsProvider = { name: 'mock', capabilities: new Set(['SEND']), async send() { sends++; return { outcome: 'ACCEPTED', providerMessageId: 'synthetic-override' }; } };
    const runtime: SmsRuntimeOptions = { enabled: true, providerConfigured: true, providerName: 'mock', storefrontBaseUrl: 'https://shop.example.test', senderType: 'PROVIDER_DEFAULT', environment: 'test', recipientOverride: '+8801712345678' };
    await deliverPendingSms(database.db, provider, runtime, 20, encryptionKey, data.organizationId);
    expect(sends).toBe(0);
    const row = await sql<{ status: string; failure_code: string }>`select status,failure_code from notifications.notifications where organization_id=${data.organizationId}::uuid and notification_type='REVIEW_REQUEST' and channel='SMS'`.execute(database.db);
    expect(row.rows[0]).toMatchObject({ status: 'FAILED', failure_code: 'REVIEW_INVITATION_DELIVERY_UNAVAILABLE' });
  });
  it('does not redirect or send a review SMS after the customer opts out', async () => {
    const data = await fixture();
    await sql`insert into notifications.organization_policy_overrides(organization_id,notification_type,channel,enabled,automatic_enabled,manual_allowed) values(${data.organizationId}::uuid,'REVIEW_REQUEST','SMS',true,true,false)`.execute(database.db);
    await dispatchPostDeliveryReviewInvitations(database.db, { organizationId: data.organizationId, delayHours: 0, encryptionKey, storefrontBaseUrl: 'https://shop.example.test', emailEnabled: false, smsEnabled: true });
    const event = await sql<{ id: string }>`select id::text from platform.outbox_events where organization_id=${data.organizationId}::uuid and event_type='reviews.invitation.dispatched'`.execute(database.db);
    await createNotificationFromOutbox(database.db, Number(event.rows[0]!.id), { smsEnabled: true, smsProviderConfigured: true });
    await setNotificationPreference(database.db, { organizationId: data.organizationId, recipientType: 'CUSTOMER', recipientId: data.customerId, notificationType: 'REVIEW_REQUEST', channel: 'SMS', enabled: false });
    let sends = 0;
    const provider: SmsProvider = { name: 'mock', capabilities: new Set(['SEND']), async send() { sends++; return { outcome: 'ACCEPTED', providerMessageId: 'synthetic-optout' }; } };
    const runtime: SmsRuntimeOptions = { enabled: true, providerConfigured: true, providerName: 'mock', storefrontBaseUrl: 'https://shop.example.test', senderType: 'PROVIDER_DEFAULT', environment: 'test', recipientOverride: '+8801712345678' };
    await deliverPendingSms(database.db, provider, runtime, 20, encryptionKey, data.organizationId);
    expect(sends).toBe(0);
    const row = await sql<{ status: string; skip_reason: string }>`select status,skip_reason from notifications.notifications where organization_id=${data.organizationId}::uuid and notification_type='REVIEW_REQUEST' and channel='SMS'`.execute(database.db);
    expect(row.rows[0]).toMatchObject({ status: 'SUPPRESSED', skip_reason: 'RECIPIENT_PREFERENCE_AT_SEND' });
  });
  it('sends an SMS-only invitation to the intended number without saving the link', async () => {
    const data = await fixture();
    await sql`insert into notifications.organization_policy_overrides(organization_id,notification_type,channel,enabled,automatic_enabled,manual_allowed) values(${data.organizationId}::uuid,'REVIEW_REQUEST','SMS',true,true,false)`.execute(database.db);
    const created = await dispatchPostDeliveryReviewInvitations(database.db, { organizationId: data.organizationId, delayHours: 0, encryptionKey, storefrontBaseUrl: 'https://shop.example.test', emailEnabled: false, smsEnabled: true });
    expect(created.created).toBe(1);
    const event = await sql<{ id: string }>`select id::text from platform.outbox_events where organization_id=${data.organizationId}::uuid and event_type='reviews.invitation.dispatched'`.execute(database.db);
    await createNotificationFromOutbox(database.db, Number(event.rows[0]!.id), { smsEnabled: true, smsProviderConfigured: true });
    const stored = await sql<{ id: string; rendered_body: string; status: string }>`select id,rendered_body,status from notifications.notifications where organization_id=${data.organizationId}::uuid and notification_type='REVIEW_REQUEST' and channel='SMS'`.execute(database.db);
    expect(stored.rows[0]?.status).toBe('QUEUED');
    const sent: SmsSendRequest[] = [];
    const provider: SmsProvider = { name: 'mock', capabilities: new Set(['SEND']), async send(request) { sent.push(request); return { outcome: 'ACCEPTED', providerMessageId: 'synthetic-review-sms' }; } };
    const runtime: SmsRuntimeOptions = { enabled: true, providerConfigured: true, providerName: 'mock', storefrontBaseUrl: 'https://shop.example.test', senderType: 'PROVIDER_DEFAULT', environment: 'test' };
    await deliverPendingSms(database.db, provider, runtime, 20, encryptionKey, data.organizationId);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.recipient).toBe('+8801700000000');
    const link = new URL(sent[0]!.text.match(/https:\/\/\S+/)![0]);
    const token = link.searchParams.get('token')!;
    expect((await checkReviewEligibility(database.db, { organizationId: data.organizationId, accessToken: token })).eligible).toBe(true);
    expect(stored.rows[0]!.rendered_body).not.toContain(token);
    const payload = await sql<{ count: string }>`select count(*)::text count from reviews.invitation_delivery_payloads where organization_id=${data.organizationId}::uuid`.execute(database.db);
    expect(payload.rows[0]?.count).toBe('0');
  });

  it('keeps the protected payload until both email and SMS have been accepted', async () => {
    const data = await fixture();
    await sql`insert into notifications.organization_policy_overrides(organization_id,notification_type,channel,enabled,automatic_enabled,manual_allowed) values(${data.organizationId}::uuid,'REVIEW_REQUEST','SMS',true,true,false)`.execute(database.db);
    await dispatchPostDeliveryReviewInvitations(database.db, { organizationId: data.organizationId, delayHours: 0, encryptionKey, storefrontBaseUrl: 'https://shop.example.test', smsEnabled: true });
    const event = await sql<{ id: string }>`select id::text from platform.outbox_events where organization_id=${data.organizationId}::uuid and event_type='reviews.invitation.dispatched'`.execute(database.db);
    await createNotificationFromOutbox(database.db, Number(event.rows[0]!.id), { smsEnabled: true, smsProviderConfigured: true });
    await deliverPendingEmails(database.db, { name: 'resend', effectiveRecipient: (recipient) => recipient, async send() { return { status: 'SENT' }; } }, 20, data.organizationId, encryptionKey);
    const count = async () => (await sql<{ count: string }>`select count(*)::text count from reviews.invitation_delivery_payloads where organization_id=${data.organizationId}::uuid`.execute(database.db)).rows[0]!.count;
    expect(await count()).toBe('1');
    const provider: SmsProvider = { name: 'mock', capabilities: new Set(['SEND']), async send() { return { outcome: 'ACCEPTED', providerMessageId: 'synthetic-both' }; } };
    const runtime: SmsRuntimeOptions = { enabled: true, providerConfigured: true, providerName: 'mock', storefrontBaseUrl: 'https://shop.example.test', senderType: 'PROVIDER_DEFAULT', environment: 'test' };
    await deliverPendingSms(database.db, provider, runtime, 20, encryptionKey, data.organizationId);
    expect(await count()).toBe('0');
  });
  it('rolls back the token and event if protected payload creation fails', async () => {
    const data = await fixture();
    await expect(
      dispatchPostDeliveryReviewInvitations(database.db, {
        organizationId: data.organizationId,
        delayHours: 0,
        encryptionKey: { id: 'invalid', value: Buffer.alloc(1) },
        storefrontBaseUrl: 'https://shop.example.test',
      }),
    ).rejects.toThrow();
    const tokens = await sql<{
      count: string;
    }>`select count(*)::text count from reviews.review_access_tokens where organization_id=${data.organizationId}::uuid and order_line_id=${data.lineId}::uuid`.execute(
      database.db,
    );
    const events = await sql<{
      count: string;
    }>`select count(*)::text count from platform.outbox_events where organization_id=${data.organizationId}::uuid and event_type='reviews.invitation.dispatched'`.execute(
      database.db,
    );
    expect(tokens.rows[0]?.count).toBe('0');
    expect(events.rows[0]?.count).toBe('0');
  });
  it('creates once, keeps the token out of history, delivers the link, and removes the protected payload', async () => {
    const data = await fixture();
    expect(
      (
        await dispatchPostDeliveryReviewInvitations(database.db, {
          organizationId: data.organizationId,
        })
      ).created,
    ).toBe(0);
    const options = {
      organizationId: data.organizationId,
      delayHours: 0,
      encryptionKey,
      storefrontBaseUrl: 'https://shop.example.test',
    };
    await sql`update delivery.deliveries set operational_status='IN_TRANSIT',outcome_status='PENDING' where id=${data.deliveryId}::uuid`.execute(
      database.db,
    );
    expect((await dispatchPostDeliveryReviewInvitations(database.db, options)).created).toBe(0);
    await sql`update delivery.deliveries set operational_status='DELIVERED',outcome_status='DELIVERED' where id=${data.deliveryId}::uuid`.execute(
      database.db,
    );
    const jobs = await Promise.all([
      dispatchPostDeliveryReviewInvitations(database.db, options),
      dispatchPostDeliveryReviewInvitations(database.db, options),
    ]);
    expect(jobs.reduce((sum, job) => sum + job.created, 0)).toBe(1);
    const events = await sql<{
      id: string;
      payload: Record<string, unknown>;
    }>`select id::text,payload from platform.outbox_events where organization_id=${data.organizationId}::uuid and event_type='reviews.invitation.dispatched'`.execute(
      database.db,
    );
    expect(events.rows).toHaveLength(1);
    expect(events.rows[0]!.payload).not.toHaveProperty('token');
    const actorEmail = `review-owner-${crypto.randomUUID()}@example.test`;
    const actor = await sql<{
      id: string;
    }>`insert into iam.users(name,email,email_normalized) values('Owner',${actorEmail},${actorEmail}) returning id`.execute(
      database.db,
    );
    const key = 'review-invitation';
    const base = (await listOrderEmailTemplateVersions(database.db, data.organizationId, key))
      .defaultCopy;
    const first = await createOrderEmailTemplateDraft(database.db, {
      organizationId: data.organizationId,
      actorId: actor.rows[0]!.id,
      key,
      copy: { ...base, heading: 'First review heading' },
    });
    await publishOrderEmailTemplateVersion(database.db, {
      organizationId: data.organizationId,
      actorId: actor.rows[0]!.id,
      key,
      versionId: first.id,
      reason: 'Publish review copy',
    });
    await createNotificationFromOutbox(database.db, Number(events.rows[0]!.id));
    const second = await createOrderEmailTemplateDraft(database.db, {
      organizationId: data.organizationId,
      actorId: actor.rows[0]!.id,
      key,
      copy: { ...base, heading: 'Second review heading' },
    });
    await publishOrderEmailTemplateVersion(database.db, {
      organizationId: data.organizationId,
      actorId: actor.rows[0]!.id,
      key,
      versionId: second.id,
      reason: 'Publish updated review copy',
    });
    const stored = await sql<{
      id: string;
      rendered_body: string;
      rendered_html: string;
      status: string;
    }>`select id,rendered_body,rendered_html,status from notifications.notifications where organization_id=${data.organizationId}::uuid and notification_type='REVIEW_REQUEST' and channel='EMAIL'`.execute(
      database.db,
    );
    expect(stored.rows[0]?.status).toBe('QUEUED');
    expect(stored.rows[0]?.rendered_body).toContain('Secure review link omitted');
    const sends: Array<{ recipient: string; text: string }> = [];
    const adapter: EmailAdapter = {
      name: 'resend',
      effectiveRecipient: (recipient) => recipient,
      async send(request) {
        sends.push(request);
        return { status: 'SENT', providerReference: 'test-review-message' };
      },
    };
    await deliverPendingEmails(database.db, adapter, 20, data.organizationId, encryptionKey);
    expect(sends).toHaveLength(1);
    expect(sends[0]!.recipient).toBe(data.recipient);
    expect(sends[0]!.text).toContain('First review heading');
    expect(sends[0]!.text).not.toContain('Second review heading');
    const match = sends[0]!.text.match(/https:\/\/shop\.example\.test\/reviews\/submit\?[^\s]+/);
    expect(match).toBeTruthy();
    const link = new URL(match![0]);
    const token = link.searchParams.get('token')!;
    expect(
      (
        await checkReviewEligibility(database.db, {
          organizationId: data.organizationId,
          accessToken: token,
        })
      ).eligible,
    ).toBe(true);
    expect(JSON.stringify(events.rows[0]!.payload)).not.toContain(token);
    expect(stored.rows[0]!.rendered_body).not.toContain(token);
    const remaining = await sql<{
      count: string;
    }>`select count(*)::text count from reviews.invitation_delivery_payloads where organization_id=${data.organizationId}::uuid`.execute(
      database.db,
    );
    expect(remaining.rows[0]?.count).toBe('0');
    const access = await sql<{
      invitation_sent_at: string | null;
    }>`select invitation_sent_at::text from reviews.review_access_tokens where organization_id=${data.organizationId}::uuid and order_line_id=${data.lineId}::uuid`.execute(
      database.db,
    );
    expect(access.rows[0]?.invitation_sent_at).toBeTruthy();
  });
  it('does not send a protected review link to an overridden recipient', async () => {
    const data = await fixture();
    await dispatchPostDeliveryReviewInvitations(database.db, {
      organizationId: data.organizationId,
      delayHours: 0,
      encryptionKey,
      storefrontBaseUrl: 'https://shop.example.test',
    });
    const event = await sql<{
      id: string;
    }>`select id::text from platform.outbox_events where organization_id=${data.organizationId}::uuid and event_type='reviews.invitation.dispatched'`.execute(
      database.db,
    );
    await createNotificationFromOutbox(database.db, Number(event.rows[0]!.id));
    let sent = 0;
    const adapter: EmailAdapter = {
      name: 'resend',
      effectiveRecipient: () => 'other@example.test',
      async send() {
        sent++;
        return { status: 'SENT' };
      },
    };
    await deliverPendingEmails(database.db, adapter, 20, data.organizationId, encryptionKey);
    expect(sent).toBe(0);
    const row = await sql<{
      status: string;
      failure_code: string;
    }>`select status,failure_code from notifications.notifications where organization_id=${data.organizationId}::uuid and notification_type='REVIEW_REQUEST' and channel='EMAIL'`.execute(
      database.db,
    );
    expect(row.rows[0]).toMatchObject({
      status: 'FAILED',
      failure_code: 'REVIEW_INVITATION_DELIVERY_UNAVAILABLE',
    });
  });
  it('honors a customer opt-out made after the message was queued', async () => {
    const data = await fixture();
    await dispatchPostDeliveryReviewInvitations(database.db, {
      organizationId: data.organizationId,
      delayHours: 0,
      encryptionKey,
      storefrontBaseUrl: 'https://shop.example.test',
    });
    const event = await sql<{
      id: string;
    }>`select id::text from platform.outbox_events where organization_id=${data.organizationId}::uuid and event_type='reviews.invitation.dispatched'`.execute(
      database.db,
    );
    await createNotificationFromOutbox(database.db, Number(event.rows[0]!.id));
    await setNotificationPreference(database.db, {
      organizationId: data.organizationId,
      recipientType: 'CUSTOMER',
      recipientId: data.customerId,
      notificationType: 'REVIEW_REQUEST',
      channel: 'EMAIL',
      enabled: false,
    });
    let sent = 0;
    const adapter: EmailAdapter = {
      name: 'resend',
      effectiveRecipient: (recipient) => recipient,
      async send() {
        sent++;
        return { status: 'SENT' };
      },
    };
    await deliverPendingEmails(database.db, adapter, 20, data.organizationId, encryptionKey);
    expect(sent).toBe(0);
    const row = await sql<{
      status: string;
      skip_reason: string;
    }>`select status,skip_reason from notifications.notifications where organization_id=${data.organizationId}::uuid and notification_type='REVIEW_REQUEST' and channel='EMAIL'`.execute(
      database.db,
    );
    expect(row.rows[0]).toMatchObject({
      status: 'SUPPRESSED',
      skip_reason: 'RECIPIENT_PREFERENCE_AT_SEND',
    });
  });

  it('does not automatically create a replacement after an unknown provider outcome', async () => {
    const data = await fixture();
    const options = {
      organizationId: data.organizationId,
      delayHours: 0,
      encryptionKey,
      storefrontBaseUrl: 'https://shop.example.test',
    };
    await dispatchPostDeliveryReviewInvitations(database.db, options);
    const event = await sql<{
      id: string;
    }>`select id::text from platform.outbox_events where organization_id=${data.organizationId}::uuid and event_type='reviews.invitation.dispatched'`.execute(
      database.db,
    );
    await createNotificationFromOutbox(database.db, Number(event.rows[0]!.id));
    const adapter: EmailAdapter = {
      name: 'resend',
      effectiveRecipient: (recipient) => recipient,
      async send() {
        return { status: 'UNKNOWN', errorCode: 'TEST_UNKNOWN' };
      },
    };
    await deliverPendingEmails(database.db, adapter, 20, data.organizationId, encryptionKey);
    await sql`update reviews.review_access_tokens set expires_at=now()-interval '1 minute' where organization_id=${data.organizationId}::uuid and order_line_id=${data.lineId}::uuid`.execute(
      database.db,
    );
    expect((await dispatchPostDeliveryReviewInvitations(database.db, options)).created).toBe(0);
    const row = await sql<{
      status: string;
    }>`select status from notifications.notifications where organization_id=${data.organizationId}::uuid and notification_type='REVIEW_REQUEST' and channel='EMAIL'`.execute(
      database.db,
    );
    expect(row.rows[0]?.status).toBe('UNKNOWN_PROVIDER_OUTCOME');
  });
});
