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
  'supports PII masking, accurate repeat counts, search escaping, queue summary consistency, and safe bulk confirm/tags',
  { timeout: 25_000 },
  async () => {
    const fixture = await isolatedCartDatabase();
    const { db } = fixture.database;
    const app = Fastify();
    try {
      await runMigrations(db);
      const org = await createOrganization(db, {
        code: 'list-test-org',
        displayName: 'List Test Org',
        timezone: 'Asia/Dhaka',
        defaultLocale: 'en',
        defaultCurrency: 'BDT',
      });

      const ownerId = (
        await sql<{ id: string }>`
          insert into iam.users (name, email, email_normalized, email_verified)
          values ('List Owner', 'list-owner@example.test', 'list-owner@example.test', true)
          returning id
        `.execute(db)
      ).rows[0]!.id;
      const viewerId = (
        await sql<{ id: string }>`
          insert into iam.users (name, email, email_normalized, email_verified)
          values ('List Viewer', 'list-viewer@example.test', 'list-viewer@example.test', true)
          returning id
        `.execute(db)
      ).rows[0]!.id;

      await createOwnerMembership(db, org.id, ownerId, 'Owner');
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
        code: 'LIST-LOC-1',
        name: 'Banani Flagship',
        locationType: 'RETAIL_STORE',
        capabilities: ['STOCK_HOLDING', 'ORDER_FULFILLMENT', 'CUSTOMER_PICKUP'],
      });
      const ptId = (
        await sql<{ id: string }>`
          insert into catalog.product_types (organization_id, code, name)
          values (${org.id}, 'list-pt', 'Apparel')
          returning id
        `.execute(db)
      ).rows[0]!.id;
      const product = (
        await sql<{ id: string }>`
          insert into catalog.products (organization_id, product_type_id, handle, title, status, publication_status, published_at)
          values (${org.id}, ${ptId}, 'list-product', 'Silk Jamdani', 'ACTIVE', 'PUBLISHED', now())
          returning id
        `.execute(db)
      ).rows[0]!.id;
      const variantId = (
        await sql<{ id: string }>`
          insert into catalog.product_variants (organization_id, product_id, sku, sku_normalized, title, option_signature)
          values (${org.id}, ${product}, 'LIST-SKU-1', 'LIST-SKU-1', 'Ivory', 'default')
          returning id
        `.execute(db)
      ).rows[0]!.id;
      await createPriceDefinition(db, {
        organizationId: org.id,
        actorId: ownerId,
        variantId,
        currency: 'BDT',
        amount: '1200.00',
        status: 'ACTIVE',
      });
      await adjustInventory(db, {
        organizationId: org.id,
        actorId: ownerId,
        variantId,
        locationId: loc.id,
        condition: 'SELLABLE',
        quantityDelta: '20',
        reasonCode: 'OPENING_BALANCE',
        idempotencyKey: `list-inv-${variantId}`,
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

      // Order 1: pickup, qty 2 (total 2400)
      const o1Res = await app.inject({
        method: 'POST',
        url: '/admin/orders',
        headers: { ...ownerHeaders, 'idempotency-key': crypto.randomUUID() },
        payload: {
          customer: { name: 'Nadia Rahman', phone: '01711112222', email: 'nadia@example.test' },
          locationId: loc.id,
          deliveryMethod: 'CUSTOMER_PICKUP',
          pickupLocationId: loc.id,
          lines: [{ variantId, quantity: '2', unitPrice: '1200' }],
          paymentMethod: 'COD',
          salesChannel: 'INSTAGRAM',
        },
      });
      expect(o1Res.statusCode).toBe(201);
      const o1 = o1Res.json().data;

      // Order 2: home delivery, qty 1 (total 1200 + delivery 60), same phone => repeat count 2
      const o2Res = await app.inject({
        method: 'POST',
        url: '/admin/orders',
        headers: { ...ownerHeaders, 'idempotency-key': crypto.randomUUID() },
        payload: {
          customer: { name: 'Nadia Rahman', phone: '01711112222', email: 'nadia@example.test' },
          locationId: loc.id,
          deliveryMethod: 'HOME_DELIVERY',
          deliveryAmount: '60',
          deliveryOverrideReason: 'Standard Dhaka delivery',
          deliveryAddress: {
            recipientName: 'Nadia Rahman',
            phone: '01711112222',
            addressLine1: 'House 12, Road 4',
            area: 'Banani',
            city: 'Dhaka',
            district: 'Dhaka',
            countryCode: 'BD',
          },
          lines: [{ variantId, quantity: '1', unitPrice: '1200' }],
          paymentMethod: 'COD',
          salesChannel: 'FACEBOOK',
        },
      });
      if (o2Res.statusCode !== 201) {
        throw new Error(`o2 failed (${o2Res.statusCode}): ${o2Res.body}`);
      }
      const o2 = o2Res.json().data;

      // Owner sees unmasked PII, enriched fields, pickupLocationName, and accurate customerOrderCount
      const ownerList = await app.inject({
        method: 'GET',
        url: '/admin/orders?sort=total_desc',
        headers: ownerHeaders,
      });
      expect(ownerList.statusCode).toBe(200);
      const items = ownerList.json().data.items;
      expect(items).toHaveLength(2);
      expect(items[0].id).toBe(o1.id);
      expect(items[0].piiMasked).toBe(false);
      expect(items[0].customerPhone).toContain('01711112222');
      expect(items[0].pickupLocationName).toBe('Banani Flagship');
      expect(items[0].itemCount).toBe(2);
      expect(items[0].firstItemTitle).toBe('Silk Jamdani');
      expect(items[0].customerOrderCount).toBe(2);
      expect(items[1].id).toBe(o2.id);
      expect(items[1].deliveryArea).toBe('Banani');
      expect(items[1].deliveryCity).toBe('Dhaka');

      // Restricted viewer sees masked phone & email
      const viewerList = await app.inject({
        method: 'GET',
        url: '/admin/orders',
        headers: viewerHeaders,
      });
      expect(viewerList.statusCode).toBe(200);
      const vItem = viewerList.json().data.items[0];
      expect(vItem.piiMasked).toBe(true);
      expect(vItem.customerPhone).not.toContain('01711112222');
      expect(vItem.customerEmail).not.toBe('nadia@example.test');

      // Wildcard characters in search are escaped (must not match unrelated rows)
      const wildcardRes = await app.inject({
        method: 'GET',
        url: '/admin/orders?q=%25',
        headers: ownerHeaders,
      });
      expect(wildcardRes.statusCode).toBe(200);
      expect(wildcardRes.json().data.items).toHaveLength(0);

      // Suffix search on order_number matches
      const suffix = (o1.orderNumber as string).slice(-4);
      const suffixRes = await app.inject({
        method: 'GET',
        url: `/admin/orders?q=${encodeURIComponent(suffix)}`,
        headers: ownerHeaders,
      });
      expect(suffixRes.statusCode).toBe(200);
      expect(suffixRes.json().data.items.some((r: { id: string }) => r.id === o1.id)).toBe(true);

      // Queue summary matches filtered list counts
      const summaryRes = await app.inject({
        method: 'GET',
        url: '/admin/orders/summary',
        headers: ownerHeaders,
      });
      expect(summaryRes.statusCode).toBe(200);
      const summary = summaryRes.json().data;
      expect(summary.allCount).toBe(2);
      expect(summary.needsReviewCount).toBe(2);
      expect(summary.todayOrdersCount).toBe(2);
      expect(summary.pickupActiveCount).toBe(1);

      // Bulk confirm handles partial success (valid o1 + stale version o2) and returns orderReference
      const bulkConfirmRes = await app.inject({
        method: 'POST',
        url: '/admin/orders/bulk/confirm',
        headers: ownerHeaders,
        payload: {
          orders: [
            { orderId: o1.id, expectedVersion: o1.version },
            { orderId: o2.id, expectedVersion: o2.version + 99 },
          ],
          reason: 'Phone verified batch',
        },
      });
      expect(bulkConfirmRes.statusCode).toBe(200);
      const confirmData = bulkConfirmRes.json().data;
      expect(confirmData.succeeded).toBe(1);
      expect(confirmData.failed).toBe(1);
      const failedResult = confirmData.results.find((r: { orderId: string }) => r.orderId === o2.id);
      expect(failedResult.code).toBe('STALE_VERSION');
      expect(failedResult.orderReference).toBeTruthy();

      // Restricted viewer CANNOT enumerate orders by exact or partial phone number
      const viewerExactPhone = await app.inject({
        method: 'GET',
        url: '/admin/orders?q=01711112222',
        headers: viewerHeaders,
      });
      expect(viewerExactPhone.statusCode).toBe(200);
      expect(viewerExactPhone.json().data.items).toHaveLength(0);

      const viewerPartialPhone = await app.inject({
        method: 'GET',
        url: '/admin/orders?q=2222',
        headers: viewerHeaders,
      });
      expect(viewerPartialPhone.statusCode).toBe(200);
      expect(viewerPartialPhone.json().data.items).toHaveLength(0);

      // Authorized owner CAN match partial phone suffix (4+ digits)
      const ownerPartialPhone = await app.inject({
        method: 'GET',
        url: '/admin/orders?q=2222',
        headers: ownerHeaders,
      });
      expect(ownerPartialPhone.statusCode).toBe(200);
      expect(ownerPartialPhone.json().data.items).toHaveLength(2);

      // Create fulfillments & deliveries first so COD payment links to a real source_delivery_id
      const locId = loc.id;
      const f1 = (
        await sql<{ id: string }>`
          insert into fulfillment.fulfillments (organization_id, order_id, fulfillment_number, location_id, status, dispatched_at)
          values (${org.id}, ${o1.id}, 'FUL-AUDIT-1', ${locId}, 'DISPATCHED', now())
          returning id
        `.execute(db)
      ).rows[0]!.id;
      const f2 = (
        await sql<{ id: string }>`
          insert into fulfillment.fulfillments (organization_id, order_id, fulfillment_number, location_id, status, dispatched_at)
          values (${org.id}, ${o2.id}, 'FUL-AUDIT-2', ${locId}, 'DISPATCHED', now())
          returning id
        `.execute(db)
      ).rows[0]!.id;
      const dmHome = (
        await sql<{ id: string }>`
          insert into delivery.delivery_methods (organization_id, code, name, method_type)
          values (${org.id}, 'HOME_DELIVERY', 'Home delivery', 'HOME_DELIVERY')
          on conflict (organization_id, code) do update set name = excluded.name
          returning id
        `.execute(db)
      ).rows[0]!.id;
      const del1 = (
        await sql<{ id: string }>`
          insert into delivery.deliveries (
            organization_id, delivery_number, order_id, fulfillment_id, delivery_method_id,
            operational_status, outcome_status,
            recipient_name, recipient_phone, address_snapshot, currency_code
          ) values (
            ${org.id}, 'DEL-AUDIT-1', ${o1.id}, ${f1}, ${dmHome},
            'OUT_FOR_DELIVERY', 'PENDING',
            'Nadia', '01711112222', '{}'::jsonb, 'BDT'
          ) returning id
        `.execute(db)
      ).rows[0]!.id;
      await sql`
        insert into delivery.deliveries (
          organization_id, delivery_number, order_id, fulfillment_id, delivery_method_id,
          operational_status, outcome_status,
          recipient_name, recipient_phone, address_snapshot, currency_code
        ) values (
          ${org.id}, 'DEL-AUDIT-2', ${o2.id}, ${f2}, ${dmHome},
          'RETURNED_TO_ORIGIN', 'RETURNED_TO_ORIGIN',
          'Nadia', '01711112222', '{}'::jsonb, 'BDT'
        )
      `.execute(db);

      // Refunded order (gross collected >= total, refunded > 0) MUST have balanceDue = 0.0000
      const paymentMethodId = (
        await sql<{ id: string }>`
          select id from payments.payment_methods
          where organization_id = ${org.id} and code = 'COD' limit 1
        `.execute(db)
      ).rows[0]!.id;
      const payId = (
        await sql<{ id: string }>`
          insert into payments.payments (
            organization_id, payment_number, payment_method_id, currency_code, amount, status,
            source_delivery_id, external_reference, normalized_external_reference, confirmed_at
          ) values (
            ${org.id}, 'PAY-REF-TEST-1', ${paymentMethodId}, 'BDT', ${o1.total}, 'CONFIRMED',
            ${del1}, 'EXT-REF-TEST-1', 'EXTREFTEST1', now()
          ) returning id
        `.execute(db)
      ).rows[0]!.id;
      await sql`
        insert into payments.payment_allocations (organization_id, payment_id, order_id, order_number_snapshot, amount)
        values (${org.id}, ${payId}, ${o1.id}, ${o1.orderNumber}, ${o1.total})
      `.execute(db);
      await sql`
        insert into payments.refunds (
          organization_id, refund_number, payment_id, payment_method_id, order_id, currency_code, amount, status, reason_code, completed_at
        ) values (
          ${org.id}, 'REF-TEST-1', ${payId}, ${paymentMethodId}, ${o1.id}, 'BDT', '400.0000', 'COMPLETED', 'PARTIAL_RETURN', now()
        )
      `.execute(db);

      const postRefundList = (
        await app.inject({ method: 'GET', url: '/admin/orders?sort=total_desc', headers: ownerHeaders })
      ).json().data.items;
      const refundedRow = postRefundList.find((r: { id: string }) => r.id === o1.id);
      expect(refundedRow.paymentStatus).toBe('PARTIALLY_REFUNDED');
      expect(refundedRow.collectedAmount).toBe('2400.0000');
      expect(refundedRow.netCollectedAmount).toBe('2000.0000');
      expect(refundedRow.balanceDue).toBe('0.0000');

      const unpaidList = (
        await app.inject({ method: 'GET', url: '/admin/orders?unpaidOnly=true', headers: ownerHeaders })
      ).json().data.items;
      expect(unpaidList.map((r: { id: string }) => r.id)).toEqual([o2.id]);

      const postRefundSummary = (
        await app.inject({ method: 'GET', url: '/admin/orders/summary', headers: ownerHeaders })
      ).json().data;
      expect(postRefundSummary.currencyMismatch).toBe(false);
      expect(Number(postRefundSummary.unpaidBalanceTotal)).toBe(Number(o2.total));

      // Verify OUT_FOR_DELIVERY -> IN_TRANSIT and RETURNED_TO_ORIGIN -> FAILED parity
      const statusList = (
        await app.inject({ method: 'GET', url: '/admin/orders', headers: ownerHeaders })
      ).json().data.items;
      expect(statusList.find((r: { id: string }) => r.id === o1.id).deliveryStatus).toBe('IN_TRANSIT');
      expect(statusList.find((r: { id: string }) => r.id === o2.id).deliveryStatus).toBe('FAILED');

      const deliverySummary = (
        await app.inject({ method: 'GET', url: '/admin/orders/summary', headers: ownerHeaders })
      ).json().data;
      expect(deliverySummary.inDeliveryCount).toBe(1);
      expect(deliverySummary.deliveryIssuesCount).toBe(1);

      // Merged customer canonical count (cAlias merged into cCanonical)
      const cCanonical = (
        await sql<{ id: string }>`
          insert into customers.customers (organization_id, customer_number, display_name, status)
          values (${org.id}, 'CUS-CAN-1', 'Nadia Canonical', 'ACTIVE')
          returning id
        `.execute(db)
      ).rows[0]!.id;
      const cAlias = (
        await sql<{ id: string }>`
          insert into customers.customers (organization_id, customer_number, display_name, status, canonical_customer_id)
          values (${org.id}, 'CUS-ALS-1', 'Nadia Alias', 'MERGED', ${cCanonical})
          returning id
        `.execute(db)
      ).rows[0]!.id;
      await sql`update orders.orders set customer_id = ${cCanonical} where id = ${o1.id}`.execute(db);
      await sql`update orders.order_customer_snapshots set customer_id = ${cCanonical} where order_id = ${o1.id}`.execute(db);
      await sql`update orders.orders set customer_id = ${cAlias} where id = ${o2.id}`.execute(db);
      await sql`update orders.order_customer_snapshots set customer_id = ${cAlias} where order_id = ${o2.id}`.execute(db);

      const mergedList = (
        await app.inject({ method: 'GET', url: '/admin/orders', headers: ownerHeaders })
      ).json().data.items;
      expect(mergedList.find((r: { id: string }) => r.id === o1.id).customerOrderCount).toBe(2);
      expect(mergedList.find((r: { id: string }) => r.id === o2.id).customerOrderCount).toBe(2);

      // Bulk tag assign & filter by tagId
      const tagRes = await app.inject({
        method: 'POST',
        url: '/admin/orders/tags',
        headers: ownerHeaders,
        payload: { label: 'VIP', color: '#0d9488' },
      });
      expect(tagRes.statusCode).toBe(201);
      const tagId = tagRes.json().data.id as string;

      const bulkTagRes = await app.inject({
        method: 'POST',
        url: '/admin/orders/bulk/tags',
        headers: ownerHeaders,
        payload: { orderIds: [o1.id, o2.id], tagId, operation: 'ASSIGN' },
      });
      expect(bulkTagRes.statusCode).toBe(200);
      expect(bulkTagRes.json().data.succeeded).toBe(2);

      const taggedList = await app.inject({
        method: 'GET',
        url: `/admin/orders?tagId=${tagId}`,
        headers: ownerHeaders,
      });
      expect(taggedList.statusCode).toBe(200);
      expect(taggedList.json().data.totalCount).toBe(2);

      // Viewer without orders.manage is forbidden from bulk mutations
      const forbiddenBulk = await app.inject({
        method: 'POST',
        url: '/admin/orders/bulk/tags',
        headers: viewerHeaders,
        payload: { orderIds: [o1.id], tagId, operation: 'REMOVE' },
      });
      expect(forbiddenBulk.statusCode).toBe(403);

      // Summary updated after o1 confirmation
      const postSummary = (
        await app.inject({ method: 'GET', url: '/admin/orders/summary', headers: ownerHeaders })
      ).json().data;
      expect(postSummary.needsReviewCount).toBe(1);
      expect(postSummary.toFulfillCount).toBe(1);
    } finally {
      await app.close();
      await fixture.close();
    }
  },
);
