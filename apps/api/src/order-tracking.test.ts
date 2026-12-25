import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { parseConfig, type RuntimeConfig } from '@maevelle/config';
import { sql } from '@maevelle/database';
import { runMigrations } from '@maevelle/database/migrate';
import { cartFixture, isolatedCartDatabase } from '@maevelle/database/testing/cart';
import { registerOrderRoutes } from './routes/orders.js';

let isolation: Awaited<ReturnType<typeof isolatedCartDatabase>>;
let primaryOrg: Awaited<ReturnType<typeof cartFixture>>;
let foreignOrg: Awaited<ReturnType<typeof cartFixture>>;
let config: RuntimeConfig;
let app: FastifyInstance;
const extraApps: FastifyInstance[] = [];

const orderNumber = 'MV-TRK-2026-01';
const customerPhone = '+8801712345678';
const deliveryPhone = '01899-887766';
const secretStreet = 'House 42, Private Road 7B, Secret Apartment';
const secretEmail = 'private-shopper@example.test';
const secretNote = 'INTERNAL_STAFF_NOTE_DO_NOT_LEAK';

async function buildServer(cfg: RuntimeConfig): Promise<FastifyInstance> {
  const server = Fastify({ logger: false });
  registerOrderRoutes(
    server,
    isolation.database,
    {} as Parameters<typeof registerOrderRoutes>[2],
    cfg,
  );
  extraApps.push(server);
  await server.ready();
  return server;
}

describe('POST /storefront/v1/orders/track on isolated PostgreSQL', () => {
  beforeAll(async () => {
    isolation = await isolatedCartDatabase();
    const db = isolation.database.db;
    await runMigrations(db);
    primaryOrg = await cartFixture(isolation.database);
    foreignOrg = await cartFixture(isolation.database);

    const orgId = primaryOrg.organizationId;

    // Ensure delivery method exists for this org (fixture org created after migration seed).
    const methodRow = await sql<{ id: string }>`
      insert into delivery.delivery_methods (organization_id, code, name, method_type)
      values (${orgId}::uuid, 'HOME_DELIVERY', 'Home delivery', 'HOME_DELIVERY')
      on conflict (organization_id, code) do update set name = excluded.name
      returning id::text
    `.execute(db);
    const deliveryMethodId = methodRow.rows[0]!.id;

    // Warehouse location for fulfillment.
    const locationRow = await sql<{ id: string }>`
      select id::text from warehouse.locations where organization_id = ${orgId}::uuid limit 1
    `.execute(db);
    let locationId = locationRow.rows[0]?.id;
    if (!locationId) {
      const inserted = await sql<{ id: string }>`
        insert into warehouse.locations (organization_id, code, name, location_type)
        values (${orgId}::uuid, 'MAIN-TEST', 'Main Warehouse', 'WAREHOUSE')
        returning id::text
      `.execute(db);
      locationId = inserted.rows[0]!.id;
    }

    // Create order, customer snapshot, delivery address, and line item.
    const orderRow = await sql<{ id: string }>`
      insert into orders.orders (
        organization_id, order_number, source, sales_channel, currency_code,
        order_status, payment_method, subtotal_amount, discount_amount,
        delivery_amount, tax_amount, total_amount, confirmed_at
      ) values (
        ${orgId}::uuid, ${orderNumber}, 'STOREFRONT', 'STOREFRONT', 'BDT',
        'CONFIRMED', 'COD', 2500.00, 200.00,
        80.00, 0, 2380.00, '2026-12-20T10:00:00Z'::timestamptz
      ) returning id::text
    `.execute(db);
    const orderId = orderRow.rows[0]!.id;

    await sql`
      insert into orders.order_customer_snapshots (
        order_id, organization_id, display_name, phone, normalized_phone, email
      ) values (
        ${orderId}::uuid, ${orgId}::uuid, 'Test Shopper', '01712-345678', ${customerPhone}, ${secretEmail}
      )
    `.execute(db);

    await sql`
      insert into orders.order_addresses (
        organization_id, order_id, address_type, recipient_name, phone,
        address_line_1, area, city, district, country_code
      ) values (
        ${orgId}::uuid, ${orderId}::uuid, 'DELIVERY', 'Gift Recipient', ${deliveryPhone},
        ${secretStreet}, 'Banani', 'Dhaka', 'Dhaka', 'BD'
      )
    `.execute(db);

    const lineRow = await sql<{ id: string }>`
      insert into orders.order_lines (
        organization_id, order_id, quantity, sku_snapshot, product_title_snapshot,
        variant_title_snapshot, unit_price, gross_amount, discount_amount, net_amount, line_status
      ) values (
        ${orgId}::uuid, ${orderId}::uuid, 1, 'SKU-TRK-01', 'Emerald Silk Scarf',
        'Deep Green', 2500.00, 2500.00, 200.00, 2300.00, 'ACTIVE'
      ) returning id::text
    `.execute(db);
    const orderLineId = lineRow.rows[0]!.id;

    // Create fulfillment + delivery + courier booking + event + attempt with private internal note.
    const fulfillmentRow = await sql<{ id: string }>`
      insert into fulfillment.fulfillments (
        organization_id, fulfillment_number, order_id, location_id, status, dispatched_at
      ) values (
        ${orgId}::uuid, 'FUL-TRK-01', ${orderId}::uuid, ${locationId}::uuid, 'DISPATCHED',
        '2026-12-21T06:00:00Z'::timestamptz
      ) returning id::text
    `.execute(db);
    const fulfillmentId = fulfillmentRow.rows[0]!.id;

    const fulfillmentLineRow = await sql<{ id: string }>`
      insert into fulfillment.fulfillment_lines (
        organization_id, fulfillment_id, order_line_id, quantity
      ) values (
        ${orgId}::uuid, ${fulfillmentId}::uuid, ${orderLineId}::uuid, 1
      ) returning id::text
    `.execute(db);
    const fulfillmentLineId = fulfillmentLineRow.rows[0]!.id;

    const deliveryRow = await sql<{ id: string }>`
      insert into delivery.deliveries (
        organization_id, delivery_number, order_id, fulfillment_id, delivery_method_id,
        operational_status, outcome_status, recipient_name, recipient_phone,
        address_snapshot, currency_code, manual_carrier_name, tracking_reference,
        handed_over_at, estimated_delivery_at
      ) values (
        ${orgId}::uuid, 'DEL-TRK-01', ${orderId}::uuid, ${fulfillmentId}::uuid, ${deliveryMethodId}::uuid,
        'IN_TRANSIT', 'PENDING', 'Gift Recipient', ${deliveryPhone},
        ${JSON.stringify({ addressLine1: secretStreet, area: 'Banani', city: 'Dhaka' })}::jsonb,
        'BDT', 'Steadfast', 'SF-FALLBACK',
        '2026-12-21T06:30:00Z'::timestamptz, '2026-12-22T12:00:00Z'::timestamptz
      ) returning id::text
    `.execute(db);
    const deliveryId = deliveryRow.rows[0]!.id;

    await sql`
      insert into delivery.delivery_lines (
        organization_id, delivery_id, fulfillment_line_id, order_line_id, quantity
      ) values (
        ${orgId}::uuid, ${deliveryId}::uuid, ${fulfillmentLineId}::uuid, ${orderLineId}::uuid, 1
      )
    `.execute(db);

    await sql`
      insert into delivery.courier_bookings (
        organization_id, delivery_id, provider_code, booking_sequence, status,
        merchant_reference, tracking_number, tracking_url
      ) values (
        ${orgId}::uuid, ${deliveryId}::uuid, 'STEADFAST', 1, 'BOOKED',
        'MREF-TRK-01', 'SF-BOOKED-999', 'https://steadfast.example/track/SF-BOOKED-999'
      )
    `.execute(db);

    await sql`
      insert into delivery.delivery_events (
        organization_id, delivery_id, event_type, normalized_status, source, occurred_at, metadata
      ) values (
        ${orgId}::uuid, ${deliveryId}::uuid, 'IN_TRANSIT', 'IN_TRANSIT', 'PROVIDER',
        '2026-12-21T09:00:00Z'::timestamptz, ${JSON.stringify({ internalNote: secretNote })}::jsonb
      )
    `.execute(db);

    await sql`
      insert into delivery.delivery_attempts (
        organization_id, delivery_id, attempt_number, outcome, notes, attempted_at, next_attempt_at
      ) values (
        ${orgId}::uuid, ${deliveryId}::uuid, 1, 'CUSTOMER_UNAVAILABLE', ${secretNote},
        '2026-12-21T14:00:00Z'::timestamptz, '2026-12-22T10:00:00Z'::timestamptz
      )
    `.execute(db);

    config = parseConfig({
      NODE_ENV: 'test',
      DATABASE_URL: isolation.url,
      TEST_DATABASE_URL: isolation.url,
      BETTER_AUTH_SECRET: 'synthetic-tracking-only-secret-32-characters-long',
      AUTH_ENCRYPTION_KEY: Buffer.alloc(32, 23).toString('base64'),
      STOREFRONT_ORGANIZATION_CODE: primaryOrg.code,
      STOREFRONT_BASE_URL: 'http://localhost:3000',
      BETTER_AUTH_URL: 'http://localhost:3002',
    });
    app = await buildServer(config);
  }, 60_000);

  afterAll(async () => {
    for (const server of extraApps) await server.close();
    if (isolation) await isolation.close();
  });

  it('finds order with # + lowercase order number and Bengali-digit customer phone, omitting PII', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/storefront/v1/orders/track',
      headers: { 'content-type': 'application/json' },
      payload: { orderNumber: ` #${orderNumber.toLowerCase()} `, phone: '০১৭১২-৩৪৫৬৭৮' },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.headers['referrer-policy']).toBe('no-referrer');

    const data = res.json().data;
    expect(data.orderNumber).toBe(orderNumber);
    expect(data.status).toBe('CONFIRMED');
    expect(data.deliveryStatus).toBe('IN_TRANSIT');
    expect(data.delivery).toMatchObject({
      carrierName: 'Steadfast',
      trackingReference: 'SF-BOOKED-999',
      trackingUrl: 'https://steadfast.example/track/SF-BOOKED-999',
    });
    expect(data.shipments).toHaveLength(1);
    expect(data.shipments[0].deliveryNumber).toBe('DEL-TRK-01');
    expect(data.shipments[0].items[0].productTitle).toBe('Emerald Silk Scarf');
    expect(data.shipments[0].events).toHaveLength(1);
    expect(data.shipments[0].attempts).toHaveLength(1);
    expect(data.timeline.length).toBeGreaterThanOrEqual(4);
    expect(data.destination).toEqual({
      area: 'Banani',
      city: 'Dhaka',
      district: 'Dhaka',
      countryCode: 'BD',
    });

    const serialized = JSON.stringify(data);
    expect(serialized).not.toContain(secretStreet);
    expect(serialized).not.toContain(secretEmail);
    expect(serialized).not.toContain(secretNote);
    expect(serialized).not.toContain(customerPhone);
    expect(serialized).not.toContain(deliveryPhone);
  });

  it('allows lookup using the delivery recipient phone number when different from shopper phone', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/storefront/v1/orders/track',
      headers: { 'content-type': 'application/json' },
      payload: { orderNumber, phone: '+8801899887766' },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().data.orderNumber).toBe(orderNumber);
  });

  it('rejects wrong phone numbers and enforces storefront organization isolation', async () => {
    const wrongPhone = await app.inject({
      method: 'POST',
      url: '/storefront/v1/orders/track',
      headers: { 'content-type': 'application/json' },
      payload: { orderNumber, phone: '01700000000' },
    });
    expect(wrongPhone.statusCode).toBe(404);
    expect(wrongPhone.json().error.code).toBe('NOT_FOUND');

    const foreignApp = await buildServer({
      ...config,
      storefrontOrganizationCode: foreignOrg.code,
    });
    const crossTenant = await foreignApp.inject({
      method: 'POST',
      url: '/storefront/v1/orders/track',
      headers: { 'content-type': 'application/json' },
      payload: { orderNumber, phone: '01712345678' },
    });
    expect(crossTenant.statusCode).toBe(404);
  });

  it('rate limits excessive tracking attempts from the same IP', async () => {
    const isolatedCfg = {
      ...config,
      betterAuthSecret: 'different-secret-for-rate-limit-isolation-32-chars',
    };
    const rateApp = await buildServer(isolatedCfg);
    let lastStatus = 0;
    for (let i = 0; i < 21; i += 1) {
      const res = await rateApp.inject({
        method: 'POST',
        url: '/storefront/v1/orders/track',
        headers: { 'content-type': 'application/json' },
        payload: { orderNumber: 'UNKNOWN', phone: '01712345678' },
      });
      lastStatus = res.statusCode;
    }
    expect(lastStatus).toBe(429);
  });
});
