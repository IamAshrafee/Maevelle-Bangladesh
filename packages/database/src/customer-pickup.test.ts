import { afterAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';

import { createDatabase } from './index.js';
import { createOrganization } from './platform.js';
import { createLocation } from './warehouse.js';
import { adjustInventory } from './inventory.js';
import { createPriceDefinition } from './pricing.js';
import { createCustomer } from './customers.js';
import {
  convertOrderDeliveryMethod,
  createDeliveryPricingRule,
  createManualOrder,
  getOrderForAdmin,
  getOrderPublicTracking,
  getOrderTimeline,
  updateOrderPickupDetails,
  updateOrderStatus,
} from './orders/index.js';
import {
  configurePaymentMethod,
  ensureDefaultPaymentMethods,
  getOrderPaymentSummary,
  listPendingCodCollections,
} from './payments.js';
import {
  getDelivery,
  handOverCustomerPickup,
  listDeliveryPage,
  markPickupReady,
} from './delivery.js';
import {
  createFinancialAccount,
  getFinanceOverview,
  listOutstandingCodSettlementPayments,
} from './finance.js';
import { getCustomerDeliveryHistory } from './delivery-intelligence.js';
import { executeIntegrityRun, listIntegrityFindings, requestIntegrityRun } from './integrity.js';

const database = createDatabase({
  connectionString: process.env.TEST_DATABASE_URL!,
  maxConnections: 8,
});

afterAll(async () => database.close());

async function createPickupFixture() {
  const organization = await createOrganization(database.db, {
    code: `pkp-${crypto.randomUUID().slice(0, 12)}`,
    displayName: 'Pickup Test Org',
    timezone: 'Asia/Dhaka',
    defaultLocale: 'en',
    defaultCurrency: 'BDT',
  });
  const actorId = crypto.randomUUID();
  await sql`
    insert into iam.users (id, email, name)
    values (${actorId}, ${`pickup-${actorId.slice(0, 8)}@example.test`}, 'Pickup Operator')
    on conflict (id) do nothing
  `.execute(database.db);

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

  await createDeliveryPricingRule(database.db, {
    organizationId: organization.id,
    actorId,
    name: 'Standard BD Flat',
    countryCode: 'BD',
    flatAmount: '80.00',
    currency: 'BDT',
    priority: 10,
  });

  const pickupLocation = await createLocation(database.db, {
    organizationId: organization.id,
    actorId,
    code: `PKP-${crypto.randomUUID().slice(0, 5)}`,
    name: 'Kazipara Pickup Hub',
    locationType: 'RETAIL_STORE',
    capabilities: ['STOCK_HOLDING', 'ORDER_FULFILLMENT', 'CUSTOMER_PICKUP'],
    address: {
      addressLine1: 'House 12, Kazipara',
      area: 'Mirpur',
      city: 'Dhaka',
      countryCode: 'BD',
    },
  });

  const warehouseOnly = await createLocation(database.db, {
    organizationId: organization.id,
    actorId,
    code: `WH-${crypto.randomUUID().slice(0, 5)}`,
    name: 'Remote Storage',
    locationType: 'WAREHOUSE',
    capabilities: ['STOCK_HOLDING'],
  });

  const productType = (
    await sql<{ id: string }>`
      insert into catalog.product_types (organization_id, code, name)
      values (${organization.id}, ${`pt-${crypto.randomUUID().slice(0, 6)}`}, 'Apparel')
      returning id
    `.execute(database.db)
  ).rows[0]!;

  const createVariant = async (suffix: string, price = '500.00', qty = '10') => {
    const product = (
      await sql<{ id: string }>`
        insert into catalog.products (organization_id, product_type_id, title, handle, status, publication_status, published_at)
        values (${organization.id}, ${productType.id}, ${`Pickup Item ${suffix}`}, ${`pickup-item-${suffix.toLowerCase()}-${crypto.randomUUID().slice(0, 6)}`}, 'ACTIVE', 'PUBLISHED', now())
        returning id
      `.execute(database.db)
    ).rows[0]!;
    const sku = `PKP-${suffix}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
    const variant = (
      await sql<{ id: string }>`
        insert into catalog.product_variants (organization_id, product_id, sku, sku_normalized, option_signature)
        values (${organization.id}, ${product.id}, ${sku}, ${sku}, 'default')
        returning id
      `.execute(database.db)
    ).rows[0]!;
    await createPriceDefinition(database.db, {
      organizationId: organization.id,
      actorId,
      variantId: variant.id,
      currency: 'BDT',
      amount: price,
      status: 'ACTIVE',
    });
    await adjustInventory(database.db, {
      organizationId: organization.id,
      actorId,
      variantId: variant.id,
      locationId: pickupLocation.id,
      condition: 'SELLABLE',
      quantityDelta: qty,
      reasonCode: 'OPENING_BALANCE',
      idempotencyKey: `inv-${variant.id}`,
    });
    await adjustInventory(database.db, {
      organizationId: organization.id,
      actorId,
      variantId: variant.id,
      locationId: warehouseOnly.id,
      condition: 'SELLABLE',
      quantityDelta: qty,
      reasonCode: 'OPENING_BALANCE',
      idempotencyKey: `inv-wh-${variant.id}`,
    });
    return { productId: product.id, variantId: variant.id };
  };

  const cashAccount = await createFinancialAccount(database.db, {
    organizationId: organization.id,
    actorId,
    accountNumber: `CASH-${crypto.randomUUID().slice(0, 5)}`,
    name: 'Shop Counter Cash',
    accountType: 'CASH',
    currencyCode: 'BDT',
    idempotencyKey: `acc-${crypto.randomUUID()}`,
  });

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
    pickupLocationId: pickupLocation.id,
    warehouseOnlyId: warehouseOnly.id,
    cashAccountId: cashAccount.id,
    bkashMethodId,
    createVariant,
  };
}

describe('Customer Pickup (internal-only) end-to-end', () => {
  it('creates pickup order without delivery address, rejects non-pickup location, and keeps Storefront visibility false', async () => {
    const f = await createPickupFixture();
    const v1 = await f.createVariant('A', '500.00');
    const customer = await createCustomer(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      displayName: 'Walkin Buyer',
      phone: '01711110001',
    });

    await expect(
      createManualOrder(database.db, {
        organizationId: f.organizationId,
        actorId: f.actorId,
        salesChannel: 'FACEBOOK',
        deliveryMethod: 'CUSTOMER_PICKUP',
        locationId: f.warehouseOnlyId,
        pickupLocationId: f.warehouseOnlyId,
        paymentMethod: 'COD',
        customerId: customer.id,
        lines: [{ variantId: v1.variantId, quantity: '1', unitPrice: '500.00' }],
        idempotencyKey: `pkp-bad-${crypto.randomUUID()}`,
      }),
    ).rejects.toThrow(/CUSTOMER_PICKUP/i);

    const order = await createManualOrder(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      salesChannel: 'FACEBOOK',
      deliveryMethod: 'CUSTOMER_PICKUP',
      locationId: f.pickupLocationId,
      pickupLocationId: f.pickupLocationId,
      pickupDetails: {
        addressOverride: 'Kazipara Metro Gate 2',
        instructions: 'Call 15 min before arrival.',
        recipientName: 'Brother Kamal',
        recipientPhone: '০১৭১১১১০১০২',
      },
      paymentMethod: 'COD',
      customerId: customer.id,
      lines: [{ variantId: v1.variantId, quantity: '1', unitPrice: '500.00' }],
      idempotencyKey: `pkp-ok-${crypto.randomUUID()}`,
    });

    expect(order.deliveryMethod).toBe('CUSTOMER_PICKUP');
    expect(order.deliveryAmount).toBe('0.0000');
    expect(order.total).toBe('500.0000');
    expect(order.address).toBeNull();
    expect(order.pickup).toMatchObject({
      locationId: f.pickupLocationId,
      warehouseAddress: 'House 12, Kazipara, Mirpur, Dhaka, BD',
      addressOverride: 'Kazipara Metro Gate 2',
      effectiveAddress: 'Kazipara Metro Gate 2',
      recipientName: 'Brother Kamal',
      recipientPhone: '01711110102',
    });

    // Verify Storefront visibility stays disabled
    const method = (
      await sql<{ customer_visibility: boolean }>`
        select customer_visibility from delivery.delivery_methods
        where organization_id = ${f.organizationId} and code = 'CUSTOMER_PICKUP'
      `.execute(database.db)
    ).rows[0];
    expect(method?.customer_visibility).toBe(false);
  });

  it('supports walk-in immediate handover without pre-packing, collects Pay-at-Pickup cash into Finance, and isolates courier COD & RTO metrics', async () => {
    const f = await createPickupFixture();
    const v1 = await f.createVariant('WALK', '600.00', '5');
    const order = await createManualOrder(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      salesChannel: 'WHATSAPP',
      deliveryMethod: 'CUSTOMER_PICKUP',
      locationId: f.pickupLocationId,
      pickupLocationId: f.pickupLocationId,
      paymentMethod: 'COD',
      customer: { name: 'Instant Pickup', phone: '01722220002' },
      lines: [{ variantId: v1.variantId, quantity: '2', unitPrice: '600.00' }],
      idempotencyKey: `walk-${crypto.randomUUID()}`,
    });

    // No fulfillment exists yet — walk-in handover prepares, deducts stock, delivers, collects cash, and posts to Finance!
    const result = await handOverCustomerPickup(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      orderId: order.id,
      expectedOrderVersion: order.version,
      collectedByName: 'Instant Pickup',
      collectedByPhone: '01722220002',
      note: 'Picked up immediately at counter.',
      collectPaymentNow: true,
      collectedAmount: '1200.00',
      financialAccountId: f.cashAccountId,
      idempotencyKey: `handover-${crypto.randomUUID()}`,
    });

    expect(result.delivery.operationalStatus).toBe('DELIVERED');
    expect(result.delivery.outcomeStatus).toBe('DELIVERED');
    expect(result.delivery.methodCode).toBe('CUSTOMER_PICKUP');
    expect(result.paymentId).not.toBeNull();
    expect(result.financeTransactionId).not.toBeNull();

    // Payment is PAID and nothing remains in pending COD collections.
    const paySummary = await getOrderPaymentSummary(database.db, {
      organizationId: f.organizationId,
      orderId: order.id,
      paymentMethod: 'COD',
      expectedAmount: '1200.0000',
    });
    expect(paySummary.status).toBe('PAID');
    expect(await listPendingCodCollections(database.db, f.organizationId)).toEqual([]);

    // Pickup cash does NOT show up as courier-held COD!
    const outstandingCourier = await listOutstandingCodSettlementPayments(
      database.db,
      f.organizationId,
    );
    expect(outstandingCourier.items).toEqual([]);
    const overview = await getFinanceOverview(database.db, f.organizationId);
    expect(overview.metrics.outstandingCodHeld).toBe('0');
    expect(overview.attention.outstandingCodPayments).toBe(0);

    // Pickup deliveries do NOT distort courier delivery/RTO risk history!
    const history = await getCustomerDeliveryHistory(database.db, {
      organizationId: f.organizationId,
      phone: '01722220002',
    });
    expect(history.totalDeliveries).toBe(0);

    // Inventory deducted from 5 to 3 with 0 reserved.
    const level = (
      await sql<{ sellable_quantity: string; reserved_quantity: string }>`
        select lvl.sellable_quantity::text, lvl.reserved_quantity::text
        from inventory.inventory_levels lvl
        join inventory.inventory_items item on item.id = lvl.inventory_item_id
        where lvl.organization_id = ${f.organizationId}
          and lvl.location_id = ${f.pickupLocationId}
          and item.variant_id = ${v1.variantId}
      `.execute(database.db)
    ).rows[0]!;
    expect(Number(level.sellable_quantity)).toBe(3);
    expect(Number(level.reserved_quantity)).toBe(0);

    // Integrity check remains clean.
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

  it('supports markPickupReady then listing by methodCode, and blocks unpaid prepaid pickup handover', async () => {
    const f = await createPickupFixture();
    const v1 = await f.createVariant('PRE', '450.00');
    const order = await createManualOrder(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      salesChannel: 'ADMIN',
      deliveryMethod: 'CUSTOMER_PICKUP',
      locationId: f.pickupLocationId,
      pickupLocationId: f.pickupLocationId,
      paymentMethod: 'BKASH_MANUAL',
      customer: { name: 'Prepaid Pickup', phone: '01733330003' },
      lines: [{ variantId: v1.variantId, quantity: '1', unitPrice: '450.00' }],
      idempotencyKey: `pre-${crypto.randomUUID()}`,
    });

    const ready = await markPickupReady(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      orderId: order.id,
      idempotencyKey: `rdy-${crypto.randomUUID()}`,
    });
    expect(ready.operationalStatus).toBe('READY_FOR_PICKUP');
    expect(ready.methodCode).toBe('CUSTOMER_PICKUP');

    const page = await listDeliveryPage(database.db, f.organizationId, {
      methodCode: 'CUSTOMER_PICKUP',
    });
    expect(page.items.map((item) => item.id)).toContain(ready.id);
    expect(page.stats.pickupReady).toBe(1);

    await expect(
      handOverCustomerPickup(database.db, {
        organizationId: f.organizationId,
        actorId: f.actorId,
        orderId: order.id,
        idempotencyKey: `blocked-${crypto.randomUUID()}`,
      }),
    ).rejects.toThrow(/verified payment/i);

    const reloaded = await getDelivery(database.db, {
      organizationId: f.organizationId,
      deliveryId: ready.id,
    });
    expect(reloaded.operationalStatus).toBe('READY_FOR_PICKUP');
  });

  it('converts HOME_DELIVERY <-> CUSTOMER_PICKUP and handles both unpaid intent revision and paid delivery-fee refund obligation', async () => {
    const f = await createPickupFixture();
    const v1 = await f.createVariant('CNV', '500.00');

    // 1. Unpaid order: HOME_DELIVERY (580) -> CUSTOMER_PICKUP (500) -> HOME_DELIVERY (580)
    const unpaid = await createManualOrder(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      salesChannel: 'FACEBOOK',
      locationId: f.pickupLocationId,
      paymentMethod: 'COD',
      customer: { name: 'Convert Unpaid', phone: '01744440004' },
      deliveryAddress: {
        recipientName: 'Convert Unpaid',
        phone: '01744440004',
        addressLine1: 'Banani Road 11',
        countryCode: 'BD',
      },
      lines: [{ variantId: v1.variantId, quantity: '1', unitPrice: '500.00' }],
      idempotencyKey: `cnv-u-${crypto.randomUUID()}`,
    });
    expect(unpaid.deliveryAmount).toBe('80.0000');
    expect(unpaid.total).toBe('580.0000');

    const toPickup = await convertOrderDeliveryMethod(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      orderId: unpaid.id,
      expectedVersion: unpaid.version,
      targetMethod: 'CUSTOMER_PICKUP',
      pickupLocationId: f.pickupLocationId,
      reason: 'Customer lives nearby and prefers self-pickup.',
      idempotencyKey: `to-pkp-${crypto.randomUUID()}`,
    });
    expect(toPickup.order.deliveryMethod).toBe('CUSTOMER_PICKUP');
    expect(toPickup.order.deliveryAmount).toBe('0.0000');
    expect(toPickup.order.total).toBe('500.0000');
    expect(toPickup.order.payment.expected).toBe('500.0000');

    const backHome = await convertOrderDeliveryMethod(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      orderId: unpaid.id,
      expectedVersion: toPickup.order.version,
      targetMethod: 'HOME_DELIVERY',
      deliveryAddress: {
        recipientName: 'Convert Unpaid',
        phone: '01744440004',
        addressLine1: 'Gulshan 1',
        countryCode: 'BD',
      },
      reason: 'Customer asked to ship instead.',
      idempotencyKey: `to-hd-${crypto.randomUUID()}`,
    });
    expect(backHome.order.deliveryMethod).toBe('HOME_DELIVERY');
    expect(backHome.order.deliveryAmount).toBe('80.0000');
    expect(backHome.order.total).toBe('580.0000');
    expect(backHome.order.payment.expected).toBe('580.0000');

    // 2. Paid order: HOME_DELIVERY (580 paid) -> CUSTOMER_PICKUP with REFUND_DELIVERY_FEE (80 refund)
    const paid = await createManualOrder(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      salesChannel: 'FACEBOOK',
      locationId: f.pickupLocationId,
      paymentMethod: 'BKASH_MANUAL',
      customer: { name: 'Convert Paid', phone: '01744440005' },
      deliveryAddress: {
        recipientName: 'Convert Paid',
        phone: '01744440005',
        addressLine1: 'Dhanmondi 27',
        countryCode: 'BD',
      },
      lines: [{ variantId: v1.variantId, quantity: '1', unitPrice: '500.00' }],
      idempotencyKey: `cnv-p-${crypto.randomUUID()}`,
    });
    const intentId = (
      await sql<{ id: string }>`
        select id from payments.payment_intents
        where organization_id = ${f.organizationId} and order_id = ${paid.id}
      `.execute(database.db)
    ).rows[0]!.id;
    const attempt = (
      await sql<{ id: string }>`
        insert into payments.payment_attempts (
          organization_id, payment_intent_id, status, customer_reference, normalized_reference, reference_kind
        ) values (${f.organizationId}, ${intentId}, 'VERIFIED', 'TXN-CNV-1', 'TXN-CNV-1', 'TRANSACTION_ID')
        returning id
      `.execute(database.db)
    ).rows[0]!;
    const payment = (
      await sql<{ id: string }>`
        insert into payments.payments (
          organization_id, payment_number, payment_method_id, currency_code, amount,
          external_reference, normalized_external_reference, source_attempt_id, status, confirmed_by_actor_id
        ) values (${f.organizationId}, ${`PAY-${crypto.randomUUID().slice(0, 8)}`}, ${f.bkashMethodId}, 'BDT', 580, 'TXN-CNV-1', 'TXN-CNV-1', ${attempt.id}, 'CONFIRMED', ${f.actorId})
        returning id
      `.execute(database.db)
    ).rows[0]!;
    await sql`
      insert into payments.payment_allocations (organization_id, payment_id, order_id, order_number_snapshot, amount)
      values (${f.organizationId}, ${payment.id}, ${paid.id}, ${paid.orderNumber}, 580)
    `.execute(database.db);

    const convertedPaid = await convertOrderDeliveryMethod(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      orderId: paid.id,
      expectedVersion: paid.version,
      targetMethod: 'CUSTOMER_PICKUP',
      pickupLocationId: f.pickupLocationId,
      paidDeliveryHandling: 'REFUND_DELIVERY_FEE',
      reason: 'Customer switched to pickup; refund delivery fee.',
      idempotencyKey: `cnv-paid-${crypto.randomUUID()}`,
    });

    expect(convertedPaid.refundId).not.toBeNull();
    expect(convertedPaid.order.deliveryAmount).toBe('0.0000');
    expect(convertedPaid.order.total).toBe('500.0000');

    const refundRow = (
      await sql<{ amount: string; component_type: string }>`
        select r.amount::text, ra.component_type
        from payments.refunds r
        join payments.refund_allocations ra on ra.refund_id = r.id
        where r.id = ${convertedPaid.refundId!}
      `.execute(database.db)
    ).rows[0]!;
    expect(refundRow).toEqual({ amount: '80.0000', component_type: 'ORDER_DELIVERY_FEE' });

    const adminDetail = await getOrderForAdmin(database.db, {
      organizationId: f.organizationId,
      orderId: paid.id,
    });
    expect(adminDetail.capabilities.canHandOverPickup).toBe(true);
    expect(adminDetail.capabilities.canConvertToHomeDelivery).toBe(true);
    expect(adminDetail.capabilities.canEditAddress).toBe(false);

    // Paid CUSTOMER_PICKUP -> HOME_DELIVERY with higher fee must be rejected
    await expect(
      convertOrderDeliveryMethod(database.db, {
        organizationId: f.organizationId,
        actorId: f.actorId,
        orderId: paid.id,
        expectedVersion: adminDetail.version,
        targetMethod: 'HOME_DELIVERY',
        deliveryAddress: {
          recipientName: 'Convert Paid',
          phone: '01744440005',
          addressLine1: 'Dhanmondi 27',
          countryCode: 'BD',
        },
        reason: 'Attempt paid fee increase.',
        idempotencyKey: `cnv-paid-inc-${crypto.randomUUID()}`,
      }),
    ).rejects.toThrow(/already-paid pickup order/i);

    // Timeline includes delivery method conversion event
    const timeline = await getOrderTimeline(database.db, {
      organizationId: f.organizationId,
      orderId: unpaid.id,
    });
    expect(
      timeline.filter((e) => e.eventType === 'DELIVERY_METHOD_CONVERTED').length,
    ).toBeGreaterThanOrEqual(2);

    // Public tracking returns non-null countryCode and pickup metadata even without order_addresses
    const tracking = await getOrderPublicTracking(database.db, {
      organizationId: f.organizationId,
      orderNumber: paid.orderNumber,
      phone: '01744440005',
    });
    expect(tracking.destination.countryCode).toBe('BD');
    expect(tracking.deliveryMethod).toBe('CUSTOMER_PICKUP');
    expect(tracking.pickupLocationName).toBe('Kazipara Pickup Hub');

    // Pricing snapshot stays synced after conversion
    const snap = (
      await sql<{ amount: string }>`
        select amount::text from orders.order_delivery_pricing_snapshots
        where organization_id = ${f.organizationId} and order_id = ${unpaid.id}
      `.execute(database.db)
    ).rows[0];
    expect(snap?.amount).toBe('80.0000');
  });

  it('completes CONFIRMED pickup synchronously, rejects idempotency payload drift, and blocks pickupLocationId change with active reservation', async () => {
    const f = await createPickupFixture();
    const otherPickup = await createLocation(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      code: `PKP2-${crypto.randomUUID().slice(0, 5)}`,
      name: 'Uttara Pickup Hub',
      locationType: 'RETAIL_STORE',
      capabilities: ['STOCK_HOLDING', 'ORDER_FULFILLMENT', 'CUSTOMER_PICKUP'],
    });
    const v1 = await f.createVariant('SYNC', '400.00', '5');
    const order = await createManualOrder(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      salesChannel: 'PHONE',
      deliveryMethod: 'CUSTOMER_PICKUP',
      locationId: f.pickupLocationId,
      pickupLocationId: f.pickupLocationId,
      paymentMethod: 'COD',
      customer: { name: 'Sync Buyer', phone: '01755550005' },
      lines: [{ variantId: v1.variantId, quantity: '1', unitPrice: '400.00' }],
      idempotencyKey: `sync-${crypto.randomUUID()}`,
    });

    // Guard changing pickupLocationId when stock is reserved at original location
    await expect(
      updateOrderPickupDetails(database.db, {
        organizationId: f.organizationId,
        actorId: f.actorId,
        orderId: order.id,
        expectedVersion: order.version,
        pickupLocationId: otherPickup.id,
      }),
    ).rejects.toThrow(/reserved at a different warehouse location/i);

    const confirmed = await updateOrderStatus(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      orderId: order.id,
      expectedVersion: order.version,
      nextStatus: 'CONFIRMED',
      idempotencyKey: `conf-${crypto.randomUUID()}`,
    });

    const idemKey = `sync-ho-${crypto.randomUUID()}`;
    const handover = await handOverCustomerPickup(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      orderId: order.id,
      expectedOrderVersion: confirmed.version,
      collectedByName: 'Sync Buyer',
      collectPaymentNow: true,
      collectedAmount: '400.00',
      idempotencyKey: idemKey,
    });
    expect(handover.delivery.operationalStatus).toBe('DELIVERED');

    // Reusing same idempotency key with changed collector name must fail
    await expect(
      handOverCustomerPickup(database.db, {
        organizationId: f.organizationId,
        actorId: f.actorId,
        orderId: order.id,
        expectedOrderVersion: confirmed.version,
        collectedByName: 'Different Collector',
        collectPaymentNow: true,
        collectedAmount: '400.00',
        idempotencyKey: idemKey,
      }),
    ).rejects.toThrow(/idempotency/i);

    // Order is synchronously COMPLETED with completion event recorded
    const after = await getOrderForAdmin(database.db, {
      organizationId: f.organizationId,
      orderId: order.id,
    });
    expect(after.status).toBe('COMPLETED');
    const completionEvent = (
      await sql<{ count: string }>`
        select count(*)::text as count from orders.order_completion_events
        where organization_id = ${f.organizationId} and order_id = ${order.id}
      `.execute(database.db)
    ).rows[0];
    expect(Number(completionEvent?.count ?? 0)).toBe(1);
  });

  it('hands over remaining lines when an earlier partial fulfillment was already dispatched', async () => {
    const f = await createPickupFixture();
    const v1 = await f.createVariant('PART', '300.00', '10');
    const order = await createManualOrder(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      salesChannel: 'ADMIN',
      deliveryMethod: 'CUSTOMER_PICKUP',
      locationId: f.pickupLocationId,
      pickupLocationId: f.pickupLocationId,
      paymentMethod: 'COD',
      customer: { name: 'Partial Pickup', phone: '01766660006' },
      lines: [{ variantId: v1.variantId, quantity: '2', unitPrice: '300.00' }],
      idempotencyKey: `part-${crypto.randomUUID()}`,
    });

    const lineRow = (
      await sql<{ id: string; reservation_allocation_id: string }>`
        select ol.id, alloc.id as reservation_allocation_id
        from orders.order_lines ol
        join orders.order_inventory_reservations bridge
          on bridge.organization_id = ol.organization_id and bridge.order_line_id = ol.id
        join inventory.inventory_reservation_allocations alloc
          on alloc.organization_id = bridge.organization_id and alloc.reservation_id = bridge.reservation_id
        where ol.organization_id = ${f.organizationId} and ol.order_id = ${order.id}
        limit 1
      `.execute(database.db)
    ).rows[0]!;

    // Simulate 1st unit already dispatched in a prior partial fulfillment
    const firstFul = (
      await sql<{ id: string }>`
        insert into fulfillment.fulfillments (
          organization_id, fulfillment_number, order_id, location_id, status, created_by_actor_id, dispatched_at
        ) values (
          ${f.organizationId}, ${`FUL-P1-${crypto.randomUUID().slice(0, 4)}`}, ${order.id}, ${f.pickupLocationId}, 'DISPATCHED', ${f.actorId}, now()
        ) returning id
      `.execute(database.db)
    ).rows[0]!;
    const firstFl = (
      await sql<{ id: string }>`
        insert into fulfillment.fulfillment_lines (organization_id, fulfillment_id, order_line_id, quantity)
        values (${f.organizationId}, ${firstFul.id}, ${lineRow.id}, 1)
        returning id
      `.execute(database.db)
    ).rows[0]!;
    await sql`
      insert into inventory.fulfillment_inventory_allocations (
        organization_id, fulfillment_line_id, reservation_allocation_id
      ) values (${f.organizationId}, ${firstFl.id}, ${lineRow.reservation_allocation_id})
    `.execute(database.db);

    const handover = await handOverCustomerPickup(database.db, {
      organizationId: f.organizationId,
      actorId: f.actorId,
      orderId: order.id,
      idempotencyKey: `part-ho-${crypto.randomUUID()}`,
    });
    expect(handover.delivery.operationalStatus).toBe('DELIVERED');
    expect(Number(handover.delivery.lines[0]?.quantity)).toBe(1);
  });
});
