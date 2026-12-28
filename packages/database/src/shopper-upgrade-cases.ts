import assert from 'node:assert/strict';
import { sql } from 'kysely';
import type { UpgradeCase } from './upgrade-cases.js';

const fixtureEmail = 'shopper-upgrade@example.test';
const accountNumber = 'SHOPPER-UPGRADE';

export const shopperUpgradeCases = {
  '3249_shopper_authentication': {
    async before(db) {
      await sql`insert into iam.users(name,email,email_normalized)
        values('Existing staff',${fixtureEmail},${fixtureEmail})`.execute(db);
    },
    async after(db, organizationId) {
      const staff = await sql<{ name: string }>`select name from iam.staff_login_users
        where email_normalized=${fixtureEmail}`.execute(db);
      assert.equal(staff.rows[0]?.name, 'Existing staff');

      const shopper = await sql<{ id: string }>`insert into iam.shopper_login_users
        (name,email,email_normalized,shopper_organization_id,email_verified)
        values('Existing shopper',${fixtureEmail},${fixtureEmail},${organizationId},true) returning id`.execute(
        db,
      );
      const id = shopper.rows[0]!.id;
      await sql`insert into iam.shopper_auth_accounts(account_id,provider_id,user_id,password)
        values(${id},'credential',${id},'synthetic-old-hash')`.execute(db);
      const customer = await sql<{ id: string }>`insert into customers.customers
        (organization_id,customer_number,display_name) values(${organizationId},${accountNumber},'Existing account')
        returning id`.execute(db);
      await sql`insert into customers.customer_accounts (organization_id,customer_id,user_id,link_type)
        values(${organizationId},${customer.rows[0]!.id},${id},'VERIFIED_EMAIL')`.execute(db);
      const replacementHash = 'synthetic-updated-hash';
      await sql`update iam.shopper_auth_accounts set password=${replacementHash} where user_id=${id}`.execute(
        db,
      );
      const generation = await sql<{
        shopper_session_version: number;
      }>`select shopper_session_version
        from iam.shopper_login_users where id=${id}`.execute(db);
      assert.equal(generation.rows[0]?.shopper_session_version, 2);
    },
  },
  '3250_shopper_profile_security': {
    async before(db) {
      const existing = await sql<{
        present: boolean;
      }>`select to_regclass('iam.shopper_email_changes') is not null present`.execute(db);
      assert.equal(existing.rows[0]?.present, false);
    },
    async after(db, organizationId) {
      const preserved = await sql<{
        id: string;
        name: string;
        mobile: string | null;
        generation: number;
      }>`
        select account.id, shopper.name, account.shopper_contact_mobile mobile, shopper.shopper_session_version generation
        from customers.customer_accounts account join iam.shopper_login_users shopper on shopper.id=account.user_id
        where account.organization_id=${organizationId} and shopper.email_normalized=${fixtureEmail}
      `.execute(db);
      const existing = preserved.rows[0];
      assert.ok(existing);
      assert.deepEqual(
        { name: existing.name, mobile: existing.mobile, generation: existing.generation },
        { name: 'Existing shopper', mobile: null, generation: 2 },
      );
      await assert.rejects(
        sql`update customers.customer_accounts set shopper_contact_mobile='12345'
        where id=${existing.id}`.execute(db),
        { code: '23514' },
      );
      await sql`update customers.customer_accounts set shopper_contact_mobile='+8801712345678'
        where id=${existing.id}`.execute(db);
      const policies = await sql<{ count: number }>`select count(*)::int count
        from notifications.notification_channel_policies
        where notification_type in ('SHOPPER_EMAIL_CHANGE_VERIFICATION','SHOPPER_EMAIL_CHANGED_NOTICE')
          and channel='EMAIL' and enabled and automatic_enabled and not manual_allowed`.execute(db);
      assert.equal(policies.rows[0]?.count, 2);
    },
  },
  '3251_shopper_support': {
    async before(db) {
      const existing = await sql<{
        present: boolean;
      }>`select to_regclass('customers.shopper_support_cases') is not null present`.execute(db);
      assert.equal(existing.rows[0]?.present, false);
    },
    async after(db, organizationId) {
      const existing = await sql<{ lastSignIn: Date | null; mobile: string }>`
        select shopper.shopper_last_sign_in_at "lastSignIn",account.shopper_contact_mobile mobile
        from iam.users shopper join customers.customer_accounts account on account.user_id=shopper.id
        where shopper.auth_realm='SHOPPER' and shopper.shopper_organization_id=${organizationId}::uuid and shopper.email_normalized=${fixtureEmail}`.execute(
        db,
      );
      assert.deepEqual(existing.rows[0], { lastSignIn: null, mobile: '+8801712345678' });
      const permissions = await sql<{
        count: number;
      }>`select count(*)::int count from iam.capability_definitions where capability_code like 'customers.shopper.%'`.execute(
        db,
      );
      assert.equal(permissions.rows[0]?.count, 3);
    },
  },
} satisfies Record<string, UpgradeCase>;
