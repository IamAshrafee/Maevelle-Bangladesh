import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

/**
 * Add Track 2 support for:
 * 1. Separate address-book roles (`PERSONAL` vs `RECIPIENT`) so gift addresses
 *    never become a shopper's default personal shipping address.
 * 2. Checkout draft gifting & optional separate billing snapshot fields.
 * 3. Order-level gift flags (`is_gift`, `gift_message`, `hide_prices_on_parcel`).
 *
 * All columns are nullable or carry safe backward-compatible defaults.
 */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    alter table customers.customer_addresses
      add column if not exists recipient_kind text not null default 'PERSONAL'
        check (recipient_kind in ('PERSONAL', 'RECIPIENT'));

    do $$
    begin
      if not exists (
        select 1 from pg_constraint
        where conname = 'customer_addresses_recipient_not_default_chk'
          and conrelid = 'customers.customer_addresses'::regclass
      ) then
        alter table customers.customer_addresses
          add constraint customer_addresses_recipient_not_default_chk
          check (recipient_kind <> 'RECIPIENT' or is_default = false);
      end if;
    end $$;

    alter table orders.checkout_draft_delivery
      add column if not exists is_gift boolean not null default false,
      add column if not exists gift_message text
        check (gift_message is null or length(gift_message) <= 300),
      add column if not exists hide_prices_on_parcel boolean not null default false,
      add column if not exists billing_same_as_delivery boolean not null default true,
      add column if not exists billing_recipient_name text
        check (billing_recipient_name is null or length(billing_recipient_name) <= 120),
      add column if not exists billing_mobile text
        check (billing_mobile is null or length(billing_mobile) <= 40),
      add column if not exists billing_geography_node_id uuid references geography.nodes(id),
      add column if not exists billing_address_line_1 text
        check (billing_address_line_1 is null or length(billing_address_line_1) <= 500),
      add column if not exists billing_address_line_2 text
        check (billing_address_line_2 is null or length(billing_address_line_2) <= 300);

    alter table orders.orders
      add column if not exists is_gift boolean not null default false,
      add column if not exists gift_message text
        check (gift_message is null or length(gift_message) <= 300),
      add column if not exists hide_prices_on_parcel boolean not null default false;
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Checkout gifting and billing columns require forward repair.');
}
