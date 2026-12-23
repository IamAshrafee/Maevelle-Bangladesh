import { sql, type Kysely } from 'kysely';
import { checkoutDeliveryAreas } from '@maevelle/contracts';
import type { DatabaseSchema } from '../index.js';
import {
  appendAuditEvent,
  isOperationalControlEnabled,
  setOperationalControl,
} from '../platform.js';

export async function changeCheckoutOrderPause(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    membershipId: string;
    actorId: string;
    reason: string;
    requestId: string;
    paused: boolean;
  },
): Promise<boolean> {
  return db.transaction().execute(async (tx) => {
    // Recheck and hold the Owner membership through the control change.
    const owner = await sql`select id from iam.organization_memberships
      where id = ${input.membershipId} and organization_id = ${input.organizationId}
        and user_id = ${input.actorId} and status = 'ACTIVE' and membership_type = 'OWNER'
      for share`.execute(tx);
    if (!owner.rows.length) return false;

    // Serialize changes without taking a write lock across other organizations.
    await sql`select pg_advisory_xact_lock(hashtextextended(${`checkout-pause:${input.organizationId}`}, 0))`.execute(
      tx,
    );
    const enabled = await isOperationalControlEnabled(tx, input.organizationId, 'checkout_enabled');
    const nextEnabled = !input.paused;
    if (enabled === nextEnabled) return true;

    await setOperationalControl(tx, {
      organizationId: input.organizationId,
      key: 'checkout_enabled',
      type: 'KILL_SWITCH',
      enabled: nextEnabled,
      actorId: input.actorId,
      reason: input.reason,
    });
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      membershipId: input.membershipId,
      actorType: 'USER',
      actorId: input.actorId,
      requestId: input.requestId,
      reason: input.reason,
      action: input.paused ? 'checkout.orders.paused' : 'checkout.orders.resumed',
      targetType: 'platform.operational_control',
      beforeDiff: { enabled },
      afterDiff: { enabled: nextEnabled },
      metadata: { controlKey: 'checkout_enabled' },
    });
    return true;
  });
}

/** Idempotently creates or activates the storefront HOME_DELIVERY method with Owner audit. */
export async function enableHomeDeliveryMethod(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    membershipId: string;
    actorId: string;
    requestId: string;
  },
): Promise<boolean> {
  return db.transaction().execute(async (tx) => {
    const owner = await sql`select id from iam.organization_memberships
      where id = ${input.membershipId} and organization_id = ${input.organizationId}
        and user_id = ${input.actorId} and status = 'ACTIVE' and membership_type = 'OWNER'
      for share`.execute(tx);
    if (!owner.rows.length) return false;

    await sql`select pg_advisory_xact_lock(hashtextextended(${`home-delivery:${input.organizationId}`}, 0))`.execute(
      tx,
    );

    const existing = await sql<{ id: string; status: string; customer_visibility: boolean }>`
      select id, status, customer_visibility
      from delivery.delivery_methods
      where organization_id = ${input.organizationId} and code = 'HOME_DELIVERY'
      limit 1
    `.execute(tx);

    const row = existing.rows[0];
    if (row && row.status === 'ACTIVE' && row.customer_visibility) {
      return true;
    }

    if (row) {
      await sql`
        update delivery.delivery_methods
        set status = 'ACTIVE', customer_visibility = true, updated_at = now(), version = version + 1
        where id = ${row.id} and organization_id = ${input.organizationId}
      `.execute(tx);
    } else {
      await sql`
        insert into delivery.delivery_methods (
          organization_id, code, name, method_type, status, customer_visibility
        ) values (
          ${input.organizationId}, 'HOME_DELIVERY', 'Home Delivery', 'HOME_DELIVERY', 'ACTIVE', true
        )
      `.execute(tx);
    }

    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      membershipId: input.membershipId,
      actorType: 'USER',
      actorId: input.actorId,
      requestId: input.requestId,
      reason: 'Enabled HOME_DELIVERY for storefront checkout',
      action: 'checkout.home_delivery.enabled',
      targetType: 'delivery.delivery_methods',
      beforeDiff: row ? { status: row.status, customerVisibility: row.customer_visibility } : null,
      afterDiff: { status: 'ACTIVE', customerVisibility: true },
      metadata: { code: 'HOME_DELIVERY' },
    });
    return true;
  });
}

export interface CheckoutReadinessSnapshot {
  readonly homeDeliveryStatus: 'ACTIVE' | 'HIDDEN' | 'DISABLED' | 'MISSING';
  readonly areas: readonly {
    readonly area: 'dhaka' | 'nationwide';
    readonly label: string;
    readonly rule?: {
      readonly id: string;
      readonly name: string;
      readonly flatAmount: string;
      readonly currencyCode: string;
      readonly version: string;
      readonly checkoutServiceability: string;
    };
  }[];
}

/** Reads HOME_DELIVERY and top-priority active delivery pricing rules for diagnostics. */
export async function readCheckoutReadinessSnapshot(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
): Promise<CheckoutReadinessSnapshot> {
  const dmRes = await sql<{ status: string; customer_visibility: boolean }>`
    select status, customer_visibility
    from delivery.delivery_methods
    where organization_id = ${organizationId} and code = 'HOME_DELIVERY'
    limit 1
  `.execute(db);

  const dmRow = dmRes.rows[0];
  const homeDeliveryStatus: CheckoutReadinessSnapshot['homeDeliveryStatus'] = !dmRow
    ? 'MISSING'
    : dmRow.status !== 'ACTIVE'
      ? 'DISABLED'
      : !dmRow.customer_visibility
        ? 'HIDDEN'
        : 'ACTIVE';

  const areas: CheckoutReadinessSnapshot['areas'][number][] = [];
  for (const area of ['dhaka', 'nationwide'] as const) {
    const meta = checkoutDeliveryAreas[area];
    const scope =
      area === 'dhaka'
        ? sql`geography_node_id = ${meta.id}::uuid`
        : sql`geography_node_id is null`;
    const winning = await sql<{
      id: string;
      name: string;
      flat_amount: string;
      currency_code: string;
      version: string;
      checkout_serviceability: string;
    }>`
      select id, name, flat_amount::text, currency_code, version::text, checkout_serviceability
      from orders.delivery_pricing_rules
      where organization_id = ${organizationId}
        and status = 'ACTIVE'
        and country_code = 'BD'
        and currency_code = 'BDT'
        and ${scope}
      order by priority desc, id
      limit 1
    `.execute(db);
    const top = winning.rows[0];
    areas.push({
      area,
      label: meta.label,
      ...(top
        ? {
            rule: {
              id: top.id,
              name: top.name,
              flatAmount: top.flat_amount,
              currencyCode: top.currency_code,
              version: top.version,
              checkoutServiceability: top.checkout_serviceability,
            },
          }
        : {}),
    });
  }

  return { homeDeliveryStatus, areas };
}
