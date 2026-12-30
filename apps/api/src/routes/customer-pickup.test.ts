import Fastify from 'fastify';
import { expect, it } from 'vitest';
import { sql } from '@maevelle/database';
import { runMigrations } from '@maevelle/database/migrate';
import { createOrganization, createOwnerMembership } from '@maevelle/database/platform';
import { createLocation } from '@maevelle/database/warehouse';
import { adjustInventory } from '@maevelle/database/inventory';
import { createPriceDefinition } from '@maevelle/database/pricing';
import { ensureDefaultPaymentMethods } from '@maevelle/database/payments';
import { createFinancialAccount } from '@maevelle/database/finance';
import { isolatedCartDatabase } from '@maevelle/database/testing/cart';
import { registerOrderRoutes } from './orders.js';

it('enforces capability gates, locationScopeIds, and happy path across pickup API routes', async () => {
  const fixture = await isolatedCartDatabase();
  const { db } = fixture.database;
  const app = Fastify();
  try {
    await runMigrations(db);
    const org = await createOrganization(db, {
      code: 'pickup-routes-test',
      displayName: 'Pickup Routes Test',
      timezone: 'Asia/Dhaka',
      defaultLocale: 'en',
      defaultCurrency: 'BDT',
    });

    const ownerId = (
      await sql<{ id: string }>`
        insert into iam.users (name, email, email_normalized, email_verified)
        values ('Owner', 'pr-owner@example.test', 'pr-owner@example.test', true)
        returning id
      `.execute(db)
    ).rows[0]!.id;
    const scopedStaffId = (
      await sql<{ id: string }>`
        insert into iam.users (name, email, email_normalized, email_verified)
        values ('Scoped Staff', 'pr-staff@example.test', 'pr-staff@example.test', true)
        returning id
      `.execute(db)
    ).rows[0]!.id;
    const dispatcherId = (
      await sql<{ id: string }>`
        insert into iam.users (name, email, email_normalized, email_verified)
        values ('Dispatcher', 'pr-dispatch@example.test', 'pr-dispatch@example.test', true)
        returning id
      `.execute(db)
    ).rows[0]!.id;

    await createOwnerMembership(db, org.id, ownerId, 'Owner');
    await ensureDefaultPaymentMethods(db, org.id);

    const loc1 = await createLocation(db, {
      organizationId: org.id,
      actorId: ownerId,
      code: 'PK-LOC-1',
      name: 'Mirpur Hub',
      locationType: 'RETAIL_STORE',
      capabilities: ['STOCK_HOLDING', 'ORDER_FULFILLMENT', 'CUSTOMER_PICKUP'],
    });
    const loc2 = await createLocation(db, {
      organizationId: org.id,
      actorId: ownerId,
      code: 'PK-LOC-2',
      name: 'Gulshan Hub',
      locationType: 'RETAIL_STORE',
      capabilities: ['STOCK_HOLDING', 'ORDER_FULFILLMENT', 'CUSTOMER_PICKUP'],
    });

    const staffMemId = (
      await sql<{ id: string }>`
        insert into iam.organization_memberships (organization_id, user_id, membership_type, status, display_name, activated_at)
        values (${org.id}, ${scopedStaffId}, 'STANDARD', 'ACTIVE', 'Scoped Staff', now())
        returning id
      `.execute(db)
    ).rows[0]!.id;
    await sql`
      insert into iam.membership_capability_grants (membership_id, capability_code)
      values
        (${staffMemId}, 'orders.create'),
        (${staffMemId}, 'orders.manage'),
        (${staffMemId}, 'fulfillment.manage'),
        (${staffMemId}, 'delivery.dispatch')
    `.execute(db);
    await sql`
      insert into iam.membership_scopes (organization_id, membership_id, capability_code, scope_type, scope_id)
      values
        (${org.id}, ${staffMemId}, 'orders.create', 'LOCATION', ${loc1.id}),
        (${org.id}, ${staffMemId}, 'orders.manage', 'LOCATION', ${loc1.id}),
        (${org.id}, ${staffMemId}, 'fulfillment.manage', 'LOCATION', ${loc1.id}),
        (${org.id}, ${staffMemId}, 'delivery.dispatch', 'LOCATION', ${loc1.id})
    `.execute(db);

    const dispatchMemId = (
      await sql<{ id: string }>`
        insert into iam.organization_memberships (organization_id, user_id, membership_type, status, display_name, activated_at)
        values (${org.id}, ${dispatcherId}, 'STANDARD', 'ACTIVE', 'Dispatcher', now())
        returning id
      `.execute(db)
    ).rows[0]!.id;
    await sql`
      insert into iam.membership_capability_grants (membership_id, capability_code)
      values (${dispatchMemId}, 'delivery.dispatch'), (${dispatchMemId}, 'payments.verify')
    `.execute(db);

    const ptId = (
      await sql<{ id: string }>`
        insert into catalog.product_types (organization_id, code, name)
        values (${org.id}, 'pk-rt', 'Apparel')
        returning id
      `.execute(db)
    ).rows[0]!.id;
    const prodId = (
      await sql<{ id: string }>`
        insert into catalog.products (organization_id, product_type_id, title, handle, status, publication_status, published_at)
        values (${org.id}, ${ptId}, 'Pickup API Item', 'pickup-api-item', 'ACTIVE', 'PUBLISHED', now())
        returning id
      `.execute(db)
    ).rows[0]!.id;
    const variantId = (
      await sql<{ id: string }>`
        insert into catalog.product_variants (organization_id, product_id, sku, sku_normalized, option_signature)
        values (${org.id}, ${prodId}, 'PK-API-1', 'PK-API-1', 'default')
        returning id
      `.execute(db)
    ).rows[0]!.id;
    await createPriceDefinition(db, {
      organizationId: org.id,
      actorId: ownerId,
      variantId,
      currency: 'BDT',
      amount: '500.00',
      status: 'ACTIVE',
    });
    await adjustInventory(db, {
      organizationId: org.id,
      actorId: ownerId,
      variantId,
      locationId: loc2.id,
      condition: 'SELLABLE',
      quantityDelta: '5',
      reasonCode: 'OPENING_BALANCE',
      idempotencyKey: `pk-api-inv-${variantId}`,
    });

    const cashAccount = await createFinancialAccount(db, {
      organizationId: org.id,
      actorId: ownerId,
      accountNumber: 'CASH-PK-API',
      name: 'Counter Cash',
      accountType: 'CASH',
      currencyCode: 'BDT',
      idempotencyKey: `pk-api-acc-${crypto.randomUUID()}`,
    });

    registerOrderRoutes(app, fixture.database, {
      api: {
        getSession: async ({ headers }: { headers: Headers }) => {
          const userId = headers.get('x-test-user');
          return userId ? { user: { id: userId } } : null;
        },
      },
    } as unknown as Parameters<typeof registerOrderRoutes>[2]);

    const ownerHeaders = { 'x-organization-id': org.id, 'x-test-user': ownerId };
    const scopedHeaders = { 'x-organization-id': org.id, 'x-test-user': scopedStaffId };
    const dispatchHeaders = { 'x-organization-id': org.id, 'x-test-user': dispatcherId };

    // Scoped staff CANNOT create pickup order at loc2
    const deniedCreate = await app.inject({
      method: 'POST',
      url: '/admin/orders',
      headers: { ...scopedHeaders, 'idempotency-key': crypto.randomUUID() },
      payload: {
        customer: { name: 'Walkin API', phone: '01777770001' },
        locationId: loc1.id,
        deliveryMethod: 'CUSTOMER_PICKUP',
        pickupLocationId: loc2.id,
        lines: [{ variantId, quantity: '1', unitPrice: '500' }],
        paymentMethod: 'COD',
        salesChannel: 'FACEBOOK',
      },
    });
    expect(deniedCreate.statusCode).toBe(403);
    expect(deniedCreate.json().error.code).toBe('LOCATION_SCOPE_FORBIDDEN');

    // Owner creates pickup order at loc2
    const createdRes = await app.inject({
      method: 'POST',
      url: '/admin/orders',
      headers: { ...ownerHeaders, 'idempotency-key': crypto.randomUUID() },
      payload: {
        customer: { name: 'Walkin API', phone: '01777770001' },
        locationId: loc2.id,
        deliveryMethod: 'CUSTOMER_PICKUP',
        pickupLocationId: loc2.id,
        lines: [{ variantId, quantity: '1', unitPrice: '500' }],
        paymentMethod: 'COD',
        salesChannel: 'FACEBOOK',
      },
    });
    expect(createdRes.statusCode, createdRes.body).toBe(201);
    const order = createdRes.json().data;

    // Scoped staff (loc1 only) denied on pickup-details, pickup-ready, pickup-handover, convert-delivery-method for loc2 order
    for (const req of [
      {
        method: 'PATCH' as const,
        url: `/admin/orders/${order.id}/pickup-details`,
        payload: { expectedVersion: order.version, instructions: 'Blocked' },
      },
      {
        method: 'POST' as const,
        url: `/admin/orders/${order.id}/pickup-ready`,
        payload: {},
      },
      {
        method: 'POST' as const,
        url: `/admin/orders/${order.id}/pickup-handover`,
        payload: { collectPaymentNow: false },
      },
      {
        method: 'POST' as const,
        url: `/admin/orders/${order.id}/convert-delivery-method`,
        payload: {
          expectedVersion: order.version,
          targetMethod: 'HOME_DELIVERY',
          reason: 'Blocked',
          deliveryAddress: {
            recipientName: 'Walkin API',
            phone: '01777770001',
            addressLine1: 'Banani',
            countryCode: 'BD',
          },
        },
      },
    ]) {
      const res = await app.inject({
        method: req.method,
        url: req.url,
        headers: { ...scopedHeaders, 'idempotency-key': crypto.randomUUID() },
        payload: req.payload,
      });
      expect(res.statusCode, `${req.method} ${req.url}: ${res.body}`).toBe(403);
      expect(res.json().error.code).toBe('LOCATION_SCOPE_FORBIDDEN');
    }

    // Dispatcher WITH payments.verify but WITHOUT finance.cash.record_manual is denied posting to financialAccountId
    const deniedFinancePost = await app.inject({
      method: 'POST',
      url: `/admin/orders/${order.id}/pickup-handover`,
      headers: { ...dispatchHeaders, 'idempotency-key': crypto.randomUUID() },
      payload: {
        collectPaymentNow: true,
        collectedAmount: '500.00',
        financialAccountId: cashAccount.id,
      },
    });
    expect(deniedFinancePost.statusCode).toBe(403);

    // Owner happy path: mark ready -> hand over with payment & finance posting
    const readyRes = await app.inject({
      method: 'POST',
      url: `/admin/orders/${order.id}/pickup-ready`,
      headers: { ...ownerHeaders, 'idempotency-key': crypto.randomUUID() },
      payload: {},
    });
    expect(readyRes.statusCode, readyRes.body).toBe(200);
    expect(readyRes.json().data.operationalStatus).toBe('READY_FOR_PICKUP');

    const handoverRes = await app.inject({
      method: 'POST',
      url: `/admin/orders/${order.id}/pickup-handover`,
      headers: { ...ownerHeaders, 'idempotency-key': crypto.randomUUID() },
      payload: {
        expectedOrderVersion: order.version,
        collectPaymentNow: true,
        collectedAmount: '500.00',
        financialAccountId: cashAccount.id,
      },
    });
    expect(handoverRes.statusCode, handoverRes.body).toBe(200);
    expect(handoverRes.json().data.delivery.operationalStatus).toBe('DELIVERED');
    expect(handoverRes.json().data.paymentId).toBeTruthy();
    expect(handoverRes.json().data.financeTransactionId).toBeTruthy();
  } finally {
    await app.close();
    await fixture.close();
  }
}, 30_000);
