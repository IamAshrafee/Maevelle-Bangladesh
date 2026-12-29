import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

/**
 * Adds self-service shopper return/exchange metadata directly onto returns.return_cases
 * and returns.return_lines so customer requests enter the existing Admin AWAITING_AUTH queue.
 */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    alter table returns.return_cases
      add column if not exists origin_channel text not null default 'ADMIN',
      add column if not exists preferred_resolution text not null default 'REFUND',
      add column if not exists customer_note text null;

    alter table returns.return_cases
      drop constraint if exists return_cases_origin_channel_chk,
      add constraint return_cases_origin_channel_chk
        check (origin_channel in ('ADMIN', 'STOREFRONT_ACCOUNT')),
      drop constraint if exists return_cases_preferred_resolution_chk,
      add constraint return_cases_preferred_resolution_chk
        check (preferred_resolution in ('EXCHANGE', 'REFUND', 'STORE_CREDIT')),
      drop constraint if exists return_cases_customer_note_len_chk,
      add constraint return_cases_customer_note_len_chk
        check (customer_note is null or length(customer_note) <= 1000);

    alter table returns.return_lines
      add column if not exists requested_variant_id uuid null,
      add column if not exists requested_variant_label text null;

    alter table returns.return_lines
      drop constraint if exists return_lines_requested_variant_fk,
      add constraint return_lines_requested_variant_fk
        foreign key (organization_id, requested_variant_id)
        references catalog.product_variants(organization_id, id);

    create index if not exists return_cases_org_order
      on returns.return_cases (organization_id, order_id, created_at, id);

    insert into notifications.notification_policies (
      notification_type, delivery_requirement, category, default_priority, contains_sensitive_data
    ) values (
      'RETURN_REQUEST_SUBMITTED', 'REQUIRED_OPERATIONAL', 'TRANSACTIONAL', 'NORMAL', false
    ) on conflict (notification_type) do nothing;

    insert into notifications.notification_channel_policies (
      notification_type, channel, enabled, automatic_enabled, manual_allowed, template_key
    ) values
      ('RETURN_REQUEST_SUBMITTED', 'IN_APP', true, true, false, null),
      ('RETURN_REQUEST_SUBMITTED', 'EMAIL', true, true, true, 'return-request-submitted')
    on conflict (notification_type, channel) do nothing;
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Return request metadata migration is forward-only.');
}
