import Fastify from 'fastify';
import { expect, it } from 'vitest';
import { sql } from '@maevelle/database';
import { runMigrations } from '@maevelle/database/migrate';
import { createOrganization, createOwnerMembership } from '@maevelle/database/platform';
import { createLocation } from '@maevelle/database/warehouse';
import { adjustInventory } from '@maevelle/database/inventory';
import { createPriceDefinition } from '@maevelle/database/pricing';
import { ensureDefaultPaymentMethods } from '@maevelle/database/payments';
import { isolatedCartDatabase } from '@maevelle/database/testing/cart';
import { registerOrderRoutes } from './orders.js';

it(
  'returns full workspace for owner, masks PII & omits COGS for restricted viewer, updates gift, and isolates tenants',
  { timeout: 20_000 },
  async () => {
  const fixture = await isolatedCartDatabase();
  const { db } = fixture.database;
  const app = Fastify();
  try {
    await runMigrations(db);
    const org = await createOrganization(db, {
      code: 'ws-test-org',
      displayName: 'Workspace Test Org',
      timezone: 'Asia/Dhaka',
      defaultLocale: 'en',
      defaultCurrency: 'BDT',
    });
    const otherOrg = await createOrganization(db, {
      code: 'ws-other-org',
      displayName: 'Other Org',
      timezone: 'Asia/Dhaka',
      defaultLocale: 'en',
      defaultCurrency: 'BDT',
    });

    const ownerId = (
      await sql<{ id: string }>`
        insert into iam.users (name, email, email_normalized, email_verified)
        values ('WS Owner', 'ws-owner@example.test', 'ws-owner@example.test', true)
        returning id
      `.execute(db)
    ).rows[0]!.id;
    const viewerId = (
      await sql<{ id: string }>`
        insert into iam.users (name, email, email_normalized, email_verified)
        values ('WS Viewer', 'ws-viewer@example.test', 'ws-viewer@example.test', true)
        returning id
      `.execute(db)
    ).rows[0]!.id;
    const otherOwnerId = (
      await sql<{ id: string }>`
        insert into iam.users (name, email, email_normalized, email_verified)
        values ('Other Owner', 'ws-other@example.test', 'ws-other@example.test', true)
        returning id
      `.execute(db)
    ).rows[0]!.id;

    await createOwnerMembership(db, org.id, ownerId, 'Owner');
    await createOwnerMembership(db, otherOrg.id, otherOwnerId, 'Owner');

    // Restricted viewer: orders.view only (NO customers.sensitive.view, NO costing.view)
    const viewerMembership = (
      await sql<{ id: string }>`
        insert into iam.organization_memberships (organization_id, user_id, membership_type, status, display_name, activated_at)
        values (${org.id}, ${viewerId}, 'STANDARD', 'ACTIVE', 'Viewer', now())
        returning id
      `.execute(db)
    ).rows[0]!.id;
    await sql`
      insert into iam.membership_capability_grants (membership_id, capability_code)
      values (${viewerMembership}, 'orders.view')
    `.execute(db);

    await ensureDefaultPaymentMethods(db, org.id);
    const loc = await createLocation(db, {
      organizationId: org.id,
      actorId: ownerId,
      code: 'WS-LOC-1',
      name: 'Main Store',
      locationType: 'RETAIL_STORE',
      capabilities: ['STOCK_HOLDING', 'ORDER_FULFILLMENT', 'CUSTOMER_PICKUP'],
    });
    const ptId = (
      await sql<{ id: string }>`
        insert into catalog.product_types (organization_id, code, name)
        values (${org.id}, 'ws-pt', 'Apparel')
        returning id
      `.execute(db)
    ).rows[0]!.id;
    const product = (
      await sql<{ id: string }>`
        insert into catalog.products (organization_id, product_type_id, handle, title, status, publication_status, published_at)
        values (${org.id}, ${ptId}, 'ws-product', 'Test Scarf', 'ACTIVE', 'PUBLISHED', now())
        returning id
      `.execute(db)
    ).rows[0]!.id;
    const variantId = (
      await sql<{ id: string }>`
        insert into catalog.product_variants (organization_id, product_id, sku, sku_normalized, title, option_signature)
        values (${org.id}, ${product}, 'WS-SKU-1', 'WS-SKU-1', 'Standard', 'default')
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
      locationId: loc.id,
      condition: 'SELLABLE',
      quantityDelta: '5',
      reasonCode: 'OPENING_BALANCE',
      idempotencyKey: `ws-inv-${variantId}`,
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
    const viewerHeaders = { 'x-organization-id': org.id, 'x-test-user': viewerId };
    const otherHeaders = { 'x-organization-id': otherOrg.id, 'x-test-user': otherOwnerId };

    const createRes = await app.inject({
      method: 'POST',
      url: '/admin/orders',
      headers: { ...ownerHeaders, 'idempotency-key': crypto.randomUUID() },
      payload: {
        customer: { name: 'Rina Akter', phone: '01712345678', email: 'rina@example.test' },
        locationId: loc.id,
        deliveryMethod: 'CUSTOMER_PICKUP',
        pickupLocationId: loc.id,
        lines: [{ variantId, quantity: '1', unitPrice: '500' }],
        paymentMethod: 'COD',
        salesChannel: 'FACEBOOK',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const orderId = createRes.json().data.id as string;

    // Owner gets unmasked PII + unitEconomics + canHandOverPickup + canComplete === false (PENDING)
    const ownerWs = await app.inject({
      method: 'GET',
      url: `/admin/orders/${orderId}/workspace`,
      headers: ownerHeaders,
    });
    expect(ownerWs.statusCode).toBe(200);
    const ownerData = ownerWs.json().data;
    expect(ownerData.customer.piiMasked).toBe(false);
    expect(ownerData.customer.phone).toContain('01712345678');
    expect(ownerData.customer.email).toBe('rina@example.test');
    expect(ownerData.unitEconomics).not.toBeNull();
    expect(ownerData.capabilities.canComplete).toBe(false);
    expect(ownerData.capabilities.canHandOverPickup).toBe(true);
    expect(ownerData.capabilities.canEditPickupDetails).toBe(true);
    expect(ownerData.lines[0].reservations.length).toBeGreaterThanOrEqual(1);
    expect(ownerData.lines[0].currentCatalogPrice).toBe('500.0000');
    expect(ownerData.customer.totalOrders).toBe(1);
    expect(ownerData.unitEconomics.currencyMismatch).toBe(false);
    expect(ownerData.communications.linkedPaymentNotificationCount).toBe(0);

    // Record a customer contact correction and confirm timeline includes it
    const contactFix = await app.inject({
      method: 'POST',
      url: `/admin/orders/${orderId}/customer-contact`,
      headers: { ...ownerHeaders, 'idempotency-key': crypto.randomUUID() },
      payload: {
        displayName: 'Rina Akter',
        phone: '01712345679',
        email: 'rina@example.test',
        reason: 'Customer updated mobile number',
      },
    });
    expect(contactFix.statusCode).toBe(200);
    const contactTimeline = await app.inject({
      method: 'GET',
      url: `/admin/orders/${orderId}/timeline?category=ORDER`,
      headers: ownerHeaders,
    });
    expect(
      contactTimeline
        .json()
        .data.some((e: { eventType: string }) => e.eventType === 'CUSTOMER_CONTACT_UPDATED'),
    ).toBe(true);

    // Restricted viewer gets masked PII and null unitEconomics
    const viewerWs = await app.inject({
      method: 'GET',
      url: `/admin/orders/${orderId}/workspace`,
      headers: viewerHeaders,
    });
    expect(viewerWs.statusCode).toBe(200);
    const viewerData = viewerWs.json().data;
    expect(viewerData.customer.piiMasked).toBe(true);
    expect(viewerData.customer.phone).not.toBe('01712345678');
    expect(viewerData.customer.email).not.toBe('rina@example.test');
    expect(viewerData.unitEconomics).toBeNull();
    expect(viewerData.permissions.canViewUnitEconomics).toBe(false);

    // Cross-org owner gets 404
    const crossOrgRes = await app.inject({
      method: 'GET',
      url: `/admin/orders/${orderId}/workspace`,
      headers: otherHeaders,
    });
    expect(crossOrgRes.statusCode).toBe(404);

    // Gift options update works with latest version check and rejects stale version
    const refreshedWs = await app.inject({
      method: 'GET',
      url: `/admin/orders/${orderId}/workspace`,
      headers: ownerHeaders,
    });
    const currentVersion = refreshedWs.json().data.version as number;
    const giftOk = await app.inject({
      method: 'PATCH',
      url: `/admin/orders/${orderId}/gift`,
      headers: ownerHeaders,
      payload: {
        expectedVersion: currentVersion,
        isGift: true,
        giftMessage: 'Happy Birthday!',
        hidePricesOnParcel: true,
      },
    });
    expect(giftOk.statusCode).toBe(200);
    expect(giftOk.json().data.isGift).toBe(true);
    expect(giftOk.json().data.hidePricesOnParcel).toBe(true);

    const giftStale = await app.inject({
      method: 'PATCH',
      url: `/admin/orders/${orderId}/gift`,
      headers: ownerHeaders,
      payload: {
        expectedVersion: currentVersion,
        isGift: false,
      },
    });
    expect(giftStale.statusCode).toBe(409);

    // Filtered timeline endpoint works
    const timelineRes = await app.inject({
      method: 'GET',
      url: `/admin/orders/${orderId}/timeline?category=NOTE&sort=desc`,
      headers: ownerHeaders,
    });
    expect(timelineRes.statusCode).toBe(200);
    expect(timelineRes.json().data.some((e: { description?: string }) => e.description?.includes('Happy Birthday!'))).toBe(true);
  } finally {
    await app.close();
    await fixture.close();
  }
},
);
