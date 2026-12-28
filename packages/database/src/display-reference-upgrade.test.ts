import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { Migrator } from 'kysely/migration';
import { sql } from 'kysely';
import { isolatedCartDatabase } from './testing/cart-fixture.js';
import { migrationProvider } from './migrations/index.js';
import { createOrganization } from './platform.js';
import { backfillDisplayReferences } from './display-reference-backfill.js';
import { createExport, globalSearch } from './admin-operations.js';
import { getOrderPublicTracking } from './orders/queries.js';
import { listCustomers, getCustomerDetail, listCustomerOrders } from './customers.js';
import { listPayments, listRefunds } from './payments.js';
import { listCatalogProductWorkItems, getCatalogProductWorkspace } from './catalog.js';
import { createNotificationFromOutbox } from './notifications.js';
import { previewOrderEmail } from './notification-email-operations.js';
import { previewOrderSms } from './notification-sms-operations.js';
import { listReturnCasePage, getReturnCase } from './returns.js';

let isolation: Awaited<ReturnType<typeof isolatedCartDatabase>>;
describe('display reference upgrade', () => {
  beforeAll(async () => {
    isolation = await isolatedCartDatabase();
  }, 60000);
  afterAll(async () => {
    if (isolation) await isolation.close();
  }, 60000);
  it('backfills retained records and assigns unique immutable references under concurrent inserts', async () => {
    const db = isolation.database.db;
    const migrator = new Migrator({ db, provider: migrationProvider });
    const before = await migrator.migrateTo('3264_integrity_schedule_buckets');
    if (before.error) throw before.error;
    const org = await createOrganization(db, {
      code: `reference-${crypto.randomUUID()}`,
      displayName: 'Reference test',
      timezone: 'Asia/Dhaka',
      defaultLocale: 'en',
      defaultCurrency: 'BDT',
    });
    const old = await sql<{
      id: string;
    }>`insert into customers.customers(organization_id,customer_number,display_name) values(${org.id},'CUS-LEGACY','Legacy') returning id`.execute(
      db,
    );

    const order = await sql<{
      id: string;
    }>`insert into orders.orders(organization_id,order_number,customer_id,currency_code,payment_method,subtotal_amount,discount_amount,total_amount) values(${org.id},'LEGACY-TRACK-001',${old.rows[0]!.id},'BDT','COD',1,0,1) returning id`.execute(
      db,
    );
    await sql`insert into orders.order_customer_snapshots(organization_id,order_id,customer_id,display_name,phone,normalized_phone) values(${org.id},${order.rows[0]!.id},${old.rows[0]!.id},'Legacy','01712345678','+8801712345678')`.execute(
      db,
    );
    await sql`insert into orders.order_addresses(organization_id,order_id,recipient_name,phone,address_line_1,country_code) values(${org.id},${order.rows[0]!.id},'Legacy','01712345678','Synthetic address','BD')`.execute(
      db,
    );

    const type = await sql<{
      id: string;
    }>`insert into catalog.product_types(organization_id,code,name) values(${org.id},'TEST','Test') returning id`.execute(
      db,
    );
    const product = await sql<{
      id: string;
    }>`insert into catalog.products(organization_id,product_type_id,handle,title) values(${org.id},${type.rows[0]!.id},'legacy-product','Legacy product') returning id`.execute(
      db,
    );
    const method = await sql<{
      id: string;
    }>`insert into payments.payment_methods(organization_id,code,name,method_type) values(${org.id},'COD','Cash','COD') on conflict (organization_id,code) do update set name=excluded.name returning id`.execute(
      db,
    );
    const intent = await sql<{
      id: string;
    }>`insert into payments.payment_intents(organization_id,order_id,order_number_snapshot,payment_method_id,currency_code,expected_amount,status) values(${org.id},${order.rows[0]!.id},'LEGACY-TRACK-001',${method.rows[0]!.id},'BDT',1,'READY') returning id`.execute(
      db,
    );
    const attempt = await sql<{
      id: string;
    }>`insert into payments.payment_attempts(organization_id,payment_intent_id,customer_reference,normalized_reference) values(${org.id},${intent.rows[0]!.id},'TEST-CLAIM','TEST-CLAIM') returning id`.execute(
      db,
    );
    const payment = await sql<{
      id: string;
    }>`insert into payments.payments(organization_id,payment_number,payment_method_id,currency_code,amount,external_reference,normalized_external_reference,source_attempt_id) values(${org.id},'PAY-LEGACY',${method.rows[0]!.id},'BDT',1,'TEST-RECEIPT','TEST-RECEIPT',${attempt.rows[0]!.id}) returning id`.execute(
      db,
    );
    await sql`insert into payments.payment_allocations(organization_id,payment_id,order_id,order_number_snapshot,amount) values(${org.id},${payment.rows[0]!.id},${order.rows[0]!.id},'LEGACY-TRACK-001',1)`.execute(
      db,
    );
    const refund = await sql<{
      id: string;
    }>`insert into payments.refunds(organization_id,refund_number,order_id,payment_id,payment_method_id,currency_code,amount,reason_code) values(${org.id},'RFD-LEGACY',${order.rows[0]!.id},${payment.rows[0]!.id},${method.rows[0]!.id},'BDT',1,'TEST') returning id`.execute(
      db,
    );
    const expanded = await migrator.migrateTo('3265_display_references');
    if (expanded.error) throw expanded.error;
    const result = await backfillDisplayReferences(db, 1);
    expect(result.find((r) => r.entity === 'customer')).toMatchObject({
      filled: 1,
      remaining: false,
    });
    const previous = await sql<{
      display_reference: string;
    }>`select display_reference from customers.customers where id=${old.rows[0]!.id}`.execute(db);
    expect(previous.rows[0]!.display_reference).toMatch(/^CUS-[BCDFGHJKMNPQRTVWXY346789]{12}$/);
    // Exercise upgrades from the originally committed 3265 trigger.
    await sql`
    create or replace function platform.assign_display_reference() returns trigger language plpgsql as $body$
    declare
      alphabet constant text := 'BCDFGHJKMNPQRTVWXY346789';
      bytes bytea;
      suffix text;
      candidate text;
      i integer;
      attempt integer;
      inserted text;
    begin
      if tg_op = 'UPDATE' and old.display_reference is not null then
        if new.display_reference is distinct from old.display_reference or new.organization_id is distinct from old.organization_id or new.id is distinct from old.id then
          raise exception 'Display references are immutable' using errcode = '23514';
        end if;
        return new;
      end if;
      if new.display_reference is not null then
        raise exception 'Display references are assigned by the database' using errcode = '23514';
      end if;
      for attempt in 1..8 loop
        suffix := '';
        while length(suffix) < 12 loop
          bytes := uuid_send(gen_random_uuid());
          for i in 0..15 loop
            -- UUID version and variant bytes are not uniformly random.
            if i not in (6,8) and get_byte(bytes,i) < 240 then
              suffix := suffix || substr(alphabet, (get_byte(bytes,i) % 24) + 1, 1);
              exit when length(suffix) = 12;
            end if;
          end loop;
        end loop;
        candidate := tg_argv[0] || '-' || suffix;
        insert into platform.display_reference_reservations (organization_id,entity_type,entity_id,reference)
        values (new.organization_id,tg_argv[0],new.id,candidate)
        on conflict do nothing returning reference into inserted;
        if inserted is not null then
          new.display_reference := inserted;
          return new;
        end if;
        select reference into inserted from platform.display_reference_reservations
          where organization_id=new.organization_id and entity_type=tg_argv[0] and entity_id=new.id;
        if inserted is not null then
          new.display_reference := inserted;
          return new;
        end if;
      end loop;
      raise exception 'Display reference allocation exhausted' using errcode = '23505';
    end $body$;
    `.execute(db);
    const after = await migrator.migrateToLatest();
    if (after.error) throw after.error;
    const rerun = await migrator.migrateToLatest();
    if (rerun.error) throw rerun.error;
    expect((await backfillDisplayReferences(db, 1)).every((entry) => !entry.remaining)).toBe(true);
    const previousReservation =
      await sql`select 1 from platform.display_reference_reservations where reference=${previous.rows[0]!.display_reference}`.execute(
        db,
      );
    expect(previousReservation.rows).toHaveLength(0);
    const existing = await sql<{
      display_reference: string;
      customer_number: string;
    }>`select display_reference,customer_number from customers.customers where id=${old.rows[0]!.id}`.execute(
      db,
    );
    expect(existing.rows[0]).toEqual({
      display_reference: expect.stringMatching(/^CUS-[BCDFGHJKMNPQRTVWXY346789]{7}$/),
      customer_number: 'CUS-LEGACY',
    });
    expect((await backfillDisplayReferences(db, 1)).every((r) => r.filled === 0)).toBe(true);

    const orderRef = await sql<{
      display_reference: string;
    }>`select display_reference from orders.orders where id=${order.rows[0]!.id}`.execute(db);
    const shortOrder = orderRef.rows[0]!.display_reference;

    await sql`update orders.order_customer_snapshots set email='synthetic@example.test' where order_id=${order.rows[0]!.id}`.execute(
      db,
    );
    const event = await sql<{
      id: string;
    }>`insert into platform.outbox_events(organization_id,event_type,event_version,aggregate_type,aggregate_id,payload,occurred_at) values(${org.id},'orders.order.placed',1,'orders.order',${order.rows[0]!.id},${JSON.stringify({ orderId: order.rows[0]!.id })}::jsonb,now()) returning id::text`.execute(
      db,
    );
    await createNotificationFromOutbox(db, Number(event.rows[0]!.id), {
      storefrontBaseUrl: 'https://example.test',
      supportEmail: 'support@example.test',
    });
    const email = await sql<{
      rendered_body: string;
    }>`select rendered_body from notifications.notifications where organization_id=${org.id} and source_id=${order.rows[0]!.id} and channel='EMAIL' limit 1`.execute(
      db,
    );
    expect(email.rows[0]?.rendered_body).toContain(shortOrder);
    const preview = await previewOrderEmail(db, {
      organizationId: org.id,
      orderId: shortOrder.toLowerCase().replace('-', ''),
      notificationType: 'ORDER_PLACED',
      options: { storefrontBaseUrl: 'https://example.test', supportEmail: 'support@example.test' },
    });
    expect(JSON.stringify(preview)).toContain(shortOrder);
    const sms = await previewOrderSms(db, {
      organizationId: org.id,
      orderId: shortOrder.toLowerCase().replace('-', ''),
      notificationType: 'ORDER_PLACED',
      storefrontBaseUrl: 'https://example.test',
    });
    expect(sms.renderedText).toContain(shortOrder);

    const shortTracking = await getOrderPublicTracking(db, {
      organizationId: org.id,
      orderNumber: shortOrder.toLowerCase().replace('-', ''),
      phone: '01712345678',
    });
    expect(shortTracking.orderNumber).toBe('LEGACY-TRACK-001');
    expect(shortTracking.displayReference).toBe(shortOrder);
    const oldTracking = await getOrderPublicTracking(db, {
      organizationId: org.id,
      orderNumber: 'LEGACY-TRACK-001',
      phone: '01712345678',
    });
    expect(oldTracking.orderNumber).toBe('LEGACY-TRACK-001');
    expect(await listCustomerOrders(db, org.id, old.rows[0]!.id)).toContainEqual(
      expect.objectContaining({
        id: order.rows[0]!.id,
        orderNumber: 'LEGACY-TRACK-001',
        displayReference: shortOrder,
      }),
    );
    await expect(
      getOrderPublicTracking(db, {
        organizationId: org.id,
        orderNumber: shortOrder,
        phone: '01812345678',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const returned = await sql<{
      id: string;
    }>`insert into returns.return_cases(organization_id,return_number,case_type,order_id,customer_id,reason_code) values(${org.id},'RET-LEGACY','CUSTOMER_RETURN',${order.rows[0]!.id},${old.rows[0]!.id},'OTHER') returning id`.execute(
      db,
    );
    const returnPage = await listReturnCasePage(db, org.id, {
      search: shortOrder.toLowerCase().replace('-', ''),
    });
    expect(returnPage.items).toContainEqual(
      expect.objectContaining({
        id: returned.rows[0]!.id,
        order_number: 'LEGACY-TRACK-001',
        order_display_reference: shortOrder,
      }),
    );
    expect(returnPage.pagination.totalItems).toBe(1);
    expect(
      await getReturnCase(db, { organizationId: org.id, returnCaseId: returned.rows[0]!.id }),
    ).toMatchObject({ order_display_reference: shortOrder, order_number: 'LEGACY-TRACK-001' });
    const productRef = (
      await sql<{
        display_reference: string;
      }>`select display_reference from catalog.products where id=${product.rows[0]!.id}`.execute(db)
    ).rows[0]!.display_reference;
    const paymentRef = (
      await sql<{
        display_reference: string;
      }>`select display_reference from payments.payments where id=${payment.rows[0]!.id}`.execute(
        db,
      )
    ).rows[0]!.display_reference;
    const refundRef = (
      await sql<{
        display_reference: string;
      }>`select display_reference from payments.refunds where id=${refund.rows[0]!.id}`.execute(db)
    ).rows[0]!.display_reference;
    expect(productRef).toMatch(/^PRD-/);
    expect(
      (
        await listCatalogProductWorkItems(db, {
          organizationId: org.id,
          query: productRef.toLowerCase().replace('-', ''),
        })
      ).items,
    ).toContainEqual(
      expect.objectContaining({ id: product.rows[0]!.id, displayReference: productRef }),
    );
    expect(
      (await getCatalogProductWorkspace(db, org.id, product.rows[0]!.id))?.displayReference,
    ).toBe(productRef);
    expect(paymentRef).toMatch(/^PAY-/);
    expect(refundRef).toMatch(/^RFD-/);
    expect(
      await globalSearch(db, org.id, refundRef.toLowerCase().replace('-', ''), ['refunds.view']),
    ).toContainEqual(
      expect.objectContaining({
        kind: 'Refund',
        label: refundRef,
        href: `/payments?tab=refunds&refundId=${refund.rows[0]!.id}`,
      }),
    );
    expect(await globalSearch(db, org.id, refundRef, ['payments.view'])).toEqual([]);
    const payments = await listPayments(db, org.id, {
      query: paymentRef.toLowerCase().replace('-', ''),
    });
    expect(payments.items).toContainEqual(
      expect.objectContaining({ paymentNumber: 'PAY-LEGACY', displayReference: paymentRef }),
    );
    expect(payments.pagination.totalItems).toBe(1);
    const refunds = await listRefunds(db, org.id, {
      query: refundRef.toLowerCase().replace('-', ''),
    });
    expect(refunds.items).toContainEqual(
      expect.objectContaining({ refundNumber: 'RFD-LEGACY', displayReference: refundRef }),
    );
    expect(refunds.pagination.totalItems).toBe(1);
    expect(
      (
        await listCustomers(db, org.id, {
          q: existing.rows[0]!.display_reference.toLowerCase().replace('-', ''),
        })
      ).data,
    ).toContainEqual(
      expect.objectContaining({
        customerNumber: 'CUS-LEGACY',
        displayReference: existing.rows[0]!.display_reference,
      }),
    );
    expect((await getCustomerDetail(db, org.id, old.rows[0]!.id)).displayReference).toBe(
      existing.rows[0]!.display_reference,
    );

    const actorEmail = `${crypto.randomUUID()}@example.test`;
    const actor = await sql<{
      id: string;
    }>`insert into iam.users(name,email,email_normalized) values('Export test',${actorEmail},${actorEmail}) returning id`.execute(
      db,
    );
    const exportedOrders = await createExport(db, {
      organizationId: org.id,
      actorId: actor.rows[0]!.id,
      exportType: 'ORDERS',
    });
    expect(exportedOrders.rows).toContainEqual(
      expect.objectContaining({
        display_reference: shortOrder,
        order_number: 'LEGACY-TRACK-001',
        order_id: order.rows[0]!.id,
      }),
    );
    const exportedCustomers = await createExport(db, {
      organizationId: org.id,
      actorId: actor.rows[0]!.id,
      exportType: 'CUSTOMERS',
    });
    expect(exportedCustomers.rows).toContainEqual(
      expect.objectContaining({
        display_reference: existing.rows[0]!.display_reference,
        customer_number: 'CUS-LEGACY',
        customer_id: old.rows[0]!.id,
      }),
    );
    const reference = existing.rows[0]!.display_reference;
    expect(
      await globalSearch(db, org.id, reference.toLowerCase().replace('-', ''), ['customers.view']),
    ).toContainEqual(expect.objectContaining({ kind: 'Customer', label: reference }));
    expect(await globalSearch(db, org.id, 'CUS-LEGACY', ['customers.view'])).toContainEqual(
      expect.objectContaining({ kind: 'Customer', label: reference }),
    );
    expect(await globalSearch(db, org.id, reference, [])).toEqual([]);
    const foreign = await createOrganization(db, {
      code: `reference-${crypto.randomUUID()}`,
      displayName: 'Other tenant',
      timezone: 'Asia/Dhaka',
      defaultLocale: 'en',
      defaultCurrency: 'BDT',
    });
    expect(await globalSearch(db, foreign.id, reference, ['customers.view'])).toEqual([]);

    await expect(
      db.transaction().execute(async (tx) => {
        await sql`insert into platform.display_reference_reservations(organization_id,entity_type,entity_id,reference) values(${org.id},'CUS',${crypto.randomUUID()},'CUS-BCDFGHJ')`.execute(
          tx,
        );
        await sql`create or replace function platform.generate_display_reference(prefix text) returns text language plpgsql volatile as $test$
        declare n integer := coalesce(nullif(current_setting('test.reference_attempt',true),''),'0')::integer + 1;
        begin
          perform set_config('test.reference_attempt',n::text,true);
          if n=1 then return prefix || '-BCDFGHJ'; end if;
          return prefix || '-BCDFGHK';
        end $test$`.execute(tx);
        const retry = await sql<{
          display_reference: string;
        }>`insert into customers.customers(organization_id,customer_number,display_name) values(${org.id},'COLLISION-TEST','Collision') returning display_reference`.execute(
          tx,
        );
        expect(retry.rows[0]!.display_reference).toBe('CUS-BCDFGHK');
        throw new Error('rollback collision fixture');
      }),
    ).rejects.toThrow('rollback collision fixture');

    await expect(
      db.transaction().execute(async (tx) => {
        await sql`insert into platform.display_reference_reservations(organization_id,entity_type,entity_id,reference) values(${org.id},'CUS',${crypto.randomUUID()},'CUS-BCDFGHJ')`.execute(
          tx,
        );
        await sql`create or replace function platform.generate_display_reference(prefix text) returns text language sql volatile as $test$ select prefix || '-BCDFGHJ' $test$`.execute(
          tx,
        );
        await sql`insert into customers.customers(organization_id,customer_number,display_name) values(${org.id},'COLLISION-EXHAUSTED','Collision')`.execute(
          tx,
        );
      }),
    ).rejects.toMatchObject({
      code: '23505',
      message: expect.stringContaining('allocation exhausted'),
    });
    expect(
      (
        await sql<{
          n: string;
        }>`select count(*)::text n from customers.customers where organization_id=${org.id} and customer_number='COLLISION-EXHAUSTED'`.execute(
          db,
        )
      ).rows[0]!.n,
    ).toBe('0');
    const inserted = await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        sql<{
          display_reference: string;
        }>`insert into customers.customers(organization_id,customer_number,display_name) values(${org.id},${`CONCURRENT-${i}`},'Synthetic') returning display_reference`.execute(
          db,
        ),
      ),
    );
    expect(new Set(inserted.map((r) => r.rows[0]!.display_reference)).size).toBe(30);
    await expect(
      sql`update customers.customers set display_reference='CUS-BCDFGHJ' where id=${old.rows[0]!.id}`.execute(
        db,
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      sql`insert into platform.display_reference_reservations(organization_id,entity_type,entity_id,reference) values(${org.id},'CUS',${crypto.randomUUID()},${existing.rows[0]!.display_reference})`.execute(
        db,
      ),
    ).rejects.toMatchObject({ code: '23505' });
  }, 120000);
});
