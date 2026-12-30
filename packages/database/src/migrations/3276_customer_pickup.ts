import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';

/**
 * Adds internal-only Customer Pickup support (Storefront visibility remains false)
 * while reusing Fulfillment, Delivery, Payments, Finance, and Costing boundaries.
 */
export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    alter table delivery.delivery_methods
      drop constraint if exists delivery_methods_code_check;
    alter table delivery.delivery_methods
      add constraint delivery_methods_code_check
        check (code in ('HOME_DELIVERY', 'CUSTOMER_PICKUP'));

    alter table delivery.delivery_methods
      drop constraint if exists delivery_methods_method_type_check;
    alter table delivery.delivery_methods
      add constraint delivery_methods_method_type_check
        check (method_type in ('HOME_DELIVERY', 'CUSTOMER_PICKUP'));

    insert into delivery.delivery_methods (
      organization_id, code, name, method_type, status, customer_visibility, configuration
    )
    select id, 'CUSTOMER_PICKUP', 'Customer pickup', 'CUSTOMER_PICKUP', 'ACTIVE', false, '{}'::jsonb
    from platform.organizations
    on conflict (organization_id, code) do nothing;

    alter table orders.orders
      add column if not exists delivery_method_code text not null default 'HOME_DELIVERY'
        check (delivery_method_code in ('HOME_DELIVERY', 'CUSTOMER_PICKUP')),
      add column if not exists pickup_location_id uuid references warehouse.locations(id),
      add column if not exists pickup_address_override text,
      add column if not exists pickup_instructions text,
      add column if not exists pickup_recipient_name text,
      add column if not exists pickup_recipient_phone text;

    do $$
    begin
      if not exists (
        select 1 from pg_constraint where conname = 'orders_pickup_location_consistency_check'
      ) then
        alter table orders.orders
          add constraint orders_pickup_location_consistency_check
            check (
              (delivery_method_code = 'HOME_DELIVERY' and pickup_location_id is null)
              or (delivery_method_code = 'CUSTOMER_PICKUP' and pickup_location_id is not null)
            );
      end if;
      if not exists (
        select 1 from pg_constraint where conname = 'orders_pickup_location_tenant_fk'
      ) then
        alter table orders.orders
          add constraint orders_pickup_location_tenant_fk
            foreign key (organization_id, pickup_location_id)
            references warehouse.locations(organization_id, id);
      end if;
    end $$;

    create index if not exists orders_orders_delivery_method
      on orders.orders (organization_id, delivery_method_code, created_at desc, id desc);

    create table if not exists orders.order_delivery_method_changes (
      id uuid primary key default uuidv7(),
      organization_id uuid not null references platform.organizations(id),
      order_id uuid not null references orders.orders(id),
      from_method text not null check (from_method in ('HOME_DELIVERY', 'CUSTOMER_PICKUP')),
      to_method text not null check (to_method in ('HOME_DELIVERY', 'CUSTOMER_PICKUP')),
      previous_delivery_amount numeric(20,4) not null check (previous_delivery_amount >= 0),
      next_delivery_amount numeric(20,4) not null check (next_delivery_amount >= 0),
      payment_handling text not null default 'NONE'
        check (payment_handling in ('NONE', 'INTENT_REVISED', 'REFUND_DELIVERY_FEE', 'KEEP_CHARGED')),
      refund_id uuid references payments.refunds(id),
      pickup_location_id uuid references warehouse.locations(id),
      reason text not null check (length(trim(reason)) > 0),
      created_by_actor_id uuid,
      created_at timestamptz not null default now(),
      foreign key (organization_id, order_id) references orders.orders(organization_id, id)
    );
    create index if not exists order_delivery_method_changes_order
      on orders.order_delivery_method_changes (organization_id, order_id, created_at desc);

    alter table delivery.deliveries
      drop constraint if exists deliveries_operational_status_check;
    alter table delivery.deliveries
      add constraint deliveries_operational_status_check
        check (operational_status in (
          'READY', 'READY_FOR_PICKUP', 'BOOKING', 'BOOKED', 'HANDED_OVER', 'IN_TRANSIT',
          'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED', 'CANCELLED',
          'RTO_INITIATED', 'RETURNING', 'RETURNED_TO_ORIGIN', 'LOST', 'DAMAGED'
        ));

    alter table delivery.deliveries
      add column if not exists pickup_ready_at timestamptz,
      add column if not exists pickup_collected_by_name text,
      add column if not exists pickup_collected_by_phone text,
      add column if not exists pickup_handover_note text;
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error(
    'Customer pickup orders and delivery-method history have no automatic down migration.',
  );
}
