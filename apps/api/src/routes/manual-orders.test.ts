import Fastify from 'fastify';
import { expect, it } from 'vitest';
import { sql } from '@maevelle/database';
import { runMigrations } from '@maevelle/database/migrate';
import { createOrganization, createOwnerMembership } from '@maevelle/database/platform';
import { isolatedCartDatabase } from '@maevelle/database/testing/cart';
import { registerOrderRoutes } from './orders.js';

it('enforces manual order capabilities, PII masking, location scope, and bootstrap access', async () => {
  const fixture = await isolatedCartDatabase();
  const { db } = fixture.database;
  const app = Fastify();
  try {
    await runMigrations(db);
    const org = await createOrganization(db, {
      code: 'manual-orders-route-test',
      displayName: 'Manual Orders Test',
      timezone: 'Asia/Dhaka',
      defaultLocale: 'en',
      defaultCurrency: 'BDT',
    });

    // Create owner, orders.create-only staff (scoped to loc1), and viewer with no orders.create
    const ownerRes = await sql<{ id: string }>`
      insert into iam.users (name, email, email_normalized, email_verified)
      values ('Owner', 'mo-owner@example.test', 'mo-owner@example.test', true)
      returning id
    `.execute(db);
    const staffRes = await sql<{ id: string }>`
      insert into iam.users (name, email, email_normalized, email_verified)
      values ('Staff', 'mo-staff@example.test', 'mo-staff@example.test', true)
      returning id
    `.execute(db);
    const viewerRes = await sql<{ id: string }>`
      insert into iam.users (name, email, email_normalized, email_verified)
      values ('Viewer', 'mo-viewer@example.test', 'mo-viewer@example.test', true)
      returning id
    `.execute(db);

    const ownerId = ownerRes.rows[0]!.id;
    const staffId = staffRes.rows[0]!.id;
    const viewerId = viewerRes.rows[0]!.id;
    await createOwnerMembership(db, org.id, ownerId, 'Owner');

    // Give staff ONLY orders.create (no payments.view, no orders.view, no customers.sensitive.view)
    const staffMem = await sql<{ id: string }>`
      insert into iam.organization_memberships (organization_id, user_id, membership_type, status, display_name, activated_at)
      values (${org.id}, ${staffId}, 'STANDARD', 'ACTIVE', 'Staff', now())
      returning id
    `.execute(db);
    await sql`
      insert into iam.membership_capability_grants (membership_id, capability_code)
      values (${staffMem.rows[0]!.id}, 'orders.create')
    `.execute(db);

    // Give viewer only orders.view (cannot create manual orders)
    const viewerMem = await sql<{ id: string }>`
      insert into iam.organization_memberships (organization_id, user_id, membership_type, status, display_name, activated_at)
      values (${org.id}, ${viewerId}, 'STANDARD', 'ACTIVE', 'Viewer', now())
      returning id
    `.execute(db);
    await sql`
      insert into iam.membership_capability_grants (membership_id, capability_code)
      values (${viewerMem.rows[0]!.id}, 'orders.view')
    `.execute(db);

    // Two active STOCK_HOLDING locations; scope staff to loc1 only
    const loc1 = (
      await sql<{ id: string }>`
        insert into warehouse.locations (organization_id, code, name, location_type, status)
        values (${org.id}, 'WH-1', 'Dhaka Hub', 'WAREHOUSE', 'ACTIVE')
        returning id
      `.execute(db)
    ).rows[0]!.id;
    const loc2 = (
      await sql<{ id: string }>`
        insert into warehouse.locations (organization_id, code, name, location_type, status)
        values (${org.id}, 'WH-2', 'Chattogram Hub', 'WAREHOUSE', 'ACTIVE')
        returning id
      `.execute(db)
    ).rows[0]!.id;
    await sql`
      insert into warehouse.location_capabilities (organization_id, location_id, capability_code)
      values (${org.id}, ${loc1}, 'STOCK_HOLDING'), (${org.id}, ${loc2}, 'STOCK_HOLDING')
    `.execute(db);
    await sql`
      insert into iam.membership_scopes (organization_id, membership_id, capability_code, scope_type, scope_id)
      values (${org.id}, ${staffMem.rows[0]!.id}, 'orders.create', 'LOCATION', ${loc1})
    `.execute(db);

    // Seed one active customer with phone & email
    const customer = (
      await sql<{ id: string }>`
        insert into customers.customers (organization_id, customer_number, display_name, status)
        values (${org.id}, 'C-RT-1', 'Sensitive Buyer', 'ACTIVE')
        returning id
      `.execute(db)
    ).rows[0]!.id;
    await sql`
      insert into customers.customer_phones (organization_id, customer_id, raw_value, normalized_value, is_primary)
      values (${org.id}, ${customer}, '01712345678', '+8801712345678', true)
    `.execute(db);
    await sql`
      insert into customers.customer_emails (organization_id, customer_id, raw_value, normalized_value, is_primary)
      values (${org.id}, ${customer}, 'buyer@example.test', 'buyer@example.test', true)
    `.execute(db);

    registerOrderRoutes(app, fixture.database, {
      api: {
        getSession: async ({ headers }: { headers: Headers }) => {
          const userId = headers.get('x-test-user');
          return userId ? { user: { id: userId } } : null;
        },
      },
    } as unknown as Parameters<typeof registerOrderRoutes>[2]);

    const ownerHeaders = { 'x-organization-id': org.id, 'x-test-user': ownerId };
    const staffHeaders = { 'x-organization-id': org.id, 'x-test-user': staffId };
    const viewerHeaders = { 'x-organization-id': org.id, 'x-test-user': viewerId };

    // Viewer lacks orders.create -> 403 on bootstrap
    const viewerBoot = await app.inject({
      method: 'GET',
      url: '/admin/orders/manual/bootstrap',
      headers: viewerHeaders,
    });
    expect(viewerBoot.statusCode).toBe(403);

    // Staff with ONLY orders.create succeeds on bootstrap & sees only loc1
    const staffBoot = await app.inject({
      method: 'GET',
      url: '/admin/orders/manual/bootstrap',
      headers: staffHeaders,
    });
    expect(staffBoot.statusCode, staffBoot.body).toBe(200);
    const bootData = staffBoot.json().data;
    expect(bootData.locations.map((l: { id: string }) => l.id)).toEqual([loc1]);
    expect(bootData.permissions.canViewSensitiveCustomers).toBe(false);
    expect(bootData.permissions.canViewCosts).toBe(false);
    expect(bootData.permissions.hasLocationScope).toBe(true);

    // Staff without customers.sensitive.view gets masked phone & email
    const staffCust = await app.inject({
      method: 'GET',
      url: '/admin/orders/manual/customers?q=Sensitive',
      headers: staffHeaders,
    });
    expect(staffCust.statusCode).toBe(200);
    expect(staffCust.json().data[0].primaryPhone).toMatch(/[*•]/);
    expect(staffCust.json().data[0].primaryEmail).toMatch(/[*•]/);

    // Owner sees unmasked phone
    const ownerCust = await app.inject({
      method: 'GET',
      url: '/admin/orders/manual/customers?q=Sensitive',
      headers: ownerHeaders,
    });
    expect(ownerCust.statusCode).toBe(200);
    expect(ownerCust.json().data[0].primaryPhone).toBe('01712345678');

    // Staff scoped to loc1 CANNOT create order targeting loc2 -> 403
    const forbiddenCreate = await app.inject({
      method: 'POST',
      url: '/admin/orders',
      headers: { ...staffHeaders, 'idempotency-key': crypto.randomUUID() },
      payload: {
        customerId: customer,
        locationId: loc2,
        lines: [{ variantId: '00000000-0000-4000-8000-000000000001', quantity: '1', unitPrice: '100' }],
        deliveryAddress: {
          recipientName: 'Test',
          phone: '01712345678',
          addressLine1: 'House 1',
          countryCode: 'BD',
        },
        paymentMethod: 'COD',
        salesChannel: 'FACEBOOK',
      },
    });
    expect(forbiddenCreate.statusCode).toBe(403);

    // Coupon validation endpoint responds cleanly for orders.create staff
    const couponRes = await app.inject({
      method: 'POST',
      url: '/admin/orders/manual/validate-coupon',
      headers: staffHeaders,
      payload: { code: 'INVALIDCODE', subtotal: '500' },
    });
    expect(couponRes.statusCode).toBe(200);
    expect(couponRes.json().data.valid).toBe(false);
  } finally {
    await app.close();
    await fixture.close();
  }
}, 30_000);
