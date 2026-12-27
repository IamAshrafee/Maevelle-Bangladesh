import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { Migrator } from 'kysely/migration';
import { sql } from 'kysely';
import { isolatedCartDatabase } from './testing/cart-fixture.js';
import { migrationProvider } from './migrations/index.js';
import { createOrganization } from './platform.js';
import { backfillDisplayReferences } from './display-reference-backfill.js';
import { globalSearch } from './admin-operations.js';
import { getOrderPublicTracking } from './orders/queries.js';

let isolation: Awaited<ReturnType<typeof isolatedCartDatabase>>;
describe('display reference upgrade', () => {
  beforeAll(async () => {
    isolation = await isolatedCartDatabase();
  }, 60000);
  afterAll(async () => {
    if (isolation) await isolation.close();
  });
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
    const after = await migrator.migrateToLatest();
    if (after.error) throw after.error;
    const result = await backfillDisplayReferences(db, 1);
    expect(result.find((r) => r.entity === 'customer')).toMatchObject({
      filled: 1,
      remaining: false,
    });
    const existing = await sql<{
      display_reference: string;
      customer_number: string;
    }>`select display_reference,customer_number from customers.customers where id=${old.rows[0]!.id}`.execute(
      db,
    );
    expect(existing.rows[0]).toEqual({
      display_reference: expect.stringMatching(/^CUS-[BCDFGHJKMNPQRTVWXY346789]{12}$/),
      customer_number: 'CUS-LEGACY',
    });
    expect((await backfillDisplayReferences(db, 1)).every((r) => r.filled === 0)).toBe(true);

    const orderRef = await sql<{
      display_reference: string;
    }>`select display_reference from orders.orders where id=${order.rows[0]!.id}`.execute(db);
    const shortOrder = orderRef.rows[0]!.display_reference;
    const shortTracking = await getOrderPublicTracking(db, {
      organizationId: org.id,
      orderNumber: shortOrder.toLowerCase().replace('-', ''),
      phone: '01712345678',
    });
    expect(shortTracking.orderNumber).toBe('LEGACY-TRACK-001');
    const oldTracking = await getOrderPublicTracking(db, {
      organizationId: org.id,
      orderNumber: 'LEGACY-TRACK-001',
      phone: '01712345678',
    });
    expect(oldTracking.orderNumber).toBe('LEGACY-TRACK-001');
    await expect(
      getOrderPublicTracking(db, {
        organizationId: org.id,
        orderNumber: shortOrder,
        phone: '01812345678',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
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
      sql`update customers.customers set display_reference='CUS-BCDFGHJKMNPQ' where id=${old.rows[0]!.id}`.execute(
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
