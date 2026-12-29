import { afterAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';

import { createDatabase } from './index.js';
import { createOrganization } from './platform.js';
import { createLocation } from './warehouse.js';
import { adjustInventory } from './inventory.js';
import { createPriceDefinition } from './pricing.js';
import { createCustomer, getCustomerDetail, mergeCustomers } from './customers.js';
import { recalculateCustomerLifecycleInTransaction } from './customers/crm-profile.js';
import {
  cancelOrder,
  cancelOrderLine,
  createManualOrder,
  detectOrderDuplicates,
  evaluateOrderDeliveryRisk,
  updateOrderCustomerContact,
} from './orders/index.js';
import {
  configurePaymentMethod,
  ensureDefaultPaymentMethods,
  getOrderPaymentSummaries,
  getOrderPaymentSummary,
} from './payments.js';
import { createFulfillment } from './fulfillment.js';
import { executeIntegrityRun, listIntegrityFindings, requestIntegrityRun } from './integrity.js';

const database = createDatabase({
  connectionString: process.env.TEST_DATABASE_URL!,
  maxConnections: 8,
});

afterAll(async () => database.close());

async function createBaseFixture() {
  const organization = await createOrganization(database.db, {
    code: `xdom-${crypto.randomUUID().slice(0, 12)}`,
    displayName: 'Cross Domain Test',
    timezone: 'Asia/Dhaka',
    defaultLocale: 'en',
    defaultCurrency: 'BDT',
  });
  const actorId = crypto.randomUUID();
  const productType = (
    await sql<{ id: string }>`
      insert into catalog.product_types (organization_id, code, name)
      values (${organization.id}, ${`pt-${crypto.randomUUID().slice(0, 6)}`}, 'Apparel')
      returning id
    `.execute(database.db)
  ).rows[0]!;
  const location = await createLocation(database.db, {
    organizationId: organization.id,
    actorId,
    code: `LOC-${crypto.randomUUID().slice(0, 6)}`,
    name: 'Main Warehouse',
    locationType: 'WAREHOUSE',
    capabilities: ['STOCK_HOLDING'],
  });
  const createVariant = async (skuSuffix: string, unitPrice: string, stock = '10') => {
    const product = (
      await sql<{ id: string }>`
      insert into catalog.products (organization_id, product_type_id, title, handle, status, publication_status, published_at)
      values (${organization.id}, ${productType.id}, ${`Item ${skuSuffix}`}, ${`item-${skuSuffix.toLowerCase()}-${crypto.randomUUID().slice(0, 6)}`}, 'ACTIVE', 'PUBLISHED', now())
      returning id
      `.execute(database.db)
    ).rows[0]!;
    const skuString = `SKU-${skuSuffix}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
    const variant = (
      await sql<{ id: string }>`
        insert into catalog.product_variants (organization_id, product_id, sku, sku_normalized, option_signature)
        values (${organization.id}, ${product.id}, ${skuString}, ${skuString}, 'default')
        returning id
      `.execute(database.db)
    ).rows[0]!;
    await createPriceDefinition(database.db, {
      organizationId: organization.id,
      actorId,
      variantId: variant.id,
      currency: 'BDT',
      amount: unitPrice,
      status: 'ACTIVE',
    });
    const inv = await adjustInventory(database.db, {
      organizationId: organization.id,
      actorId,
      variantId: variant.id,
      locationId: location.id,
      condition: 'SELLABLE',
      quantityDelta: stock,
      reasonCode: 'OPENING_BALANCE',
      idempotencyKey: `inv-${variant.id}`,
    });
    return { productId: product.id, variantId: variant.id, inventoryItemId: inv.inventoryItemId };
  };

  await ensureDefaultPaymentMethods(database.db, organization.id);
  await configurePaymentMethod(database.db, {
    organizationId: organization.id,
    actorId,
    code: 'BKASH_MANUAL',
    status: 'ACTIVE',
    name: 'bKash Manual',
    instructions: {
      accountNumber: '01700000000',
      accountType: 'Personal',
      note: 'Send money and share TrxID.',
    },
    paymentWindowMinutes: 60,
    displayOrder: 20,
  });
  const deliveryMethodId = (
    await sql<{ id: string }>`
      insert into delivery.delivery_methods (organization_id, code, name, method_type)
      values (${organization.id}, 'HOME_DELIVERY', 'Home delivery', 'HOME_DELIVERY')
      on conflict (organization_id, code) do update set name = excluded.name
      returning id
    `.execute(database.db)
  ).rows[0]!.id;

  const codMethodId = (
    await sql<{ id: string }>`
      select id from payments.payment_methods
      where organization_id = ${organization.id} and code = 'COD'
      limit 1
    `.execute(database.db)
  ).rows[0]!.id;

  const bkashMethodId = (
    await sql<{ id: string }>`
      select id from payments.payment_methods
      where organization_id = ${organization.id} and code = 'BKASH_MANUAL'
      limit 1
    `.execute(database.db)
  ).rows[0]!.id;

  return {
    organizationId: organization.id,
    actorId,
    locationId: location.id,
    codMethodId,
    bkashMethodId,
    deliveryMethodId,
    createVariant,
  };
}

describe('Cross-domain Orders integration invariants', () => {
  it('reconciles discount applications and allocations when cancelling an order line', async () => {
    const f = await createBaseFixture();
    const v1 = await f.createVariant('A', '500.00');
    const v2 = await f.createVariant('B', '500.00');

    const order = await createManualOrder(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      salesChannel: 'FACEBOOK',
      locationId: f.locationId,
      paymentMethod: 'COD',
      customer: { name: 'Rahim', phone: '01711112222' },
      deliveryAddress: {
        recipientName: 'Rahim',
        phone: '01711112222',
        addressLine1: 'House 10, Road 4, Dhanmondi',
        countryCode: 'BD',
      },
      lines: [
        { variantId: v1.variantId, quantity: '1', unitPrice: '500.00' },
        { variantId: v2.variantId, quantity: '1', unitPrice: '500.00' },
      ],
      deliveryAmount: '0',
      discounts: [{ type: 'FIXED_AMOUNT', value: '200.00', label: 'VIP Discount' }],
      idempotencyKey: `man-${crypto.randomUUID()}`,
    });

    expect(order.discountTotal).toBe('200.0000');

    await cancelOrderLine(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      orderId: order.id,
      orderLineId: order.lines[0]!.id,
      expectedVersion: order.version,
      reasonCode: 'CUSTOMER_CHANGED_MIND',
      idempotencyKey: `cline-${crypto.randomUUID()}`,
    });

    const sums = (
      await sql<{
        order_discount: string;
        app_discount: string;
        alloc_discount: string;
      }>`
        select o.discount_amount::text as order_discount,
          coalesce((select sum(a.discount_amount) from orders.order_discount_applications a where a.order_id = o.id), 0)::text as app_discount,
          coalesce((select sum(al.discount_amount) from orders.order_discount_allocations al join orders.order_discount_applications a on a.id = al.discount_application_id where a.order_id = o.id), 0)::text as alloc_discount
        from orders.orders o where o.id = ${order.id}
      `.execute(database.db)
    ).rows[0]!;

    expect(sums.order_discount).toBe('100.0000');
    expect(sums.app_discount).toBe('100.0000');
    expect(sums.alloc_discount).toBe('100.0000');

    const run = await requestIntegrityRun(database.db, {
      organizationId: f.organizationId,
      triggerType: 'TARGETED',
      checkIds: ['commerce.relationships'],
    });
    await executeIntegrityRun(database.db, run.id);
    const findings = await listIntegrityFindings(database.db, {
      organizationId: f.organizationId,
      checkId: 'commerce.relationships',
      page: 1,
      pageSize: 20,
    });
    expect(findings.items).toEqual([]);
  });

  it('reports CANCELLED payment status on cancelled orders even with a stale pending attempt', async () => {
    const f = await createBaseFixture();
    const v1 = await f.createVariant('P', '300.00');
    const order = await createManualOrder(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      salesChannel: 'FACEBOOK',
      locationId: f.locationId,
      paymentMethod: 'BKASH_MANUAL',
      customer: { name: 'Karim', phone: '01722223333' },
      deliveryAddress: {
        recipientName: 'Karim',
        phone: '01722223333',
        addressLine1: 'Banani 11',
        countryCode: 'BD',
      },
      lines: [{ variantId: v1.variantId, quantity: '1', unitPrice: '300.00' }],
      deliveryAmount: '0',
      idempotencyKey: `man-${crypto.randomUUID()}`,
    });

    const intentId = (
      await sql<{ id: string }>`
        select id from payments.payment_intents
        where organization_id = ${f.organizationId} and order_id = ${order.id}
      `.execute(database.db)
    ).rows[0]!.id;

    await sql`
      insert into payments.payment_attempts (
        organization_id, payment_intent_id, status, customer_reference, normalized_reference, reference_kind
      ) values (
        ${f.organizationId}, ${intentId}, 'PENDING_VERIFICATION', 'TXN-STALE-1', 'TXN-STALE-1', 'TRANSACTION_ID'
      )
    `.execute(database.db);

    await cancelOrder(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      orderId: order.id,
      expectedVersion: order.version,
      reasonCode: 'CUSTOMER_CANCELLED',
      idempotencyKey: `cancel-${crypto.randomUUID()}`,
    });

    const single = await getOrderPaymentSummary(database.db, {
      organizationId: f.organizationId,
      orderId: order.id,
      paymentMethod: 'BKASH_MANUAL',
      expectedAmount: '300.0000',
    });
    const batched = await getOrderPaymentSummaries(database.db, {
      organizationId: f.organizationId,
      items: [
        { orderId: order.id, paymentMethod: 'BKASH_MANUAL', expectedAmount: '300.0000' },
      ],
    });
    expect(single.status).toBe('CANCELLED');
    expect(batched.get(order.id)?.status).toBe('CANCELLED');
  });

  it('logs SYSTEM actor_type on cancellation refund obligations created by system cancellations', async () => {
    const f = await createBaseFixture();
    const v1 = await f.createVariant('SYS', '250.00');
    const order = await createManualOrder(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      salesChannel: 'FACEBOOK',
      locationId: f.locationId,
      paymentMethod: 'BKASH_MANUAL',
      customer: { name: 'System Cancel', phone: '01733334444' },
      deliveryAddress: {
        recipientName: 'System Cancel',
        phone: '01733334444',
        addressLine1: 'Mirpur 10',
        countryCode: 'BD',
      },
      lines: [{ variantId: v1.variantId, quantity: '1', unitPrice: '250.00' }],
      deliveryAmount: '0',
      idempotencyKey: `man-${crypto.randomUUID()}`,
    });

    const intentId = (
      await sql<{ id: string }>`
        select id from payments.payment_intents
        where organization_id = ${f.organizationId} and order_id = ${order.id}
      `.execute(database.db)
    ).rows[0]!.id;
    const attempt = (
      await sql<{ id: string }>`
        insert into payments.payment_attempts (
          organization_id, payment_intent_id, status, customer_reference, normalized_reference, reference_kind
        ) values (
          ${f.organizationId}, ${intentId}, 'VERIFIED', 'TXN-SYS-1', 'TXN-SYS-1', 'TRANSACTION_ID'
        ) returning id
      `.execute(database.db)
    ).rows[0]!;
    const payment = (
      await sql<{ id: string }>`
        insert into payments.payments (
          organization_id, payment_number, payment_method_id, currency_code, amount,
          external_reference, normalized_external_reference, source_attempt_id, status, confirmed_by_actor_id
        ) values (
          ${f.organizationId}, ${`PAY-${crypto.randomUUID().slice(0, 8)}`}, ${f.bkashMethodId},
          'BDT', 250, 'TXN-SYS-1', 'TXN-SYS-1', ${attempt.id}, 'CONFIRMED', ${f.actorId}
        ) returning id
      `.execute(database.db)
    ).rows[0]!;
    await sql`
      insert into payments.payment_allocations (organization_id, payment_id, order_id, order_number_snapshot, amount)
      values (${f.organizationId}, ${payment.id}, ${order.id}, ${order.orderNumber}, 250)
    `.execute(database.db);

    await cancelOrder(database.db, {
      organizationId: f.organizationId,
      actorId: crypto.randomUUID(),
      actorType: 'SYSTEM',
      orderId: order.id,
      expectedVersion: order.version,
      reasonCode: 'SYSTEM_CANCEL',
      idempotencyKey: `sysc-${crypto.randomUUID()}`,
    });

    const audit = (
      await sql<{ actor_type: string; actor_id: string | null }>`
        select actor_type, actor_id
        from audit.audit_events
        where organization_id = ${f.organizationId}
          and action = 'payments.refund.created_for_order_cancellation'
        limit 1
      `.execute(database.db)
    ).rows[0]!;
    expect(audit).toEqual({ actor_type: 'SYSTEM', actor_id: null });
  });

  it('computes customer delivered/returned counts, excludes UNALLOCATED_RECEIPT refunds, bumps last_activity_at, and handles alias lifecycle', async () => {
    const f = await createBaseFixture();
    const v1 = await f.createVariant('C', '400.00');
    const source = await createCustomer(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      displayName: 'Source Alias',
      phone: '01744445555',
    });
    const target = await createCustomer(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      displayName: 'Canonical Target',
      phone: '01744446666',
    });

    // Clear last_activity_at to verify manual order bumps it.
    await sql`
      update customers.customers set last_activity_at = null, lifecycle_stage = 'ENGAGED_PROSPECT'
      where organization_id = ${f.organizationId} and id = ${target.id}
    `.execute(database.db);

    const order = await createManualOrder(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      salesChannel: 'FACEBOOK',
      locationId: f.locationId,
      paymentMethod: 'COD',
      customerId: target.id,
      deliveryAddress: {
        recipientName: 'Canonical Target',
        phone: '01744446666',
        addressLine1: 'Uttara Sector 7',
        countryCode: 'BD',
      },
      lines: [{ variantId: v1.variantId, quantity: '1', unitPrice: '400.00' }],
      deliveryAmount: '0',
      idempotencyKey: `man-${crypto.randomUUID()}`,
    });

    const afterOrder = (
      await sql<{ last_activity_at: Date | null }>`
        select last_activity_at from customers.customers
        where organization_id = ${f.organizationId} and id = ${target.id}
      `.execute(database.db)
    ).rows[0]!;
    expect(afterOrder.last_activity_at).not.toBeNull();

    // ENGAGED_PROSPECT must not downgrade back to PROSPECT when completed_orders === 0.
    const preserved = await recalculateCustomerLifecycleInTransaction(database.db, {
      organizationId: f.organizationId,
      customerId: target.id,
    });
    expect(preserved).toBe('ENGAGED_PROSPECT');

    // Seed a delivered delivery and an open return case on this order.
    const fulfillment = await createFulfillment(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      orderId: order.id,
      locationId: f.locationId,
      lines: [{ orderLineId: order.lines[0]!.id, quantity: '1' }],
      idempotencyKey: `ful-${crypto.randomUUID()}`,
    });
    const delivery = (
      await sql<{ id: string }>`
        insert into delivery.deliveries (
          organization_id, delivery_number, order_id, fulfillment_id, delivery_method_id, recipient_name, recipient_phone,
          address_snapshot, operational_status, outcome_status, cod_required, currency_code, delivered_at
        ) values (
          ${f.organizationId}, ${`DLV-${crypto.randomUUID().slice(0, 8)}`}, ${order.id}, ${fulfillment.id}, ${f.deliveryMethodId},
          'Canonical Target', '01744446666', '{}'::jsonb, 'DELIVERED', 'DELIVERED', false, 'BDT', now()
        ) returning id
      `.execute(database.db)
    ).rows[0]!;

    // Record a completed refund splitting ORDER_TOTAL (50) and UNALLOCATED_RECEIPT (25).
    const payment = (
      await sql<{ id: string }>`
        insert into payments.payments (
          organization_id, payment_number, payment_method_id, currency_code, amount,
          external_reference, normalized_external_reference, source_delivery_id, status, confirmed_by_actor_id
        ) values (
          ${f.organizationId}, ${`PAY-${crypto.randomUUID().slice(0, 8)}`}, ${f.codMethodId},
          'BDT', 425, 'COD-REF-1', 'COD-REF-1', ${delivery.id}, 'CONFIRMED', ${f.actorId}
        ) returning id
      `.execute(database.db)
    ).rows[0]!;
    await sql`
      insert into payments.payment_allocations (organization_id, payment_id, order_id, order_number_snapshot, amount)
      values (${f.organizationId}, ${payment.id}, ${order.id}, ${order.orderNumber}, 400)
    `.execute(database.db);
    const refund = (
      await sql<{ id: string }>`
        insert into payments.refunds (
          organization_id, refund_number, order_id, payment_id, payment_method_id,
          currency_code, amount, reason_code, status, completed_at
        ) values (
          ${f.organizationId}, ${`RFD-${crypto.randomUUID().slice(0, 8)}`}, ${order.id}, ${payment.id},
          ${f.codMethodId}, 'BDT', 75, 'OVERPAYMENT', 'COMPLETED', now()
        ) returning id
      `.execute(database.db)
    ).rows[0]!;
    await sql`
      insert into payments.refund_allocations (organization_id, refund_id, component_type, amount)
      values
        (${f.organizationId}, ${refund.id}, 'ORDER_TOTAL', 50),
        (${f.organizationId}, ${refund.id}, 'UNALLOCATED_RECEIPT', 25)
    `.execute(database.db);
    await sql`
      insert into returns.return_cases (
        organization_id, return_number, order_id, case_type, case_status, authorization_status,
        transport_status, receipt_status, inspection_status, commercial_resolution_status,
        origin_channel, reason_code
      ) values (
        ${f.organizationId}, ${`RET-${crypto.randomUUID().slice(0, 8)}`}, ${order.id}, 'CUSTOMER_RETURN',
        'OPEN', 'APPROVED', 'EXPECTED', 'NOT_RECEIVED', 'PENDING', 'PENDING', 'ADMIN', 'DEFECTIVE'
      )
    `.execute(database.db);

    const detail = await getCustomerDetail(database.db, f.organizationId, target.id);
    expect(detail.commerceMetrics?.deliveredOrders).toBe(1);
    expect(detail.commerceMetrics?.returnedOrders).toBe(1);
    expect(detail.commerceMetrics?.refundedAmount).toBe('50.0000');

    // Verify lifecycle recalculation called with a merged alias resolves to canonical customer.
    const sourceDetail = await getCustomerDetail(database.db, f.organizationId, source.id);
    await mergeCustomers(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      sourceCustomerId: source.id,
      targetCustomerId: target.id,
      sourceExpectedVersion: sourceDetail.version,
      targetExpectedVersion: detail.version,
      reason: 'Same shopper.',
      idempotencyKey: `merge-${crypto.randomUUID()}`,
    });
    await sql`
      update orders.orders set order_status = 'COMPLETED', completed_at = now(), customer_id = ${source.id}
      where organization_id = ${f.organizationId} and id = ${order.id}
    `.execute(database.db);
    const stage = await recalculateCustomerLifecycleInTransaction(database.db, {
      organizationId: f.organizationId,
      customerId: source.id,
    });
    expect(stage).toBe('FIRST_TIME_BUYER');
    const canonicalStage = (
      await sql<{ lifecycle_stage: string }>`
        select lifecycle_stage from customers.customers
        where organization_id = ${f.organizationId} and id = ${target.id}
      `.execute(database.db)
    ).rows[0]!.lifecycle_stage;
    expect(canonicalStage).toBe('FIRST_TIME_BUYER');
  });

  it('normalizes Bangla phone digits, invalidates risk cache on phone change, and detects alias duplicates', async () => {
    const f = await createBaseFixture();
    const v1 = await f.createVariant('DUP', '300.00');
    const c1 = await createCustomer(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      displayName: 'Alias One',
      phone: '01755551111',
    });
    const c2 = await createCustomer(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      displayName: 'Alias Two',
      phone: '01755552222',
    });
    const order1 = await createManualOrder(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      salesChannel: 'FACEBOOK',
      locationId: f.locationId,
      paymentMethod: 'COD',
      customerId: c1.id,
      deliveryAddress: {
        recipientName: 'Alias One',
        phone: '01755551111',
        addressLine1: 'Address 1',
        countryCode: 'BD',
      },
      lines: [{ variantId: v1.variantId, quantity: '1', unitPrice: '300.00' }],
      deliveryAmount: '0',
      idempotencyKey: `o1-${crypto.randomUUID()}`,
    });
    const order2 = await createManualOrder(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      salesChannel: 'FACEBOOK',
      locationId: f.locationId,
      paymentMethod: 'COD',
      customerId: c2.id,
      deliveryAddress: {
        recipientName: 'Alias Two',
        phone: '01755552222',
        addressLine1: 'Address 2',
        countryCode: 'BD',
      },
      lines: [{ variantId: v1.variantId, quantity: '1', unitPrice: '300.00' }],
      deliveryAmount: '0',
      idempotencyKey: `o2-${crypto.randomUUID()}`,
    });

    const d1 = await getCustomerDetail(database.db, f.organizationId, c1.id);
    const d2 = await getCustomerDetail(database.db, f.organizationId, c2.id);
    await mergeCustomers(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      sourceCustomerId: c1.id,
      targetCustomerId: c2.id,
      sourceExpectedVersion: d1.version,
      targetExpectedVersion: d2.version,
      reason: 'Confirmed alias.',
      idempotencyKey: `m-${crypto.randomUUID()}`,
    });

    const dupes = await detectOrderDuplicates(database.db, {
      organizationId: f.organizationId,
      orderId: order2.id,
    });
    expect(dupes.some((d) => d.orderId === order1.id)).toBe(true);

    // Populate risk evaluation cache then change phone with Bangla digits.
    await evaluateOrderDeliveryRisk(database.db, {
      organizationId: f.organizationId,
      orderId: order2.id,
      forceRefresh: true,
    });
    const beforeCache = (
      await sql<{ cnt: string }>`
        select count(*)::text as cnt from orders.order_delivery_risk_evaluations
        where organization_id = ${f.organizationId} and order_id = ${order2.id}
      `.execute(database.db)
    ).rows[0]!.cnt;
    expect(beforeCache).toBe('1');

    await updateOrderCustomerContact(database.db, {
      organizationId: f.organizationId,
      orderId: order2.id,
      actorId: f.actorId,
      displayName: 'Alias Two Updated',
      phone: '০১৭৫৫৫৫৯৯৯৯',
      reason: 'Customer updated phone.',
      idempotencyKey: `upd-${crypto.randomUUID()}`,
    });

    const afterCache = (
      await sql<{ cnt: string }>`
        select count(*)::text as cnt from orders.order_delivery_risk_evaluations
        where organization_id = ${f.organizationId} and order_id = ${order2.id}
      `.execute(database.db)
    ).rows[0]!.cnt;
    expect(afterCache).toBe('0');

    const snap = (
      await sql<{ normalized_phone: string }>`
        select normalized_phone from orders.order_customer_snapshots
        where organization_id = ${f.organizationId} and order_id = ${order2.id}
      `.execute(database.db)
    ).rows[0]!;
    expect(snap.normalized_phone).toBe('+8801755559999');
  });

  it('rejects duplicate orderLineId in createFulfillment', async () => {
    const f = await createBaseFixture();
    const v1 = await f.createVariant('FL', '200.00');
    const order = await createManualOrder(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      salesChannel: 'FACEBOOK',
      locationId: f.locationId,
      paymentMethod: 'COD',
      customer: { name: 'Ful Test', phone: '01766667777' },
      deliveryAddress: {
        recipientName: 'Ful Test',
        phone: '01766667777',
        addressLine1: 'Gulshan 2',
        countryCode: 'BD',
      },
      lines: [{ variantId: v1.variantId, quantity: '2', unitPrice: '200.00' }],
      deliveryAmount: '0',
      idempotencyKey: `fl-${crypto.randomUUID()}`,
    });
    const lineId = order.lines[0]!.id;
    await expect(
      createFulfillment(database.db, {
        organizationId: f.organizationId,
        actorId: f.actorId,
        orderId: order.id,
        locationId: f.locationId,
        lines: [
          { orderLineId: lineId, quantity: '1' },
          { orderLineId: lineId, quantity: '1' },
        ],
        idempotencyKey: `dupful-${crypto.randomUUID()}`,
      }),
    ).rejects.toThrow(/unique/i);
  });

  it('detects discount mismatch, subtotal mismatch, and cancelled order ready payment intent in commerce.relationships', async () => {
    const f = await createBaseFixture();
    const v1 = await f.createVariant('INT', '300.00');
    const order = await createManualOrder(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      salesChannel: 'FACEBOOK',
      locationId: f.locationId,
      paymentMethod: 'COD',
      customer: { name: 'Integrity User', phone: '01777778888' },
      deliveryAddress: {
        recipientName: 'Integrity User',
        phone: '01777778888',
        addressLine1: 'Mohakhali',
        countryCode: 'BD',
      },
      lines: [{ variantId: v1.variantId, quantity: '1', unitPrice: '300.00' }],
      deliveryAmount: '0',
      idempotencyKey: `int-${crypto.randomUUID()}`,
    });

    await sql`
      update orders.orders set subtotal_amount = 999, discount_amount = 50, total_amount = 949
      where id = ${order.id}
    `.execute(database.db);

    const cancelledOrder = await createManualOrder(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      salesChannel: 'FACEBOOK',
      locationId: f.locationId,
      paymentMethod: 'COD',
      customer: { name: 'Cancelled Ready', phone: '01777779999' },
      deliveryAddress: {
        recipientName: 'Cancelled Ready',
        phone: '01777779999',
        addressLine1: 'Badda',
        countryCode: 'BD',
      },
      lines: [{ variantId: v1.variantId, quantity: '1', unitPrice: '300.00' }],
      deliveryAmount: '0',
      idempotencyKey: `intc-${crypto.randomUUID()}`,
    });
    await sql`update orders.orders set order_status = 'CANCELLED' where id = ${cancelledOrder.id}`.execute(
      database.db,
    );

    const run = await requestIntegrityRun(database.db, {
      organizationId: f.organizationId,
      triggerType: 'TARGETED',
      checkIds: ['commerce.relationships'],
    });
    await executeIntegrityRun(database.db, run.id);
    const findings = await listIntegrityFindings(database.db, {
      organizationId: f.organizationId,
      checkId: 'commerce.relationships',
      page: 1,
      pageSize: 20,
    });
    const codes = findings.items.map((item) => item.code).sort();
    expect(codes).toEqual([
      'CANCELLED_ORDER_READY_PAYMENT_INTENT',
      'ORDER_DISCOUNT_APPLICATIONS_MISMATCH',
      'ORDER_SUBTOTAL_LINES_MISMATCH',
    ]);
  });
});
