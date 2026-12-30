import { afterAll, describe, expect, it, vi } from 'vitest';
import { sql } from 'kysely';

import {
  addGuestCartLine,
  applyGuestCartCoupon,
  commitCartMerge,
  createGuestCart,
  establishAccountCart,
  previewCartMerge,
} from './cart.js';
import { createDatabase } from './index.js';
import { adjustInventory } from './inventory.js';
import {
  cancelOrder,
  cancelOrderLine,
  createCheckout,
  createDeliveryPricingRule,
  getOrderForCheckout,
  listDeliveryPricingRules,
  placeOrder,
  simulateDeliveryPricingRuleQuote,
  updateCheckoutAddress,
  updateCheckoutContact,
  updateDeliveryPricingRule,
  updateOrderStatus,
  updateOrderDeliveryAddress,
  recordOrderVerification,
  listOrderVerifications,
  getOrderTimeline,
  evaluateOrderDeliveryRisk,
  detectOrderDuplicates,
  getOrderForAdmin,
} from './orders/index.js';
import type { OrderDomainError } from './orders/types.js';
import { createOrganization } from './platform.js';
import { createPriceDefinition } from './pricing.js';
import { createCouponCode, createPromotion } from './promotions.js';
import { createLocation } from './warehouse.js';
import { resolveOrEnrollShopper } from './shopper.js';

const database = createDatabase({
  connectionString: process.env.TEST_DATABASE_URL!,
  maxConnections: 10,
});
afterAll(async () => database.close());

async function fixture(quantity = '2') {
  const organization = await createOrganization(database.db, {
    code: `order-${crypto.randomUUID().slice(0, 12)}`,
    displayName: 'Order test',
    timezone: 'UTC',
    defaultLocale: 'en',
    defaultCurrency: 'BDT',
  });
  const actorId = crypto.randomUUID();
  const productType = await sql<{
    id: string;
  }>`insert into catalog.product_types (organization_id, code, name) values (${organization.id}, ${`hat-${crypto.randomUUID().slice(0, 4)}`}, 'Hat') returning id`.execute(
    database.db,
  );
  const product = await sql<{
    id: string;
  }>`insert into catalog.products (organization_id, product_type_id, handle, title, status, publication_status, published_at) values (${organization.id}, ${productType.rows[0]!.id}, ${`order-hat-${crypto.randomUUID().slice(0, 8)}`}, 'Order Hat', 'ACTIVE', 'PUBLISHED', now()) returning id`.execute(
    database.db,
  );
  const skuString = `ORDER-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const variant = await sql<{
    id: string;
  }>`insert into catalog.product_variants (organization_id, product_id, sku, sku_normalized, option_signature) values (${organization.id}, ${product.rows[0]!.id}, ${skuString}, ${skuString}, 'default') returning id`.execute(
    database.db,
  );
  const location = await createLocation(database.db, {
    organizationId: organization.id,
    actorId,
    code: `ORD-${crypto.randomUUID().slice(0, 5)}`,
    name: 'Order warehouse',
    locationType: 'WAREHOUSE',
    capabilities: ['STOCK_HOLDING'],
  });
  await adjustInventory(database.db, {
    organizationId: organization.id,
    actorId,
    variantId: variant.rows[0]!.id,
    locationId: location.id,
    condition: 'SELLABLE',
    quantityDelta: quantity,
    reasonCode: 'OPENING_BALANCE',
    idempotencyKey: crypto.randomUUID(),
  });
  await createPriceDefinition(database.db, {
    organizationId: organization.id,
    actorId,
    variantId: variant.rows[0]!.id,
    currency: 'BDT',
    amount: '1290.0000',
  });
  return { organizationId: organization.id, actorId, variantId: variant.rows[0]!.id };
}

async function checkoutFor(input: Awaited<ReturnType<typeof fixture>>) {
  const cart = await createGuestCart(database.db, {
    organizationId: input.organizationId,
    currency: 'BDT',
  });
  const withLine = await addGuestCartLine(database.db, {
    token: cart.token,
    variantId: input.variantId,
    quantity: '1',
    expectedVersion: cart.cart.version,
    idempotencyKey: crypto.randomUUID(),
  });
  const checkout = await createCheckout(database.db, { cartToken: cart.token });
  const contact = await updateCheckoutContact(database.db, {
    checkoutToken: checkout.token,
    cartToken: cart.token,
    expectedVersion: checkout.checkout.version,
    contact: { name: 'Guest Buyer', phone: '01700000000' },
  });
  const addressed = await updateCheckoutAddress(database.db, {
    checkoutToken: checkout.token,
    cartToken: cart.token,
    expectedVersion: contact.version,
    address: {
      recipientName: 'Guest Buyer',
      phone: '01700000000',
      addressLine1: '1 Checkout Lane',
      countryCode: 'BD',
    },
  });
  return { cart, checkout, addressed, withLine };
}

async function submit(
  flow: {
    cart: { token: string };
    checkout: { token: string };
    addressed: { calculationVersion: number; calculationFingerprint: string };
  },
  idempotencyKey = crypto.randomUUID(),
) {
  return placeOrder(database.db, {
    checkoutToken: flow.checkout.token,
    cartToken: flow.cart.token,
    acceptedCalculationVersion: flow.addressed.calculationVersion,
    acceptedCalculationFingerprint: flow.addressed.calculationFingerprint,
    idempotencyKey,
  });
}

async function balances(input: Awaited<ReturnType<typeof fixture>>) {
  const result = await sql<{ sellable: string; reserved: string }>`
    select sum(sellable_quantity)::text as sellable, sum(reserved_quantity)::text as reserved
    from inventory.inventory_levels level join inventory.inventory_items item on item.id = level.inventory_item_id
    where item.organization_id = ${input.organizationId} and item.variant_id = ${input.variantId}
  `.execute(database.db);
  return result.rows[0];
}

describe('atomic guest checkout and COD Orders', () => {
  it('commits immutable snapshots and one reservation without physically deducting stock, then releases once on cancellation', async () => {
    const input = await fixture();
    const flow = await checkoutFor(input);
    const placed = await submit(flow);
    expect(placed.kind).toBe('PLACED');
    if (placed.kind !== 'PLACED') return;
    expect(placed.order).toMatchObject({
      status: 'PENDING',
      paymentMethod: 'COD',
      merchandiseNet: '1290.0000',
      customer: { displayName: 'Guest Buyer' },
    });
    expect(await balances(input)).toEqual({ sellable: '2.000000', reserved: '1.000000' });
    const orderCustomer = await sql<{ customer_id: string }>`
      select customer_id from orders.orders where id = ${placed.order.id}
    `.execute(database.db);
    await sql`update customers.customers set display_name = 'Changed after order' where id = ${orderCustomer.rows[0]!.customer_id}`.execute(
      database.db,
    );
    const snapshot = await sql<{
      display_name: string;
    }>`select display_name from orders.order_customer_snapshots where order_id = ${placed.order.id}`.execute(
      database.db,
    );
    expect(snapshot.rows[0]?.display_name).toBe('Guest Buyer');
    await sql`update catalog.products set title = 'Changed after order' where organization_id = ${input.organizationId}`.execute(
      database.db,
    );
    await sql`update catalog.product_variants set sku = 'CHANGED-SKU', sku_normalized = 'CHANGED-SKU' where id = ${input.variantId}`.execute(
      database.db,
    );
    expect((await getOrderForCheckout(database.db, flow.checkout.token)).lines[0]).toMatchObject({
      productTitle: 'Order Hat',
    });
    const version = await sql<{
      version: string;
    }>`select version::text from orders.orders where id = ${placed.order.id}`.execute(database.db);
    await updateOrderStatus(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      orderId: placed.order.id,
      expectedVersion: Number(version.rows[0]!.version),
      nextStatus: 'CONFIRMED',
    });
    await expect(
      cancelOrder(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        orderId: placed.order.id,
        expectedVersion: Number(version.rows[0]!.version),
        reasonCode: 'CUSTOMER_REQUEST',
        idempotencyKey: crypto.randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'STALE_VERSION' } satisfies Partial<OrderDomainError>);
    const freshVersion = await sql<{
      version: string;
    }>`select version::text from orders.orders where id = ${placed.order.id}`.execute(database.db);
    const cancellationKey = crypto.randomUUID();
    const cancelled = await cancelOrder(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      orderId: placed.order.id,
      expectedVersion: Number(freshVersion.rows[0]!.version),
      reasonCode: 'CUSTOMER_REQUEST',
      idempotencyKey: cancellationKey,
    });
    expect(cancelled).toMatchObject({ releasedReservations: 1, order: { status: 'CANCELLED' } });
    expect(await balances(input)).toEqual({ sellable: '2.000000', reserved: '0.000000' });
    const canonicalRetry = await cancelOrder(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      orderId: placed.order.id,
      expectedVersion: Number(freshVersion.rows[0]!.version),
      reasonCode: 'CUSTOMER_REQUEST',
      idempotencyKey: cancellationKey,
    });
    expect(canonicalRetry).toMatchObject({ releasedReservations: 1, cancelledFulfillments: 0 });
    const retry = await cancelOrder(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      orderId: placed.order.id,
      expectedVersion: 1,
      reasonCode: 'CUSTOMER_REQUEST',
      idempotencyKey: crypto.randomUUID(),
    });
    expect(retry.releasedReservations).toBe(0);
    expect(await balances(input)).toEqual({ sellable: '2.000000', reserved: '0.000000' });
  });

  it('allows only one real PostgreSQL last-unit winner with no residual failed Order', async () => {
    const input = await fixture('1');
    const [first, second] = await Promise.all([checkoutFor(input), checkoutFor(input)]);
    const attempts = await Promise.allSettled([submit(first), submit(second)]);
    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    const failed = attempts.find((attempt) => attempt.status === 'rejected');
    expect(failed?.status).toBe('rejected');
    if (failed?.status === 'rejected')
      expect(failed.reason).toMatchObject({ code: 'OUT_OF_STOCK' });
    const orders = await sql<{
      count: string;
    }>`select count(*)::text as count from orders.orders where organization_id = ${input.organizationId}`.execute(
      database.db,
    );
    expect(orders.rows[0]?.count).toBe('1');
    expect(await balances(input)).toEqual({ sellable: '1.000000', reserved: '1.000000' });
  });

  it('serializes guest placement behind an in-flight Cart merge without creating an Order', async () => {
    const input = await fixture();
    const flow = await checkoutFor(input);
    const db = database.db;
    const email = `cart-order-race-${crypto.randomUUID()}@example.test`;
    const user = await sql<{ id: string }>`
      insert into iam.users(name,email,email_normalized,email_verified)
      values('Synthetic Cart shopper',${email},${email},true) returning id
    `.execute(db);
    const principal = await resolveOrEnrollShopper(db, input.organizationId, user.rows[0]!.id);
    expect(principal).toBeTruthy();
    const owner = { ...principal!, currency: 'BDT' };
    const account = await establishAccountCart(db, owner);
    const selection = {
      ownerContext: account.ownerContext,
      guestCartId: flow.cart.cart.id,
      guestOwnerContext: flow.cart.cart.ownerContext,
    };
    const review = await previewCartMerge(db, owner, selection, flow.cart.token);
    await sql`
      create function cart.pause_merge_for_placement_test() returns trigger language plpgsql as $$ begin
        if new.status='MERGED' then perform pg_advisory_xact_lock(30302); end if;
        return new;
      end $$;
      create trigger pause_merge_for_placement_test before update on cart.carts
        for each row execute function cart.pause_merge_for_placement_test()
    `.execute(db);
    try {
      const operations = await db.transaction().execute(async (blocker) => {
        await sql`select pg_advisory_xact_lock(30302)`.execute(blocker);
        const merge = commitCartMerge(
          db,
          owner,
          {
            ...selection,
            version: account.version,
            reviewFingerprint: review.reviewFingerprint,
          },
          crypto.randomUUID(),
          flow.cart.token,
        );
        const merged = Promise.allSettled([merge]);
        const findMerger = () =>
          sql<{ pid: number }>`
          select pid from pg_locks
          where locktype='advisory' and not granted and classid=0 and objid=30302
        `.execute(blocker);
        const mergerPid = await vi.waitFor(
          async () => {
            const result = await findMerger();
            expect(result.rows[0]?.pid).toBeDefined();
            return result.rows[0]!.pid;
          },
          { timeout: 1500, interval: 20 },
        );
        const placed = Promise.allSettled([submit(flow)]);
        await vi.waitFor(
          async () => {
            const waiting = await sql`
            select pid from pg_locks where not granted and ${mergerPid}=any(pg_blocking_pids(pid))
          `.execute(blocker);
            expect(waiting.rows.length).toBeGreaterThan(0);
          },
          { timeout: 1500, interval: 20 },
        );
        return { merged, placed };
      });
      expect((await operations.merged)[0]).toMatchObject({
        status: 'fulfilled',
        value: { version: 2 },
      });
      expect((await operations.placed)[0]).toMatchObject({
        status: 'rejected',
        reason: { code: 'NOT_FOUND' },
      });
      expect(await balances(input)).toEqual({ sellable: '2.000000', reserved: '0.000000' });
      const orders =
        await sql`select id from orders.orders where organization_id=${input.organizationId}`.execute(
          db,
        );
      expect(orders.rows).toEqual([]);
    } finally {
      await sql`drop trigger pause_merge_for_placement_test on cart.carts; drop function cart.pause_merge_for_placement_test()`.execute(
        db,
      );
    }
  });

  it('makes duplicate same-key submission canonical, rejects fingerprint reuse, and completes a checkout only once', async () => {
    const input = await fixture();
    const flow = await checkoutFor(input);
    const key = crypto.randomUUID();
    const [first, duplicate] = await Promise.all([submit(flow, key), submit(flow, key)]);
    expect(first.kind).toBe('PLACED');
    expect(duplicate.kind).toBe('PLACED');
    if (first.kind === 'PLACED' && duplicate.kind === 'PLACED')
      expect(duplicate.order.id).toBe(first.order.id);
    await expect(
      placeOrder(database.db, {
        checkoutToken: flow.checkout.token,
        cartToken: flow.cart.token,
        acceptedCalculationVersion: flow.addressed.calculationVersion + 1,
        acceptedCalculationFingerprint: `${flow.addressed.calculationFingerprint}-changed`,
        idempotencyKey: key,
      }),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' } satisfies Partial<OrderDomainError>);
    await expect(submit(flow, crypto.randomUUID())).rejects.toMatchObject({
      code: 'CHECKOUT_COMPLETED',
    } satisfies Partial<OrderDomainError>);
    const orders = await sql<{
      count: string;
    }>`select count(*)::text as count from orders.orders where organization_id = ${input.organizationId}`.execute(
      database.db,
    );
    expect(orders.rows[0]?.count).toBe('1');
  });

  it('rolls back every Order side effect after a test-only failure following reservation', async () => {
    const input = await fixture();
    const flow = await checkoutFor(input);
    await expect(
      placeOrder(database.db, {
        checkoutToken: flow.checkout.token,
        cartToken: flow.cart.token,
        acceptedCalculationVersion: flow.addressed.calculationVersion,
        acceptedCalculationFingerprint: flow.addressed.calculationFingerprint,
        idempotencyKey: crypto.randomUUID(),
        fault(stage) {
          if (stage === 'after-reservation') throw new Error('intentional test fault');
        },
      }),
    ).rejects.toThrow('intentional test fault');
    const effects = await sql<{ orders: string; reservations: string; outbox: string }>`
      select
        (select count(*)::text from orders.orders where organization_id = ${input.organizationId}) as orders,
        (select count(*)::text from orders.order_inventory_reservations where organization_id = ${input.organizationId}) as reservations,
        (select count(*)::text from platform.outbox_events where organization_id = ${input.organizationId} and event_type = 'orders.order.placed') as outbox
    `.execute(database.db);
    expect(effects.rows[0]).toEqual({ orders: '0', reservations: '0', outbox: '0' });
    expect(await balances(input)).toEqual({ sellable: '2.000000', reserved: '0.000000' });
  });

  it('blocks stale price, catalog, and inventory state without creating partial Orders', async () => {
    const priceInput = await fixture();
    const priceFlow = await checkoutFor(priceInput);
    await sql`update pricing.price_definitions set status = 'ARCHIVED' where organization_id = ${priceInput.organizationId}`.execute(
      database.db,
    );
    await createPriceDefinition(database.db, {
      organizationId: priceInput.organizationId,
      actorId: priceInput.actorId,
      variantId: priceInput.variantId,
      currency: 'BDT',
      amount: '1390.0000',
    });
    const stalePrice = await submit(priceFlow);
    expect(stalePrice.kind).toBe('CHANGED');
    if (stalePrice.kind === 'CHANGED')
      expect(stalePrice.checkout.cart.lines[0]?.unitPrice).toBe('1390.0000');

    const catalogInput = await fixture();
    const catalogFlow = await checkoutFor(catalogInput);
    await sql`update catalog.products set status = 'DRAFT', publication_status = 'UNPUBLISHED' where organization_id = ${catalogInput.organizationId}`.execute(
      database.db,
    );
    await expect(submit(catalogFlow)).rejects.toMatchObject({
      code: 'CHECKOUT_CHANGED',
    } satisfies Partial<OrderDomainError>);

    const inventoryInput = await fixture('1');
    const inventoryFlow = await checkoutFor(inventoryInput);
    const location = await sql<{ location_id: string }>`
      select level.location_id from inventory.inventory_levels level join inventory.inventory_items item on item.id = level.inventory_item_id
      where item.organization_id = ${inventoryInput.organizationId} and item.variant_id = ${inventoryInput.variantId}
    `.execute(database.db);
    await adjustInventory(database.db, {
      organizationId: inventoryInput.organizationId,
      actorId: inventoryInput.actorId,
      variantId: inventoryInput.variantId,
      locationId: location.rows[0]!.location_id,
      condition: 'SELLABLE',
      quantityDelta: '-1',
      reasonCode: 'CORRECTION',
      idempotencyKey: crypto.randomUUID(),
    });
    await expect(submit(inventoryFlow)).rejects.toMatchObject({
      code: 'OUT_OF_STOCK',
    } satisfies Partial<OrderDomainError>);
    const counts = await sql<{
      count: string;
    }>`select count(*)::text as count from orders.orders where organization_id in (${priceInput.organizationId}, ${catalogInput.organizationId}, ${inventoryInput.organizationId})`.execute(
      database.db,
    );
    expect(counts.rows[0]?.count).toBe('0');
  });

  it('returns a semantic stock error when available inventory is not at a STOCK_HOLDING location', async () => {
    const input = await fixture('1');
    const flow = await checkoutFor(input);
    const location = await sql<{ location_id: string }>`
      select level.location_id from inventory.inventory_levels level join inventory.inventory_items item on item.id = level.inventory_item_id
      where item.organization_id = ${input.organizationId} and item.variant_id = ${input.variantId}
    `.execute(database.db);
    await sql`delete from warehouse.location_capabilities where location_id = ${location.rows[0]!.location_id}`.execute(
      database.db,
    );
    await sql`insert into warehouse.location_capabilities (organization_id, location_id, capability_code) values (${input.organizationId}, ${location.rows[0]!.location_id}, 'INTERNAL_STORAGE')`.execute(
      database.db,
    );
    await expect(submit(flow)).rejects.toMatchObject({
      code: 'OUT_OF_STOCK',
    } satisfies Partial<OrderDomainError>);
    const orders = await sql<{
      count: string;
    }>`select count(*)::text as count from orders.orders where organization_id = ${input.organizationId}`.execute(
      database.db,
    );
    expect(orders.rows[0]?.count).toBe('0');
    expect(await balances(input)).toEqual({ sellable: '1.000000', reserved: '0.000000' });
  });

  it('serializes final coupon redemption so the losing real transaction leaves no Order', async () => {
    const input = await fixture('3');
    const promotion = await createPromotion(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      name: 'One use checkout coupon',
      promotionType: 'COUPON',
      benefitType: 'PERCENTAGE_DISCOUNT',
      benefitValue: '10.0000',
      combinability: 'EXCLUSIVE',
    });
    const coupon = await createCouponCode(database.db, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      promotionId: promotion.id,
      code: `ONE-${crypto.randomUUID().slice(0, 8)}`,
    });
    await sql`update promotions.coupon_codes set usage_limit_total = 1 where id = ${coupon.id}`.execute(
      database.db,
    );
    const [firstCart, secondCart] = await Promise.all([
      createGuestCart(database.db, { organizationId: input.organizationId, currency: 'BDT' }),
      createGuestCart(database.db, { organizationId: input.organizationId, currency: 'BDT' }),
    ]);
    for (const cart of [firstCart, secondCart]) {
      const line = await addGuestCartLine(database.db, {
        token: cart.token,
        variantId: input.variantId,
        quantity: '1',
        expectedVersion: cart.cart.version,
        idempotencyKey: crypto.randomUUID(),
      });
      await applyGuestCartCoupon(database.db, {
        token: cart.token,
        couponCode: coupon.normalizedCode,
        expectedVersion: line.version,
      });
    }
    const makeCheckout = async (cartToken: string) => {
      const checkout = await createCheckout(database.db, { cartToken });
      const contact = await updateCheckoutContact(database.db, {
        checkoutToken: checkout.token,
        cartToken,
        expectedVersion: checkout.checkout.version,
        contact: { name: 'Coupon Buyer', phone: '01700000000' },
      });
      const addressed = await updateCheckoutAddress(database.db, {
        checkoutToken: checkout.token,
        cartToken,
        expectedVersion: contact.version,
        address: {
          recipientName: 'Coupon Buyer',
          phone: '01700000000',
          addressLine1: 'Coupon Lane',
          countryCode: 'BD',
        },
      });
      return { cart: { token: cartToken }, checkout, addressed };
    };
    const [first, second] = await Promise.all([
      makeCheckout(firstCart.token),
      makeCheckout(secondCart.token),
    ]);
    const attempts = await Promise.allSettled([submit(first), submit(second)]);
    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    const usage = await sql<{
      count: string;
    }>`select count(*)::text as count from promotions.promotion_usage where coupon_code_id = ${coupon.id} and status = 'COMMITTED'`.execute(
      database.db,
    );
    expect(usage.rows[0]?.count).toBe('1');
  });

  it('allocates unique, monotonic Order numbers under concurrent checkout completion', async () => {
    const input = await fixture('4');
    const flows = await Promise.all([checkoutFor(input), checkoutFor(input), checkoutFor(input)]);
    const results = await Promise.all(flows.map((flow) => submit(flow)));
    const numbers = results.flatMap((result) =>
      result.kind === 'PLACED' ? [result.order.orderNumber] : [],
    );
    expect(numbers).toHaveLength(3);
    expect(new Set(numbers).size).toBe(3);
    expect(numbers.every((number) => /^ORD-\d{4}-\d{6}$/.test(number))).toBe(true);
    const counters = numbers
      .map((number) => Number(number.slice(-6)))
      .toSorted((left, right) => left - right);
    expect(counters[2]! - counters[0]!).toBe(2);
  });

  describe('Manual Orders and Fulfillment', () => {
    it('creates a manual order successfully', async () => {
      const input = await fixture('10');
      const customer = await sql<{
        id: string;
      }>`insert into customers.customers (organization_id, customer_number, display_name, status) values (${input.organizationId}, 'C-0001', 'Admin Customer', 'ACTIVE') returning id`.execute(
        database.db,
      );

      const { createManualOrder } = await import('./orders.js');
      const order = await createManualOrder(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        customerId: customer.rows[0]!.id,
        locationId: (
          await sql<{
            id: string;
          }>`select id from warehouse.locations where organization_id = ${input.organizationId} limit 1`.execute(
            database.db,
          )
        ).rows[0]!.id,
        lines: [
          {
            variantId: input.variantId,
            quantity: '2',
            unitPrice: '100.00',
            priceOverrideReason: 'Focused domain test price',
          },
        ],
        deliveryAddress: {
          recipientName: 'Manual Admin',
          phone: '01711223344',
          addressLine1: 'Test Avenue',
          countryCode: 'BD',
        },
        deliveryAmount: '60.00',
        paymentMethod: 'COD',
        idempotencyKey: crypto.randomUUID(),
      });

      expect(order.status).toBe('PENDING');
      expect(order.payment.expected).toBe('260.0000'); // (2 * 100) + 60
      expect(order.lines).toHaveLength(1);
    });

    it('creates a manual order with edited price (no reason), stacked labeled discounts, gift flags, and notes', async () => {
      const input = await fixture('10');
      const customer = await sql<{
        id: string;
      }>`insert into customers.customers (organization_id, customer_number, display_name, status) values (${input.organizationId}, 'C-0010', 'Stack Discount Buyer', 'ACTIVE') returning id`.execute(
        database.db,
      );
      const locationId = (
        await sql<{
          id: string;
        }>`select id from warehouse.locations where organization_id = ${input.organizationId} limit 1`.execute(
          database.db,
        )
      ).rows[0]!.id;

      const {
        createManualOrder,
        getOrderForAdmin,
        listManualOrderLocations,
        searchManualOrderVariants,
        searchManualOrderCustomers,
      } = await import('./orders.js');

      const locations = await listManualOrderLocations(database.db, input.organizationId);
      expect(locations.some((loc) => loc.id === locationId && loc.availableUnits === 10)).toBe(true);

      const variantPage = await searchManualOrderVariants(database.db, {
        organizationId: input.organizationId,
        locationId,
        query: 'Order Hat',
      });
      const matchedVariant = variantPage.items.find((item) => item.id === input.variantId);
      expect(matchedVariant?.availableQuantity).toBe(10);
      expect(matchedVariant?.unitPrice).not.toBeNull();

      await sql`
        insert into customers.customer_phones (organization_id, customer_id, raw_value, normalized_value, is_primary)
        values (${input.organizationId}, ${customer.rows[0]!.id}, '01711223399', '+8801711223399', true)
      `.execute(database.db);

      // Bangla numerals exact phone match
      const phoneDup = await searchManualOrderCustomers(database.db, {
        organizationId: input.organizationId,
        query: '০১৭১১২২৩৩৯৯',
        mode: 'duplicate-phone',
        searchSensitive: true,
      });
      expect(phoneDup).toHaveLength(1);
      expect(phoneDup[0]?.id).toBe(customer.rows[0]!.id);
      expect(phoneDup[0]?.matchReason).toBe('EXACT_PHONE');

      // Name fuzzy match
      const nameDup = await searchManualOrderCustomers(database.db, {
        organizationId: input.organizationId,
        query: 'Stack Discount',
        mode: 'duplicate-name',
        searchSensitive: true,
      });
      expect(nameDup.some((c) => c.id === customer.rows[0]!.id)).toBe(true);

      const order = await createManualOrder(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        customerId: customer.rows[0]!.id,
        locationId,
        lines: [
          {
            variantId: input.variantId,
            quantity: '2',
            unitPrice: '500.00', // edited without priceOverrideReason
          },
        ],
        discounts: [
          { label: 'Eid Offer', type: 'PERCENTAGE', value: '10', couponCode: 'EID10' }, // 100
          { label: 'VIP Repeat', type: 'FIXED_AMOUNT', value: '50' }, // 50
        ],
        deliveryAddress: {
          recipientName: 'Stack Buyer',
          phone: '০১৭১১২২৩৩৯৯',
          addressLine1: 'House 10, Road 5, Dhanmondi',
          instructions: 'Call before arriving',
          countryCode: 'BD',
        },
        deliveryAmount: '60.00', // edited without deliveryOverrideReason
        initialNote: 'Advance confirmed over phone',
        isGift: true,
        giftMessage: 'Happy Birthday!',
        hidePricesOnParcel: true,
        paymentMethod: 'COD',
        salesChannel: 'FACEBOOK',
        idempotencyKey: crypto.randomUUID(),
      });

      // Subtotal = 1000, Discounts = 100 + 50 = 150, Delivery = 60 => Total = 910
      expect(order.merchandiseGross).toBe('1000.0000');
      expect(order.discountTotal).toBe('150.0000');
      expect(order.deliveryAmount).toBe('60.0000');
      expect(order.payment.expected).toBe('910.0000');
      expect(order.isGift).toBe(true);
      expect(order.giftMessage).toBe('Happy Birthday!');
      expect(order.hidePricesOnParcel).toBe(true);

      const detail = await getOrderForAdmin(database.db, {
        organizationId: input.organizationId,
        orderId: order.id,
      });
      expect(detail.discountApplications).toHaveLength(2);
      expect(detail.discountApplications.map((d) => d.promotionName)).toEqual([
        'Eid Offer',
        'VIP Repeat',
      ]);
      expect(detail.notes.some((n) => n.body === 'Advance confirmed over phone')).toBe(true);
      expect(detail.notes.some((n) => n.body === 'Delivery note: Call before arriving')).toBe(true);
      expect(detail.lines[0]?.priceSource).toBe('MANUAL_OVERRIDE');
      expect(detail.lines[0]?.discount).toBe('150.0000');
      expect(detail.lines[0]?.net).toBe('850.0000');

      const allocations = await sql<{ discount_amount: string }>`
        select da.discount_amount::text
        from orders.order_discount_allocations da
        join orders.order_discount_applications app on app.id = da.discount_application_id
        where app.order_id = ${order.id}
        order by da.discount_amount desc
      `.execute(database.db);
      expect(allocations.rows.map((r) => r.discount_amount)).toEqual(['100.0000', '50.0000']);
    });

    it('rejects duplicate variantIds, enforces allowedLocationIds, catches BLOCKED duplicates, returns matchedPhone, and defaults first saved address', async () => {
      const input = await fixture('10');
      const activeCustomer = await sql<{ id: string }>`
        insert into customers.customers (organization_id, customer_number, display_name, status)
        values (${input.organizationId}, 'C-DUP-1', 'Secondary Phone Buyer', 'ACTIVE')
        returning id
      `.execute(database.db);
      const blockedCustomer = await sql<{ id: string }>`
        insert into customers.customers (organization_id, customer_number, display_name, status)
        values (${input.organizationId}, 'C-BLK-1', 'Blocked Buyer', 'BLOCKED')
        returning id
      `.execute(database.db);
      await sql`
        insert into customers.customer_phones (organization_id, customer_id, raw_value, normalized_value, is_primary)
        values
          (${input.organizationId}, ${activeCustomer.rows[0]!.id}, '01710000001', '+8801710000001', true),
          (${input.organizationId}, ${activeCustomer.rows[0]!.id}, '01820000002', '+8801820000002', false),
          (${input.organizationId}, ${blockedCustomer.rows[0]!.id}, '01930000003', '+8801930000003', true)
      `.execute(database.db);

      const locationId = (
        await sql<{ id: string }>`
          select id from warehouse.locations where organization_id = ${input.organizationId} limit 1
        `.execute(database.db)
      ).rows[0]!.id;

      const {
        createManualOrder,
        searchManualOrderCustomers,
        searchManualOrderVariants,
        validateManualOrderCoupon,
        getManualOrderDeliveryRates,
      } = await import('./orders.js');

      // Secondary phone match returns matchedPhone accurately
      const secondaryMatch = await searchManualOrderCustomers(database.db, {
        organizationId: input.organizationId,
        query: '01820000002',
        mode: 'duplicate-phone',
        searchSensitive: true,
      });
      expect(secondaryMatch).toHaveLength(1);
      expect(secondaryMatch[0]?.primaryPhone).toBe('01710000001');
      expect(secondaryMatch[0]?.matchedPhone).toBe('01820000002');

      // Duplicate check catches BLOCKED customers
      const blockedMatch = await searchManualOrderCustomers(database.db, {
        organizationId: input.organizationId,
        query: '01930000003',
        mode: 'duplicate-phone',
        searchSensitive: true,
      });
      expect(blockedMatch).toHaveLength(1);
      expect(blockedMatch[0]?.status).toBe('BLOCKED');

      // Batch variantIds lookup works and gates estimatedCostAmount
      const batchNoCost = await searchManualOrderVariants(database.db, {
        organizationId: input.organizationId,
        locationId,
        variantIds: [input.variantId],
        includeCost: false,
      });
      expect(batchNoCost.items).toHaveLength(1);
      expect(batchNoCost.items[0]?.estimatedCostAmount).toBeUndefined();
      expect(Array.isArray(batchNoCost.items[0]?.otherLocations)).toBe(true);

      // Delivery rate summary exposes allowedPaymentMethods
      const rates = await getManualOrderDeliveryRates(database.db, input.organizationId, 'BDT');
      expect(rates.nationwide?.allowedPaymentMethods?.length).toBeGreaterThan(0);

      // Missing coupon validation returns valid: false with clear reason
      const badCoupon = await validateManualOrderCoupon(database.db, {
        organizationId: input.organizationId,
        code: 'NO_SUCH_COUPON',
        subtotal: '1000',
      });
      expect(badCoupon.valid).toBe(false);
      expect(badCoupon.reason).toContain('not found');

      // Active percentage coupon validates cleanly against promotions schema
      const promoId = (
        await sql<{ id: string }>`
          insert into promotions.promotions (organization_id, name, promotion_type, status)
          values (${input.organizationId}, 'Flash 15', 'COUPON', 'ACTIVE')
          returning id
        `.execute(database.db)
      ).rows[0]!.id;
      await sql`
        insert into promotions.promotion_revisions (organization_id, promotion_id, revision_number, status, benefit_type, benefit_value, minimum_merchandise_subtotal)
        values (${input.organizationId}, ${promoId}, 1, 'ACTIVE', 'PERCENTAGE_DISCOUNT', 15, 500)
      `.execute(database.db);
      await sql`
        insert into promotions.coupon_codes (organization_id, promotion_id, code, normalized_code, status)
        values (${input.organizationId}, ${promoId}, 'FLASH15', 'FLASH15', 'ACTIVE')
      `.execute(database.db);

      const goodCoupon = await validateManualOrderCoupon(database.db, {
        organizationId: input.organizationId,
        code: 'flash15',
        subtotal: '1000',
      });
      expect(goodCoupon.valid).toBe(true);
      expect(goodCoupon.promotionName).toBe('Flash 15');
      expect(goodCoupon.benefitType).toBe('PERCENTAGE');
      expect(goodCoupon.discountAmount).toBe('150.0000');

      const belowMinCoupon = await validateManualOrderCoupon(database.db, {
        organizationId: input.organizationId,
        code: 'FLASH15',
        subtotal: '300',
      });
      expect(belowMinCoupon.valid).toBe(false);
      expect(belowMinCoupon.reason).toContain('Minimum order subtotal');

      // Duplicate variantId rejected cleanly
      await expect(
        createManualOrder(database.db, {
          organizationId: input.organizationId,
          actorId: input.actorId,
          customerId: activeCustomer.rows[0]!.id,
          locationId,
          lines: [
            { variantId: input.variantId, quantity: '1', unitPrice: '100' },
            { variantId: input.variantId, quantity: '2', unitPrice: '100' },
          ],
          deliveryAddress: {
            recipientName: 'Dup Test',
            phone: '01710000001',
            addressLine1: 'Road 1',
            countryCode: 'BD',
          },
          paymentMethod: 'COD',
          idempotencyKey: crypto.randomUUID(),
        }),
      ).rejects.toThrow(/Duplicate variant/);

      // Unauthorized location rejected cleanly
      await expect(
        createManualOrder(database.db, {
          organizationId: input.organizationId,
          actorId: input.actorId,
          customerId: activeCustomer.rows[0]!.id,
          locationId,
          allowedLocationIds: ['00000000-0000-4000-8000-000000000099'],
          lines: [{ variantId: input.variantId, quantity: '1', unitPrice: '100' }],
          deliveryAddress: {
            recipientName: 'Scope Test',
            phone: '01710000001',
            addressLine1: 'Road 1',
            countryCode: 'BD',
          },
          paymentMethod: 'COD',
          idempotencyKey: crypto.randomUUID(),
        }),
      ).rejects.toThrow(/permission/);

      // First saved address defaults to is_default = true
      await createManualOrder(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        customerId: activeCustomer.rows[0]!.id,
        locationId,
        lines: [{ variantId: input.variantId, quantity: '1', unitPrice: '100' }],
        deliveryAddress: {
          recipientName: 'First Address',
          phone: '01710000001',
          addressLine1: 'House 1, Banani',
          countryCode: 'BD',
          saveToCustomer: true,
        },
        paymentMethod: 'COD',
        idempotencyKey: crypto.randomUUID(),
      });
      const savedAddr = await sql<{ is_default: boolean }>`
        select is_default from customers.customer_addresses
        where organization_id = ${input.organizationId} and customer_id = ${activeCustomer.rows[0]!.id}
      `.execute(database.db);
      expect(savedAddr.rows).toHaveLength(1);
      expect(savedAddr.rows[0]?.is_default).toBe(true);
    });

    it('adds an order note', async () => {
      const input = await fixture('10');
      const customer = await sql<{
        id: string;
      }>`insert into customers.customers (organization_id, customer_number, display_name, status) values (${input.organizationId}, 'C-0002', 'Note Customer', 'ACTIVE') returning id`.execute(
        database.db,
      );

      const { createManualOrder, addOrderNote, getOrderForAdmin } = await import('./orders.js');
      const order = await createManualOrder(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        customerId: customer.rows[0]!.id,
        locationId: (
          await sql<{
            id: string;
          }>`select id from warehouse.locations where organization_id = ${input.organizationId} limit 1`.execute(
            database.db,
          )
        ).rows[0]!.id,
        lines: [
          {
            variantId: input.variantId,
            quantity: '1',
            unitPrice: '10.00',
            priceOverrideReason: 'Focused domain test price',
          },
        ],
        deliveryAddress: {
          recipientName: 'Recip',
          phone: '01712345678',
          addressLine1: 'Add',
          countryCode: 'BD',
        },
        deliveryAmount: '0',
        paymentMethod: 'COD',
        idempotencyKey: crypto.randomUUID(),
      });

      const note = await addOrderNote(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        orderId: order.id,
        noteType: 'INTERNAL',
        body: 'Please verify this order.',
      });
      expect(note.id).toBeDefined();

      const adminOrder = await getOrderForAdmin(database.db, {
        organizationId: input.organizationId,
        orderId: order.id,
      });
      expect(adminOrder.notes).toHaveLength(1);
      expect(adminOrder.notes[0]?.body).toBe('Please verify this order.');
    });
  });

  describe('Order Completion and Status Transitions', () => {
    it('prevents completing an order that is already completed (idempotency)', async () => {
      const input = await fixture('10');
      const { createManualOrder, completeOrder } = await import('./orders.js');
      const customer = await sql<{
        id: string;
      }>`insert into customers.customers (organization_id, customer_number, display_name, status) values (${input.organizationId}, 'C-COMP1', 'Complete Customer', 'ACTIVE') returning id`.execute(
        database.db,
      );

      const locationId = (
        await sql<{
          id: string;
        }>`select id from warehouse.locations where organization_id = ${input.organizationId} limit 1`.execute(
          database.db,
        )
      ).rows[0]!.id;

      const order = await createManualOrder(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        customerId: customer.rows[0]!.id,
        locationId,
        lines: [
          {
            variantId: input.variantId,
            quantity: '1',
            unitPrice: '10.00',
            priceOverrideReason: 'Focused domain test price',
          },
        ],
        deliveryAddress: {
          recipientName: 'R',
          phone: '01712345678',
          addressLine1: 'A',
          countryCode: 'BD',
        },
        deliveryAmount: '0',
        paymentMethod: 'COD',
        idempotencyKey: crypto.randomUUID(),
      });

      // Transition to CONFIRMED first
      await updateOrderStatus(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        orderId: order.id,
        expectedVersion: order.version,
        nextStatus: 'CONFIRMED',
      });

      // Force lines to DELIVERED to simulate fulfillment machinery
      const deliveryMethod = await sql<{
        id: string;
      }>`insert into delivery.delivery_methods (organization_id, code, name, method_type) values (${input.organizationId}, 'HOME_DELIVERY', 'Home Delivery', 'HOME_DELIVERY') returning id`.execute(
        database.db,
      );
      const fulfillment = await sql<{
        id: string;
      }>`insert into fulfillment.fulfillments (organization_id, fulfillment_number, order_id, location_id, status) values (${input.organizationId}, 'F-1234', ${order.id}, ${locationId}, 'DISPATCHED') returning id`.execute(
        database.db,
      );
      const delivery = await sql<{
        id: string;
      }>`insert into delivery.deliveries (organization_id, delivery_number, order_id, fulfillment_id, delivery_method_id, outcome_status, recipient_name, recipient_phone, address_snapshot, currency_code) values (${input.organizationId}, 'D-1234', ${order.id}, ${fulfillment.rows[0]!.id}, ${deliveryMethod.rows[0]!.id}, 'DELIVERED', 'Test', '123', '{}'::jsonb, 'BDT') returning id`.execute(
        database.db,
      );
      const orderLines = await sql<{
        id: string;
        quantity: number;
      }>`select id, quantity from orders.order_lines where order_id = ${order.id}`.execute(
        database.db,
      );
      for (const line of orderLines.rows) {
        const fl = await sql<{
          id: string;
        }>`insert into fulfillment.fulfillment_lines (organization_id, fulfillment_id, order_line_id, quantity) values (${input.organizationId}, ${fulfillment.rows[0]!.id}, ${line.id}, ${line.quantity}) returning id`.execute(
          database.db,
        );
        await sql`insert into delivery.delivery_lines (organization_id, delivery_id, fulfillment_line_id, order_line_id, quantity, delivered_quantity) values (${input.organizationId}, ${delivery.rows[0]!.id}, ${fl.rows[0]!.id}, ${line.id}, ${line.quantity}, ${line.quantity})`.execute(
          database.db,
        );
      }

      // Complete once
      const idempotencyKey = crypto.randomUUID();
      await completeOrder(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        orderId: order.id,
        idempotencyKey,
      });

      // Complete twice should be idempotent and not throw
      const result2 = await completeOrder(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        orderId: order.id,
        idempotencyKey,
      });
      expect(result2.status).toBe('COMPLETED'); // Returns idempotent result
    });

    it('rejects version mismatch on resumeOrderFromHold', async () => {
      const input = await fixture('10');
      const { createManualOrder, updateOrderStatus, resumeOrderFromHold } =
        await import('./orders.js');
      const customer = await sql<{
        id: string;
      }>`insert into customers.customers (organization_id, customer_number, display_name, status) values (${input.organizationId}, 'C-HOLD', 'Hold Customer', 'ACTIVE') returning id`.execute(
        database.db,
      );

      const order = await createManualOrder(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        customerId: customer.rows[0]!.id,
        locationId: (
          await sql<{
            id: string;
          }>`select id from warehouse.locations where organization_id = ${input.organizationId} limit 1`.execute(
            database.db,
          )
        ).rows[0]!.id,
        lines: [
          {
            variantId: input.variantId,
            quantity: '1',
            unitPrice: '10.00',
            priceOverrideReason: 'Focused domain test price',
          },
        ],
        deliveryAddress: {
          recipientName: 'R',
          phone: '01712345678',
          addressLine1: 'A',
          countryCode: 'BD',
        },
        deliveryAmount: '0',
        paymentMethod: 'COD',
        idempotencyKey: crypto.randomUUID(),
      });

      // Transition to CONFIRMED first
      const confirmed = await updateOrderStatus(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        orderId: order.id,
        expectedVersion: order.version,
        nextStatus: 'CONFIRMED',
      });

      // Hold it
      const held = await updateOrderStatus(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        orderId: order.id,
        expectedVersion: confirmed.version,
        nextStatus: 'ON_HOLD',
      });

      // Try resume with bad version
      await expect(
        resumeOrderFromHold(database.db, {
          organizationId: input.organizationId,
          actorId: input.actorId,
          orderId: order.id,
          expectedVersion: 999, // Bad version
        }),
      ).rejects.toThrow('Order has changed');

      // Try resume with good version
      const resumed = await resumeOrderFromHold(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        orderId: order.id,
        expectedVersion: held.version,
      });
      expect(resumed.status).toBe('CONFIRMED'); // Returns to confirmed
    });

    it('prevents concurrent stock reservation on last unit', async () => {
      const input = await fixture('1'); // EXACTLY 1 IN STOCK
      const { createManualOrder } = await import('./orders.js');
      const customer = await sql<{
        id: string;
      }>`insert into customers.customers (organization_id, customer_number, display_name, status) values (${input.organizationId}, 'C-CONC', 'Conc Customer', 'ACTIVE') returning id`.execute(
        database.db,
      );
      const locationId = (
        await sql<{
          id: string;
        }>`select id from warehouse.locations where organization_id = ${input.organizationId} limit 1`.execute(
          database.db,
        )
      ).rows[0]!.id;

      const order1Promise = createManualOrder(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        customerId: customer.rows[0]!.id,
        locationId,
        lines: [
          {
            variantId: input.variantId,
            quantity: '1',
            unitPrice: '10.00',
            priceOverrideReason: 'Focused domain test price',
          },
        ],
        deliveryAddress: {
          recipientName: 'R1',
          phone: '01712345678',
          addressLine1: 'A1',
          countryCode: 'BD',
        },
        deliveryAmount: '0',
        paymentMethod: 'COD',
        idempotencyKey: crypto.randomUUID(),
      });

      const order2Promise = createManualOrder(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        customerId: customer.rows[0]!.id,
        locationId,
        lines: [
          {
            variantId: input.variantId,
            quantity: '1',
            unitPrice: '10.00',
            priceOverrideReason: 'Focused domain test price',
          },
        ],
        deliveryAddress: {
          recipientName: 'R2',
          phone: '01712345678',
          addressLine1: 'A2',
          countryCode: 'BD',
        },
        deliveryAmount: '0',
        paymentMethod: 'COD',
        idempotencyKey: crypto.randomUUID(),
      });

      const results = await Promise.allSettled([order1Promise, order2Promise]);
      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');

      // Exactly one succeeds, the other rejects due to insufficient stock
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason.message).toContain(
        'Insufficient stock for variant',
      );
    });

    it('resolves merged alias orders in listOrders', async () => {
      const input = await fixture('10');
      const { createManualOrder, listOrders } = await import('./orders.js');

      const canonicalCustomer = await sql<{
        id: string;
      }>`insert into customers.customers (organization_id, customer_number, display_name, status) values (${input.organizationId}, 'C-CANON', 'Canonical', 'ACTIVE') returning id`.execute(
        database.db,
      );
      const aliasCustomer = await sql<{
        id: string;
      }>`insert into customers.customers (organization_id, customer_number, display_name, status) values (${input.organizationId}, 'C-ALIAS', 'Alias', 'ACTIVE') returning id`.execute(
        database.db,
      );
      // We force it to MERGED bypassing the app layer if the schema allows it, or just leave it ACTIVE.
      // Wait, the test is just about alias resolution. Even if status is ACTIVE, the alias map resolves it.

      // Create alias map
      await sql`insert into customers.customer_aliases (organization_id, canonical_customer_id, alias_customer_id, created_at) values (${input.organizationId}, ${canonicalCustomer.rows[0]!.id}, ${aliasCustomer.rows[0]!.id}, now())`.execute(
        database.db,
      );

      const locationId = (
        await sql<{
          id: string;
        }>`select id from warehouse.locations where organization_id = ${input.organizationId} limit 1`.execute(
          database.db,
        )
      ).rows[0]!.id;

      // Create order under canonical
      await createManualOrder(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        customerId: canonicalCustomer.rows[0]!.id,
        locationId,
        lines: [
          {
            variantId: input.variantId,
            quantity: '1',
            unitPrice: '10.00',
            priceOverrideReason: 'Focused domain test price',
          },
        ],
        deliveryAddress: {
          recipientName: 'R1',
          phone: '01712345678',
          addressLine1: 'A1',
          countryCode: 'BD',
        },
        deliveryAmount: '0',
        paymentMethod: 'COD',
        idempotencyKey: crypto.randomUUID(),
      });

      // Create order under alias (historical)
      await createManualOrder(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        customerId: aliasCustomer.rows[0]!.id,
        locationId,
        lines: [
          {
            variantId: input.variantId,
            quantity: '1',
            unitPrice: '10.00',
            priceOverrideReason: 'Focused domain test price',
          },
        ],
        deliveryAddress: {
          recipientName: 'R2',
          phone: '01712345678',
          addressLine1: 'A2',
          countryCode: 'BD',
        },
        deliveryAmount: '0',
        paymentMethod: 'COD',
        idempotencyKey: crypto.randomUUID(),
      });

      // List orders for canonical should return BOTH
      const listResult = await listOrders(database.db, input.organizationId, {
        customerId: canonicalCustomer.rows[0]!.id,
      });

      expect(listResult.data).toHaveLength(2);
    });

    it('cancels one unpaid unfulfilled line and reconciles totals, payment, and stock', async () => {
      const input = await fixture('10');
      const { createManualOrder } = await import('./orders.js');
      const customer = await sql<{ id: string }>`
        insert into customers.customers (organization_id, customer_number, display_name, status)
        values (${input.organizationId}, ${`C-${crypto.randomUUID().slice(0, 8)}`}, 'Line Cancel Customer', 'ACTIVE')
        returning id
      `.execute(database.db);
      const location = await sql<{ id: string }>`
        select id from warehouse.locations where organization_id = ${input.organizationId} limit 1
      `.execute(database.db);
      const order = await createManualOrder(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        customerId: customer.rows[0]!.id,
        locationId: location.rows[0]!.id,
        lines: [
          {
            variantId: input.variantId,
            quantity: '1',
            unitPrice: '10.00',
            priceOverrideReason: 'Focused line-cancellation test price',
          },
          {
            variantId: input.variantId,
            quantity: '1',
            unitPrice: '15.00',
            priceOverrideReason: 'Focused line-cancellation test price',
          },
        ],
        deliveryAddress: {
          recipientName: 'Recipient',
          phone: '01712345678',
          addressLine1: 'Dhaka',
          countryCode: 'BD',
        },
        deliveryAmount: '5.00',
        paymentMethod: 'COD',
        idempotencyKey: crypto.randomUUID(),
      });
      const lineToCancel = order.lines[0]!;
      const key = crypto.randomUUID();

      const amended = await cancelOrderLine(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        orderId: order.id,
        orderLineId: lineToCancel.id,
        expectedVersion: order.version,
        reasonCode: 'CUSTOMER_REQUEST',
        reasonText: 'Customer removed one item.',
        idempotencyKey: key,
      });

      expect(amended.total).toBe('20.0000');
      expect(amended.lines.find((line) => line.id === lineToCancel.id)).toMatchObject({
        status: 'CANCELLED',
        cancellationReasonCode: 'CUSTOMER_REQUEST',
      });
      const intent = await sql<{ expected_amount: string }>`
        select expected_amount::text from payments.payment_intents
        where organization_id = ${input.organizationId} and order_id = ${order.id}
      `.execute(database.db);
      expect(intent.rows[0]?.expected_amount).toBe('20.0000');
      expect(await balances(input)).toEqual({ sellable: '10.000000', reserved: '1.000000' });

      const replay = await cancelOrderLine(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        orderId: order.id,
        orderLineId: lineToCancel.id,
        expectedVersion: order.version,
        reasonCode: 'CUSTOMER_REQUEST',
        reasonText: 'Customer removed one item.',
        idempotencyKey: key,
      });
      expect(replay.total).toBe('20.0000');

      const remaining = replay.lines.find((line) => line.status === 'ACTIVE')!;
      await expect(
        cancelOrderLine(database.db, {
          organizationId: input.organizationId,
          actorId: input.actorId,
          orderId: order.id,
          orderLineId: remaining.id,
          expectedVersion: replay.version,
          reasonCode: 'CUSTOMER_REQUEST',
          idempotencyKey: crypto.randomUUID(),
        }),
      ).rejects.toThrow('Cancel the entire Order');
    });

    it('corrects a pre-fulfillment delivery snapshot with immutable before/after evidence', async () => {
      const input = await fixture('3');
      const { createManualOrder } = await import('./orders.js');
      const customer = await sql<{ id: string }>`
        insert into customers.customers (organization_id, customer_number, display_name, status)
        values (${input.organizationId}, ${`C-${crypto.randomUUID().slice(0, 8)}`}, 'Address Customer', 'ACTIVE')
        returning id
      `.execute(database.db);
      const location = await sql<{ id: string }>`
        select id from warehouse.locations where organization_id = ${input.organizationId} limit 1
      `.execute(database.db);
      const order = await createManualOrder(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        customerId: customer.rows[0]!.id,
        locationId: location.rows[0]!.id,
        lines: [
          {
            variantId: input.variantId,
            quantity: '1',
            unitPrice: '10.00',
            priceOverrideReason: 'Focused address-correction test price',
          },
        ],
        deliveryAddress: {
          recipientName: 'Original Recipient',
          phone: '01712345678',
          addressLine1: 'Old address',
          countryCode: 'BD',
        },
        deliveryAmount: '0',
        paymentMethod: 'COD',
        idempotencyKey: crypto.randomUUID(),
      });
      const key = crypto.randomUUID();
      const corrected = await updateOrderDeliveryAddress(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        orderId: order.id,
        expectedVersion: order.version,
        address: {
          recipientName: 'Corrected Recipient',
          phone: '01812345678',
          addressLine1: 'New address',
          city: 'Dhaka',
          countryCode: 'BD',
        },
        reason: 'Customer confirmed a correction by phone.',
        idempotencyKey: key,
      });
      expect(corrected.address).toMatchObject({
        recipientName: 'Corrected Recipient',
        phone: '01812345678',
        addressLine1: 'New address',
        city: 'Dhaka',
      });
      const evidence = await sql<{
        before_name: string;
        after_name: string;
      }>`
        select before_snapshot->>'recipientName' as before_name,
          after_snapshot->>'recipientName' as after_name
        from orders.order_address_corrections
        where organization_id = ${input.organizationId} and order_id = ${order.id}
      `.execute(database.db);
      expect(evidence.rows[0]).toEqual({
        before_name: 'Original Recipient',
        after_name: 'Corrected Recipient',
      });

      const replay = await updateOrderDeliveryAddress(database.db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        orderId: order.id,
        expectedVersion: order.version,
        address: {
          recipientName: 'Corrected Recipient',
          phone: '01812345678',
          addressLine1: 'New address',
          city: 'Dhaka',
          countryCode: 'BD',
        },
        reason: 'Customer confirmed a correction by phone.',
        idempotencyKey: key,
      });
      expect(replay.address.recipientName).toBe('Corrected Recipient');
    });

    it('retries an auto-completion event when order completion fails', async () => {
      const input = await fixture('1');
      const missingOrderId = crypto.randomUUID();
      const event = await sql<{ id: string }>`
        insert into platform.outbox_events (
          organization_id, event_type, event_version, aggregate_type,
          aggregate_id, aggregate_version, payload, occurred_at
        ) values (
          ${input.organizationId}, 'delivery.all_lines_delivered', 1, 'orders.order',
          ${missingOrderId}, 1, ${JSON.stringify({ orderId: missingOrderId })}::jsonb, now()
        )
        returning id::text
      `.execute(database.db);
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      try {
        const { processOrderOutbox } = await import('./orders.js');
        await expect(processOrderOutbox(database.db)).resolves.toBe(0);
      } finally {
        errorSpy.mockRestore();
      }

      const receipt = await sql<{
        status: string;
        attempt_count: number;
        processed_at: Date | null;
        last_error_code: string | null;
        retry_scheduled: boolean;
      }>`
        select status, attempt_count, processed_at, last_error_code,
          next_retry_at > now() as retry_scheduled
        from platform.event_consumer_receipts
        where outbox_event_id = ${event.rows[0]!.id}::bigint
          and consumer_name = 'orders.autocomplete.v1'
      `.execute(database.db);

      expect(receipt.rows[0]).toMatchObject({
        status: 'RETRY_WAIT',
        attempt_count: 1,
        processed_at: null,
        last_error_code: 'NOT_FOUND',
        retry_scheduled: true,
      });
    });
  });

  describe('Orders Dedicated Domain Capabilities, Verifications, Timeline & Risk', () => {
    it('records and lists order verification events with outbox and audit trails', async () => {
      const input = await fixture('2');
      const flow = await checkoutFor(input);
      const placed = await submit(flow);
      if (placed.kind !== 'PLACED') throw new Error('Expected order to be placed');

      const verification = await recordOrderVerification(database.db, {
        organizationId: input.organizationId,
        orderId: placed.order.id,
        actorId: input.actorId,
        verificationType: 'PHONE_CALL',
        outcome: 'CONFIRMED',
        notes: 'Customer confirmed address and COD delivery.',
        riskSnapshot: { signal: 'VERIFIED_OK' },
      });

      expect(verification).toMatchObject({
        orderId: placed.order.id,
        actorId: input.actorId,
        verificationType: 'PHONE_CALL',
        outcome: 'CONFIRMED',
        notes: 'Customer confirmed address and COD delivery.',
      });

      const list = await listOrderVerifications(database.db, {
        organizationId: input.organizationId,
        orderId: placed.order.id,
      });

      expect(list.length).toBe(1);
      expect(list[0]?.id).toBe(verification.id);
      expect(list[0]?.outcome).toBe('CONFIRMED');
    });

    it('records cancellation initiatedBy (MERCHANT vs CUSTOMER) and reflects in order detail', async () => {
      const input = await fixture('2');
      const flow = await checkoutFor(input);
      const placed = await submit(flow);
      if (placed.kind !== 'PLACED') throw new Error('Expected order to be placed');

      await cancelOrder(database.db, {
        organizationId: input.organizationId,
        orderId: placed.order.id,
        actorId: input.actorId,
        expectedVersion: placed.order.version,
        reasonCode: 'CUSTOMER_REQUESTED',
        reasonText: 'Customer called to cancel before shipment',
        initiatedBy: 'CUSTOMER',
        idempotencyKey: crypto.randomUUID(),
      });

      const detail = await getOrderForAdmin(database.db, {
        organizationId: input.organizationId,
        orderId: placed.order.id,
      });

      expect(detail.cancellation?.reasonCode).toBe('CUSTOMER_REQUESTED');
      expect(detail.cancellation?.initiatedBy).toBe('CUSTOMER');
      expect(detail.capabilities.canCancel).toBe(false);
      expect(detail.capabilities.canConfirm).toBe(false);
    });

    it('aggregates a unified business timeline across order, verifications, and cancellation', async () => {
      const input = await fixture('2');
      const flow = await checkoutFor(input);
      const placed = await submit(flow);
      if (placed.kind !== 'PLACED') throw new Error('Expected order to be placed');

      await recordOrderVerification(database.db, {
        organizationId: input.organizationId,
        orderId: placed.order.id,
        actorId: input.actorId,
        verificationType: 'PHONE_CALL',
        outcome: 'UNREACHABLE',
        notes: 'First call went to voicemail.',
      });

      await cancelOrder(database.db, {
        organizationId: input.organizationId,
        orderId: placed.order.id,
        actorId: input.actorId,
        expectedVersion: placed.order.version,
        reasonCode: 'CUSTOMER_UNREACHABLE',
        initiatedBy: 'MERCHANT',
        idempotencyKey: crypto.randomUUID(),
      });

      const timeline = await getOrderTimeline(database.db, {
        organizationId: input.organizationId,
        orderId: placed.order.id,
      });

      expect(timeline.length).toBeGreaterThanOrEqual(3);
      const categories = timeline.map((e) => e.category);
      expect(categories).toContain('ORDER');
      expect(categories).toContain('VERIFICATION');

      const verificationEvent = timeline.find((e) => e.category === 'VERIFICATION');
      expect(verificationEvent?.title).toBe('Verification: PHONE_CALL (UNREACHABLE)');
      expect(verificationEvent?.description).toBe('First call went to voicemail.');

      const cancelEvent = timeline.find((e) => e.eventType === 'ORDER_CANCELLED');
      expect(cancelEvent?.title).toBe('Order Cancelled (MERCHANT)');
    });

    it('evaluates delivery risk with explainable signals and duplicate detection', async () => {
      const input = await fixture('4');
      const flow1 = await checkoutFor(input);
      const placed1 = await submit(flow1);
      if (placed1.kind !== 'PLACED') throw new Error('Expected order 1 to be placed');

      // Same phone and address within 48h creates a duplicate order candidate
      const flow2 = await checkoutFor(input);
      const placed2 = await submit(flow2);
      if (placed2.kind !== 'PLACED') throw new Error('Expected order 2 to be placed');

      const duplicates = await detectOrderDuplicates(database.db, {
        organizationId: input.organizationId,
        orderId: placed2.order.id,
      });

      expect(duplicates.length).toBeGreaterThanOrEqual(1);
      expect(duplicates.some((d) => d.orderId === placed1.order.id)).toBe(true);

      const assessment = await evaluateOrderDeliveryRisk(database.db, {
        organizationId: input.organizationId,
        orderId: placed2.order.id,
      });

      expect(assessment.overallRiskLevel).toBeDefined();
      expect(assessment.recommendation).toBeDefined();
      expect(assessment.signals.length).toBeGreaterThan(0);
      expect(assessment.duplicateOrders.length).toBeGreaterThanOrEqual(1);
      expect(assessment.providerHistory.pathao.available).toBe(false);
    });

    it('returns capabilities, verifications, risk summary, and timeline in admin order detail', async () => {
      const input = await fixture('2');
      const flow = await checkoutFor(input);
      const placed = await submit(flow);
      if (placed.kind !== 'PLACED') throw new Error('Expected order to be placed');

      await recordOrderVerification(database.db, {
        organizationId: input.organizationId,
        orderId: placed.order.id,
        actorId: input.actorId,
        verificationType: 'MANUAL_APPROVAL',
        outcome: 'CONFIRMED',
        notes: 'Approved for packing.',
      });

      const detail = await getOrderForAdmin(database.db, {
        organizationId: input.organizationId,
        orderId: placed.order.id,
      });

      expect(detail.capabilities).toEqual({
        canConfirm: true,
        canHold: true,
        canResume: false,
        canCancel: true,
        canCancelLines: true,
        canEditAddress: true,
        canEditCustomerContact: true,
        canAddNote: true,
        canRecordVerification: true,
        canComplete: false,
        canCreateFulfillment: true,
        canConvertToPickup: true,
        canConvertToHomeDelivery: false,
        canHandOverPickup: false,
      });

      expect(detail.verifications?.length).toBe(1);
      expect(detail.verifications?.[0]?.verificationType).toBe('MANUAL_APPROVAL');
      expect(detail.timeline.length).toBeGreaterThanOrEqual(2);
      expect(detail.riskSummary).toMatchObject({
        overallRiskLevel: expect.any(String),
        recommendation: expect.any(String),
        signalCount: expect.any(Number),
      });
    });
  });

  describe('Delivery Pricing Management & Simulation', () => {
    it('manages delivery pricing rules, joins geographic metadata, and simulates quotes', async () => {
      const input = await fixture('1');
      const actorId = crypto.randomUUID();

      // Create a geography node fixture for Dhaka Division
      const geoResult = await sql<{ id: string }>`
        insert into geography.nodes (node_type, canonical_name, local_name, status)
        values ('DIVISION', 'Dhaka Division Test', 'ঢাকা বিভাগ', 'ACTIVE')
        returning id
      `.execute(database.db);
      const dhakaNodeId = geoResult.rows[0]!.id;

      // Give the test rule precedence over the seeded nationwide P0 rule.
      const nationwideRule = await createDeliveryPricingRule(database.db, {
        organizationId: input.organizationId,
        actorId,
        name: 'Test Nationwide Standard',
        countryCode: 'BD',
        flatAmount: '120.00',
        currency: 'BDT',
        priority: 5,
      });
      expect(nationwideRule.id).toBeDefined();

      // Create Dhaka regional override (P10, 60 BDT)
      const dhakaRule = await createDeliveryPricingRule(database.db, {
        organizationId: input.organizationId,
        actorId,
        name: 'Test Inside Dhaka',
        countryCode: 'BD',
        geographyNodeId: dhakaNodeId,
        flatAmount: '60.00',
        currency: 'BDT',
        priority: 10,
      });
      expect(dhakaRule.id).toBeDefined();

      // List rules: should return both rules with joined geography metadata
      const rules = await listDeliveryPricingRules(database.db, input.organizationId);
      const foundDhaka = rules.find((r) => r.id === dhakaRule.id);
      expect(foundDhaka).toBeDefined();
      expect(foundDhaka?.geography_node_name).toBe('Dhaka Division Test');
      expect(foundDhaka?.geography_node_type).toBe('DIVISION');
      expect(foundDhaka?.flat_amount).toBe('60.0000');

      const foundNationwide = rules.find((r) => r.id === nationwideRule.id);
      expect(foundNationwide).toBeDefined();
      expect(foundNationwide?.geography_node_name).toBeNull();

      // Simulate quote for Dhaka: should match Dhaka rule (60 BDT, P10)
      const dhakaSim = await simulateDeliveryPricingRuleQuote(database.db, {
        organizationId: input.organizationId,
        currency: 'BDT',
        countryCode: 'BD',
        geographyNodeId: dhakaNodeId,
      });
      expect(dhakaSim.matched).toBe(true);
      expect(dhakaSim.quote?.ruleName).toBe('Test Inside Dhaka');
      expect(dhakaSim.quote?.amount).toBe('60.0000');
      expect(dhakaSim.quote?.priority).toBe(10);
      expect(dhakaSim.quote?.geographyNodeName).toBe('Dhaka Division Test');

      // Simulate quote without geography: should match nationwide rule (120 BDT, P5)
      const nationwideSim = await simulateDeliveryPricingRuleQuote(database.db, {
        organizationId: input.organizationId,
        currency: 'BDT',
        countryCode: 'BD',
      });
      expect(nationwideSim.matched).toBe(true);
      expect(nationwideSim.quote?.ruleName).toBe('Test Nationwide Standard');
      expect(nationwideSim.quote?.amount).toBe('120.0000');
      expect(nationwideSim.quote?.priority).toBe(5);

      // Update Dhaka rule: change rate and status
      const updated = await updateDeliveryPricingRule(database.db, {
        organizationId: input.organizationId,
        actorId,
        ruleId: dhakaRule.id,
        expectedVersion: dhakaRule.version,
        name: 'Test Inside Dhaka Updated',
        countryCode: 'BD',
        geographyNodeId: dhakaNodeId,
        flatAmount: '70.00',
        currency: 'BDT',
        priority: 10,
        status: 'ACTIVE',
      });
      expect(updated.version).toBe(dhakaRule.version + 1);

      // Verify updated rate simulation
      const dhakaSim2 = await simulateDeliveryPricingRuleQuote(database.db, {
        organizationId: input.organizationId,
        currency: 'BDT',
        countryCode: 'BD',
        geographyNodeId: dhakaNodeId,
      });
      expect(dhakaSim2.quote?.amount).toBe('70.0000');
    });
  });
});


