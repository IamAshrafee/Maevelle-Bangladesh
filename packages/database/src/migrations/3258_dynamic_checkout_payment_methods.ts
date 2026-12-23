import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

/**
 * Move per-delivery-rule payment method eligibility into PostgreSQL so solo
 * operators can manage COD, bKash, and Nagad per delivery zone and rotate
 * approved receiving wallets without editing environment JSON or restarting API.
 */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    alter table orders.delivery_pricing_rules
      add column if not exists allowed_payment_methods text[] not null
        default array['COD', 'BKASH_MANUAL', 'NAGAD_MANUAL']::text[];

    alter table orders.delivery_pricing_rules
      drop constraint if exists delivery_pricing_rules_allowed_payment_methods_check;

    alter table orders.delivery_pricing_rules
      add constraint delivery_pricing_rules_allowed_payment_methods_check
        check (
          cardinality(allowed_payment_methods) >= 1
          and allowed_payment_methods <@ array['COD', 'BKASH_MANUAL', 'NAGAD_MANUAL']::text[]
        );
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Delivery pricing payment-method rules require forward repair.');
}
