import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, sql, type DatabaseClient } from './index.js';
import { runMigrations } from './migrate.js';
import { createOrganization } from './platform.js';
import { createPriceDefinition } from './pricing.js';
import {
  getShopperOrderReviewState,
  getShopperProductPurchaseContext,
  issueShopperReviewAccess,
  listShopperPendingReviews,
} from './reviews-shopper.js';
import {
  cancelShopperReturnRequest,
  createShopperReturnRequest,
  getShopperReturnEligibility,
} from './returns-shopper.js';
import { createReturnCase, getReturnCase } from './returns.js';

const testDbName = `maevelle_tracks_verify_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`;

let admin: DatabaseClient;
let db: DatabaseClient;
let hasTestDb = false;

beforeAll(async () => {
  const raw = process.env.TEST_DATABASE_URL;
  if (!raw) return;
  const url = new URL(raw);
  if (url.pathname !== '/maevelle_test') {
    throw new Error('Disposable test target /maevelle_test required.');
  }
  hasTestDb = true;
  url.pathname = '/postgres';
  admin = createDatabase({ connectionString: url.toString(), maxConnections: 1 });
  await sql`select pg_terminate_backend(pid) from pg_stat_activity where datname = ${testDbName}`.execute(
    admin.db,
  );
  await sql.raw(`create database "${testDbName}"`).execute(admin.db);
  url.pathname = `/${testDbName}`;
  db = createDatabase({ connectionString: url.toString(), maxConnections: 4 });
  await runMigrations(db.db);
}, 120_000);

afterAll(async () => {
  if (!hasTestDb) return;
  await db?.close();
  if (admin) {
    await sql.raw(`drop database if exists "${testDbName}" with (force)`).execute(admin.db);
    await admin.close();
  }
});

describe('Tracks 2, 5, and 6 real PostgreSQL integration', () => {
  it('runs migrations 3272 & 3273, exercises reviews-shopper & returns-shopper SQL, FIFO splits, and guards', async () => {
    if (!hasTestDb) return;

    const org = await createOrganization(db.db, {
      code: `tracks-${crypto.randomUUID().slice(0, 8)}`,
      displayName: 'Tracks Verify Org',
      timezone: 'Asia/Dhaka',
      defaultLocale: 'en',
      defaultCurrency: 'BDT',
    });

    // Verify 3273 index exists.
    const idx = await sql<{ indexname: string }>`
      select indexname from pg_indexes
      where schemaname = 'returns' and tablename = 'return_cases' and indexname = 'return_cases_org_order'
    `.execute(db.db);
    expect(idx.rows).toHaveLength(1);

    // Seed buyer user, customer, and shopper account.
    const userId = crypto.randomUUID();
    const otherUserId = crypto.randomUUID();
    const email = `buyer-${userId}@example.test`;
    const otherEmail = `other-${otherUserId}@example.test`;
    await sql`insert into iam.users (id, name, email, email_normalized) values (${userId}, 'Amina Buyer', ${email}, ${email}), (${otherUserId}, 'Other Shopper', ${otherEmail}, ${otherEmail})`.execute(
      db.db,
    );

    const customerId = (
      await sql<{ id: string }>`
        insert into customers.customers (organization_id, customer_number, display_name)
        values (${org.id}, 'CUST-VERIFY-1', 'Amina Buyer') returning id::text
      `.execute(db.db)
    ).rows[0]!.id;

    // Verify 3272 CHECK constraint blocks RECIPIENT + is_default = true.
    await expect(
      sql`
        insert into customers.customer_addresses (
          organization_id, customer_id, recipient_name, address_line_1, country_code, is_default, recipient_kind
        ) values (${org.id}, ${customerId}, 'Gift Recip', 'House 1', 'BD', true, 'RECIPIENT')
      `.execute(db.db),
    ).rejects.toThrow();

    const accountId = (
      await sql<{ id: string }>`
        insert into customers.customer_accounts (organization_id, user_id, customer_id, link_type)
        values (${org.id}, ${userId}, ${customerId}, 'VERIFIED_EMAIL') returning id::text
      `.execute(db.db)
    ).rows[0]!.id;

    const owner = {
      kind: 'ACCOUNT' as const,
      organizationId: org.id,
      userId,
      accountId,
      customerId,
      sessionKeyHash: 'test-session-hash',
    };
    const otherOwner = {
      kind: 'ACCOUNT' as const,
      organizationId: org.id,
      userId: otherUserId,
      accountId: crypto.randomUUID(),
      customerId: crypto.randomUUID(),
      sessionKeyHash: 'other-session-hash',
    };

    // Seed product with Size axis and M / L variants + inventory level for L.
    const productTypeId = (
      await sql<{ id: string }>`
        insert into catalog.product_types (organization_id, code, name)
        values (${org.id}, 'dress', 'Dress') returning id::text
      `.execute(db.db)
    ).rows[0]!.id;
    const productId = (
      await sql<{ id: string }>`
        insert into catalog.products (organization_id, product_type_id, handle, title, status, publication_status, published_at)
        values (${org.id}, ${productTypeId}, 'silk-kurti', 'Silk Kurti', 'ACTIVE', 'PUBLISHED', now()) returning id::text
      `.execute(db.db)
    ).rows[0]!.id;
    const axisId = (
      await sql<{ id: string }>`
        insert into catalog.product_option_axes (organization_id, product_id, code, name, position)
        values (${org.id}, ${productId}, 'size', 'Size', 0) returning id::text
      `.execute(db.db)
    ).rows[0]!.id;
    const valM = (
      await sql<{ id: string }>`
        insert into catalog.product_option_values (organization_id, product_id, option_axis_id, code, display_value, position)
        values (${org.id}, ${productId}, ${axisId}, 'm', 'M', 0) returning id::text
      `.execute(db.db)
    ).rows[0]!.id;
    const valL = (
      await sql<{ id: string }>`
        insert into catalog.product_option_values (organization_id, product_id, option_axis_id, code, display_value, position)
        values (${org.id}, ${productId}, ${axisId}, 'l', 'L', 1) returning id::text
      `.execute(db.db)
    ).rows[0]!.id;
    const variantM = (
      await sql<{ id: string }>`
        insert into catalog.product_variants (organization_id, product_id, sku, sku_normalized, option_signature, status)
        values (${org.id}, ${productId}, 'SK-M', 'SK-M', ${`sig-m-${axisId}`}, 'ACTIVE') returning id::text
      `.execute(db.db)
    ).rows[0]!.id;
    const variantL = (
      await sql<{ id: string }>`
        insert into catalog.product_variants (organization_id, product_id, sku, sku_normalized, option_signature, status)
        values (${org.id}, ${productId}, 'SK-L', 'SK-L', ${`sig-l-${axisId}`}, 'ACTIVE') returning id::text
      `.execute(db.db)
    ).rows[0]!.id;
    await sql`
      insert into catalog.variant_option_values (organization_id, variant_id, option_axis_id, option_value_id)
      values (${org.id}, ${variantM}, ${axisId}, ${valM}), (${org.id}, ${variantL}, ${axisId}, ${valL})
    `.execute(db.db);

    const locationId = (
      await sql<{ id: string }>`
        insert into warehouse.locations (organization_id, code, name, location_type, status)
        values (${org.id}, 'WH-1', 'Main Warehouse', 'WAREHOUSE', 'ACTIVE') returning id::text
      `.execute(db.db)
    ).rows[0]!.id;
    const itemL = (
      await sql<{ id: string }>`
        insert into inventory.inventory_items (organization_id, variant_id)
        values (${org.id}, ${variantL}) returning id::text
      `.execute(db.db)
    ).rows[0]!.id;
    await sql`
      insert into inventory.inventory_levels (organization_id, inventory_item_id, location_id, sellable_quantity, reserved_quantity)
      values (${org.id}, ${itemL}, ${locationId}, 5, 0)
    `.execute(db.db);

    // Seed committed gift checkout draft -> order -> placement -> 1 order line (qty=2) -> 2 partial deliveries (qty=1 each).
    const draftId = (
      await sql<{ id: string }>`
        insert into orders.checkout_drafts (
          organization_id, source_kind, owner_account_id, owner_user_id, owner_customer_id,
          currency_code, status, expires_at
        ) values (
          ${org.id}, 'BUY_NOW', ${accountId}, ${userId}, ${customerId},
          'BDT', 'COMMITTED', now() + interval '1 day'
        ) returning id::text
      `.execute(db.db)
    ).rows[0]!.id;
    await createPriceDefinition(db.db, {
      organizationId: org.id,
      actorId: userId,
      variantId: variantM,
      currency: 'BDT',
      amount: '1000.0000',
    });
    const priceDefId = (
      await sql<{ id: string }>`
        select id::text from pricing.price_definitions where organization_id = ${org.id} and variant_id = ${variantM} limit 1
      `.execute(db.db)
    ).rows[0]!.id;
    const quoteId = await db.db.transaction().execute(async (tx) => {
      const qId = (
        await sql<{ id: string }>`
          insert into orders.checkout_quotes (
            organization_id, draft_id, draft_revision, source_kind,
            currency_code, evaluated_at, expires_at, fingerprint,
            merchandise_subtotal, discount_total, shipping, evaluated_total,
            snapshot, discounts, coupons, changes
          ) values (
            ${org.id}, ${draftId}, 1, 'BUY_NOW',
            'BDT', now(), now() + interval '1 day', repeat('a', 43),
            2000, 0, 80, 2080,
            '{}'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::text[]
          ) returning id::text
        `.execute(tx)
      ).rows[0]!.id;
      await sql`
        insert into orders.checkout_quote_lines (
          organization_id, draft_id, quote_id, id, variant_id, product_id,
          title, sku, quantity, price_definition_id, unit_price, gross, discount, net
        ) values (
          ${org.id}, ${draftId}, ${qId}, ${crypto.randomUUID()}, ${variantM}, ${productId},
          'Silk Kurti', 'SK-M', 2, ${priceDefId}, 1000, 2000, 0, 2000
        )
      `.execute(tx);
      return qId;
    });
    const orderId = (
      await sql<{ id: string }>`
        insert into orders.orders (
          organization_id, order_number, customer_id, checkout_draft_id, order_status,
          currency_code, subtotal_amount, discount_amount, delivery_amount, tax_amount,
          total_amount, is_gift, hide_prices_on_parcel, payment_method
        ) values (
          ${org.id}, 'MV-TRACKS-1', ${customerId}, ${draftId}, 'COMPLETED',
          'BDT', 2000, 0, 80, 0, 2080, true, true, 'COD'
        ) returning id::text
      `.execute(db.db)
    ).rows[0]!.id;
    const pmRow = await sql<{ id: string }>`
      select id::text from payments.payment_methods where organization_id = ${org.id} and code = 'COD' limit 1
    `.execute(db.db);
    const paymentMethodId =
      pmRow.rows[0]?.id ??
      (
        await sql<{ id: string }>`
          insert into payments.payment_methods (organization_id, code, name, method_type, status)
          values (${org.id}, 'COD', 'Cash on Delivery', 'COD', 'ACTIVE') returning id::text
        `.execute(db.db)
      ).rows[0]!.id;
    const intentId = (
      await sql<{ id: string }>`
        insert into payments.payment_intents (
          organization_id, order_id, order_number_snapshot, payment_method_id, status, expected_amount, currency_code
        ) values (${org.id}, ${orderId}, 'MV-TRACKS-1', ${paymentMethodId}, 'READY', 2080, 'BDT') returning id::text
      `.execute(db.db)
    ).rows[0]!.id;
    await sql`
      insert into orders.checkout_placements (
        organization_id, draft_id, quote_id, order_id, intent_id, final_terms
      ) values (${org.id}, ${draftId}, ${quoteId}, ${orderId}, ${intentId}, '{}'::jsonb)
    `.execute(db.db);

    const orderLineId = (
      await sql<{ id: string }>`
        insert into orders.order_lines (
          organization_id, order_id, product_id, variant_id, quantity,
          sku_snapshot, product_title_snapshot, option_snapshot,
          unit_price, gross_amount, discount_amount, net_amount, line_status
        ) values (
          ${org.id}, ${orderId}, ${productId}, ${variantM}, 2,
          'SK-M', 'Silk Kurti', '[{"name":"Size","value":"M"}]'::jsonb,
          1000, 2000, 0, 2000, 'ACTIVE'
        ) returning id::text
      `.execute(db.db)
    ).rows[0]!.id;

    const methodId = (
      await sql<{ id: string }>`
        insert into delivery.delivery_methods (organization_id, code, name, method_type, status)
        values (${org.id}, 'HOME_DELIVERY', 'Home Delivery', 'HOME_DELIVERY', 'ACTIVE') returning id::text
      `.execute(db.db)
    ).rows[0]!.id;

    for (let i = 1; i <= 2; i++) {
      const fId = (
        await sql<{ id: string }>`
          insert into fulfillment.fulfillments (organization_id, fulfillment_number, order_id, location_id, status, dispatched_at)
          values (${org.id}, ${`FUL-${i}`}, ${orderId}, ${locationId}, 'DISPATCHED', now()) returning id::text
        `.execute(db.db)
      ).rows[0]!.id;
      const flId = (
        await sql<{ id: string }>`
          insert into fulfillment.fulfillment_lines (organization_id, fulfillment_id, order_line_id, quantity)
          values (${org.id}, ${fId}, ${orderLineId}, 1) returning id::text
        `.execute(db.db)
      ).rows[0]!.id;
      const dId = (
        await sql<{ id: string }>`
          insert into delivery.deliveries (
            organization_id, delivery_number, order_id, fulfillment_id, delivery_method_id,
            operational_status, outcome_status, recipient_name, recipient_phone,
            address_snapshot, currency_code, delivered_at
          ) values (
            ${org.id}, ${`DEL-${i}`}, ${orderId}, ${fId}, ${methodId},
            'DELIVERED', 'DELIVERED', 'Nadia Recipient', '+8801811223344',
            '{"line1":"House 7, Gulshan 2"}'::jsonb, 'BDT', now()
          )
          returning id::text
        `.execute(db.db)
      ).rows[0]!.id;
      await sql`
        insert into delivery.delivery_lines (
          organization_id, delivery_id, fulfillment_line_id, order_line_id, quantity, delivered_quantity
        ) values (${org.id}, ${dId}, ${flId}, ${orderLineId}, 1, 1)
      `.execute(db.db);
    }

    // --- Track 5: Reviews queries + token revocation + isolation ---
    const pending = await listShopperPendingReviews(db.db, owner, { limit: 5 });
    expect(pending).toHaveLength(1);
    expect(pending[0]!.productId).toBe(productId);
    expect(pending[0]!.orderLineId).toBe(orderLineId);

    const lineStates = await getShopperOrderReviewState(db.db, owner, orderId);
    expect(lineStates[0]!.isEligible).toBe(true);
    expect(lineStates[0]!.reviewSubmitted).toBe(false);

    const pdpCtx = await getShopperProductPurchaseContext(db.db, owner, productId);
    expect(pdpCtx.hasPurchased).toBe(true);
    expect(pdpCtx.canReview).toBe(true);

    await expect(getShopperOrderReviewState(db.db, otherOwner, orderId)).rejects.toThrow();
    await expect(issueShopperReviewAccess(db.db, otherOwner, orderLineId)).rejects.toThrow();

    await issueShopperReviewAccess(db.db, owner, orderLineId);
    await issueShopperReviewAccess(db.db, owner, orderLineId);
    const activeTokens = await sql<{ count: string }>`
      select count(*)::text as count from reviews.review_access_tokens
      where organization_id = ${org.id} and order_line_id = ${orderLineId} and revoked_at is null
    `.execute(db.db);
    expect(activeTokens.rows[0]!.count).toBe('1');

    // --- Track 6: Return eligibility + FIFO split + double-request guard + Admin guard + cancel ---
    const elig = await getShopperReturnEligibility(db.db, owner, orderId);
    expect(elig.eligible).toBe(true);
    expect(elig.lines[0]!.deliveredQuantity).toBe(2);
    expect(elig.lines[0]!.exchangeOptions).toEqual([
      { variantId: variantL, sku: 'SK-L', label: 'L', inStock: true },
    ]);

    const created = await createShopperReturnRequest(
      db.db,
      owner,
      {
        orderId,
        reasonCode: 'WRONG_SIZE',
        preferredResolution: 'EXCHANGE',
        customerNote: 'Please exchange both for L.',
        lines: [{ orderLineId, quantity: 2, requestedVariantId: variantL }],
      },
      'idem-tracks-verify-001',
    );
    expect(created.returnNumber).toMatch(/^RET-/);

    // FIFO split should have created 2 return_lines rows (qty=1 each) bound to distinct delivery_lines!
    const rLines = await sql<{ delivery_line_id: string; requested_quantity: string; requested_variant_label: string }>`
      select delivery_line_id::text, requested_quantity::text, requested_variant_label
      from returns.return_lines
      where return_case_id = ${created.id}::uuid
    `.execute(db.db);
    expect(rLines.rows).toHaveLength(2);
    expect(new Set(rLines.rows.map((r) => r.delivery_line_id)).size).toBe(2);
    expect(rLines.rows.every((r) => Number(r.requested_quantity) === 1)).toBe(true);
    expect(rLines.rows.every((r) => r.requested_variant_label === 'L')).toBe(true);

    // Outbox payload includes isGift: true.
    const outbox = await sql<{ payload: { isGift?: boolean; returnNumber?: string } }>`
      select payload from platform.outbox_events
      where organization_id = ${org.id} and event_type = 'returns.request.submitted' and aggregate_id = ${created.id}::uuid
    `.execute(db.db);
    expect(outbox.rows[0]?.payload.isGift).toBe(true);

    // Duplicate shopper request blocked!
    await expect(
      createShopperReturnRequest(
        db.db,
        owner,
        {
          orderId,
          reasonCode: 'WRONG_SIZE',
          preferredResolution: 'EXCHANGE',
          lines: [{ orderLineId, quantity: 1 }],
        },
        'idem-tracks-verify-002',
      ),
    ).rejects.toThrow();

    // Admin double-return guard blocked!
    await expect(
      createReturnCase(db.db, {
        organizationId: org.id,
        actorId: userId,
        orderId,
        reasonCode: 'WRONG_SIZE',
        lines: [{ orderLineId, quantity: '1' }],
        idempotencyKey: 'idem-admin-double-001',
      }),
    ).rejects.toThrow();

    // Admin getReturnCase projects origin_channel, preferred_resolution, customer_note, requested_variant_label.
    const adminDetail = await getReturnCase(db.db, {
      organizationId: org.id,
      returnCaseId: created.id,
    });
    expect(adminDetail.origin_channel).toBe('STOREFRONT_ACCOUNT');
    expect(adminDetail.preferred_resolution).toBe('EXCHANGE');
    expect(adminDetail.customer_note).toBe('Please exchange both for L.');
    expect(adminDetail.reason_text).toBeNull();

    // Wrong version cancel throws CONFLICT; right version succeeds.
    await expect(cancelShopperReturnRequest(db.db, owner, created.id, 999)).rejects.toThrow();
    const cancelled = await cancelShopperReturnRequest(db.db, owner, created.id, 1);
    expect(cancelled.status).toBe('CANCELLED');

    // After cancellation, qty=2 is eligible again!
    const eligAfter = await getShopperReturnEligibility(db.db, owner, orderId);
    expect(eligAfter.eligible).toBe(true);
    expect(eligAfter.lines[0]!.eligibleQuantity).toBe(2);
  }, 60_000);
});
