import { sql, type Kysely, type Transaction } from 'kysely';

import type { DatabaseSchema } from './index.js';
import { appendAuditEvent, claimIdempotencyRecord, IdempotencyKeyReuseError } from './platform.js';
import {
  dispatchFulfillmentInTransaction,
  FulfillmentDomainError,
} from './fulfillment.js';
import { recognizeCogsForDeliveredFulfillmentInTransaction } from './costing.js';
import {
  getOrderPaymentSummary,
  PaymentDomainError,
  recordCodCollectionInTransaction,
} from './payments.js';
import { FinanceDomainError, postPaymentToFinancialAccountInTransaction } from './finance.js';
import { recalculateCustomerLifecycleInTransaction } from './customers.js';
import { formatWarehouseLocationAddress, normalizeBanglaDigits, normalizeManualOrderPhone } from './orders/manual-queries.js';
import { DeliveryDomainError, getDelivery, type DeliveryView } from './delivery.js';

function newNumber(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

export interface MarkPickupReadyInput {
  readonly organizationId: string;
  readonly actorId: string;
  readonly orderId: string;
  readonly idempotencyKey: string;
}

export interface HandOverCustomerPickupInput {
  readonly organizationId: string;
  readonly actorId: string;
  readonly orderId: string;
  readonly expectedOrderVersion?: number | undefined;
  readonly collectedByName?: string | undefined;
  readonly collectedByPhone?: string | undefined;
  readonly note?: string | undefined;
  readonly collectPaymentNow?: boolean | undefined;
  readonly collectedAmount?: string | undefined;
  readonly paymentReference?: string | undefined;
  readonly financialAccountId?: string | undefined;
  readonly idempotencyKey: string;
}

export interface PickupHandoverResult {
  readonly delivery: DeliveryView;
  readonly orderId: string;
  readonly paymentId: string | null;
  readonly financeTransactionId: string | null;
}

async function ensurePickupMethodId(
  tx: Transaction<DatabaseSchema>,
  organizationId: string,
): Promise<string> {
  await sql`
    insert into delivery.delivery_methods (organization_id, code, name, method_type, status, customer_visibility)
    values (${organizationId}, 'CUSTOMER_PICKUP', 'Customer pickup', 'CUSTOMER_PICKUP', 'ACTIVE', false)
    on conflict (organization_id, code) do nothing
  `.execute(tx);
  const method = (
    await sql<{ id: string }>`
      select id from delivery.delivery_methods
      where organization_id = ${organizationId} and code = 'CUSTOMER_PICKUP' and status = 'ACTIVE'
      limit 1
    `.execute(tx)
  ).rows[0];
  if (!method) {
    throw new DeliveryDomainError(
      'CONFLICT',
      'Customer pickup delivery method is not enabled for this organization.',
    );
  }
  return method.id;
}

/**
 * Ensures an open fulfillment exists for all remaining active reserved order lines
 * and advances it to PACKED so walk-in customers never wait for multi-screen prep.
 */
async function ensurePackedFulfillmentForPickupInTransaction(
  tx: Transaction<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    orderId: string;
    pickupLocationId: string;
  },
): Promise<{ fulfillmentId: string; status: string }> {
  const existing = (
    await sql<{ id: string; status: string }>`
      select id, status from fulfillment.fulfillments
      where organization_id = ${input.organizationId}
        and order_id = ${input.orderId}
        and status not in ('DISPATCHED', 'CANCELLED')
      order by created_at asc, id asc
      limit 1
      for update
    `.execute(tx)
  ).rows[0];

  let fulfillmentId: string;
  let status: string;

  if (existing) {
    fulfillmentId = existing.id;
    status = existing.status;
  } else {
    const reservedLines = (
      await sql<{
        order_line_id: string;
        remaining_quantity: string;
        reservation_allocation_id: string;
        location_id: string;
      }>`
        select
          ol.id as order_line_id,
          (ol.quantity - coalesce((
            select sum(fl.quantity)
            from fulfillment.fulfillment_lines fl
            join fulfillment.fulfillments f on f.id = fl.fulfillment_id
            where fl.organization_id = ol.organization_id
              and fl.order_line_id = ol.id
              and f.status <> 'CANCELLED'
          ), 0))::text as remaining_quantity,
          alloc.id as reservation_allocation_id,
          alloc.location_id
        from orders.order_lines ol
        join orders.order_inventory_reservations bridge
          on bridge.organization_id = ol.organization_id and bridge.order_line_id = ol.id
        join inventory.inventory_reservation_allocations alloc
          on alloc.organization_id = bridge.organization_id and alloc.reservation_id = bridge.reservation_id
        where ol.organization_id = ${input.organizationId}
          and ol.order_id = ${input.orderId}
          and ol.line_status = 'ACTIVE'
        order by ol.id
        for update of ol, alloc
      `.execute(tx)
    ).rows.filter((row) => Number(row.remaining_quantity) > 0);

    if (!reservedLines.length) {
      throw new DeliveryDomainError(
        'CONFLICT',
        'No unfulfilled reserved order lines were found for this pickup order.',
      );
    }

    const fulfillmentLocationId = reservedLines[0]!.location_id;
    if (reservedLines.some((line) => line.location_id !== fulfillmentLocationId)) {
      throw new DeliveryDomainError(
        'CONFLICT',
        'Order lines are reserved across multiple locations; create separate fulfillments first.',
      );
    }

    const created = (
      await sql<{ id: string }>`
        insert into fulfillment.fulfillments (
          organization_id, fulfillment_number, order_id, location_id, status, created_by_actor_id
        ) values (
          ${input.organizationId}, ${newNumber('FUL')}, ${input.orderId}, ${fulfillmentLocationId}, 'DRAFT', ${input.actorId}
        ) returning id
      `.execute(tx)
    ).rows[0]!;
    fulfillmentId = created.id;
    status = 'DRAFT';

    for (const line of reservedLines) {
      const fl = (
        await sql<{ id: string }>`
          insert into fulfillment.fulfillment_lines (organization_id, fulfillment_id, order_line_id, quantity)
          values (${input.organizationId}, ${fulfillmentId}, ${line.order_line_id}, ${line.remaining_quantity}::numeric)
          returning id
        `.execute(tx)
      ).rows[0]!;
      await sql`
        insert into inventory.fulfillment_inventory_allocations (
          organization_id, fulfillment_line_id, reservation_allocation_id
        ) values (${input.organizationId}, ${fl.id}, ${line.reservation_allocation_id})
      `.execute(tx);
    }

    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'fulfillment.fulfillment.created',
      targetType: 'fulfillment.fulfillment',
      targetId: fulfillmentId,
      metadata: { orderId: input.orderId, source: 'CUSTOMER_PICKUP', locationId: fulfillmentLocationId },
    });
  }

  if (['DRAFT', 'READY', 'PICKING'].includes(status)) {
    await sql`
      update fulfillment.fulfillments
      set status = 'PACKED',
          ready_at = coalesce(ready_at, now()),
          picking_started_at = coalesce(picking_started_at, now()),
          packed_at = coalesce(packed_at, now()),
          version = version + 1,
          updated_at = now()
      where organization_id = ${input.organizationId} and id = ${fulfillmentId}
    `.execute(tx);
    status = 'PACKED';
  }

  return { fulfillmentId, status };
}

async function ensurePickupDeliveryInTransaction(
  tx: Transaction<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    orderId: string;
    fulfillmentId: string;
    paymentMethod: 'COD' | 'BKASH_MANUAL' | 'NAGAD_MANUAL';
    totalAmount: string;
    currencyCode: string;
    recipientName: string;
    recipientPhone: string;
    pickupAddress: string;
  },
): Promise<{ deliveryId: string; status: string; outcomeStatus: string }> {
  const existing = (
    await sql<{ id: string; operational_status: string; outcome_status: string }>`
      select id, operational_status, outcome_status
      from delivery.deliveries
      where organization_id = ${input.organizationId} and fulfillment_id = ${input.fulfillmentId}
      limit 1
      for update
    `.execute(tx)
  ).rows[0];
  if (existing) {
    return {
      deliveryId: existing.id,
      status: existing.operational_status,
      outcomeStatus: existing.outcome_status,
    };
  }

  const methodId = await ensurePickupMethodId(tx, input.organizationId);
  const paymentSummary =
    input.paymentMethod === 'COD'
      ? await getOrderPaymentSummary(tx, {
          organizationId: input.organizationId,
          orderId: input.orderId,
          paymentMethod: 'COD',
          expectedAmount: input.totalAmount,
        })
      : undefined;
  const codExpectedAmount = paymentSummary?.outstanding ?? '0';
  const codRequired = Number(codExpectedAmount) > 0;

  const created = (
    await sql<{ id: string }>`
      insert into delivery.deliveries (
        organization_id, delivery_number, order_id, fulfillment_id, delivery_method_id,
        operational_status, pickup_ready_at, recipient_name, recipient_phone, address_snapshot,
        currency_code, cod_required, cod_expected_amount, created_by_actor_id
      ) values (
        ${input.organizationId}, ${newNumber('DLV')}, ${input.orderId}, ${input.fulfillmentId}, ${methodId},
        'READY_FOR_PICKUP', now(), ${input.recipientName}, ${input.recipientPhone},
        ${JSON.stringify({ addressLine1: input.pickupAddress, countryCode: 'BD' })}::jsonb,
        ${input.currencyCode}, ${codRequired}, ${codExpectedAmount}::numeric, ${input.actorId}
      ) returning id
    `.execute(tx)
  ).rows[0]!;
  const deliveryId = created.id;

  const lines = (
    await sql<{ fulfillment_line_id: string; order_line_id: string; quantity: string }>`
      select id as fulfillment_line_id, order_line_id, quantity::text
      from fulfillment.fulfillment_lines
      where organization_id = ${input.organizationId} and fulfillment_id = ${input.fulfillmentId}
    `.execute(tx)
  ).rows;
  for (const line of lines) {
    await sql`
      insert into delivery.delivery_lines (
        organization_id, delivery_id, fulfillment_line_id, order_line_id, quantity
      ) values (
        ${input.organizationId}, ${deliveryId}, ${line.fulfillment_line_id}, ${line.order_line_id}, ${line.quantity}::numeric
      )
    `.execute(tx);
  }
  if (codRequired) {
    await sql`
      insert into delivery.cod_collection_instructions (
        organization_id, delivery_id, version_number, currency_code, expected_amount
      ) values (
        ${input.organizationId}, ${deliveryId}, 1, ${input.currencyCode}, ${codExpectedAmount}::numeric
      )
    `.execute(tx);
  }
  await sql`
    insert into delivery.delivery_events (organization_id, delivery_id, event_type, source)
    values (${input.organizationId}, ${deliveryId}, 'READY_FOR_PICKUP', 'MANUAL')
  `.execute(tx);

  return { deliveryId, status: 'READY_FOR_PICKUP', outcomeStatus: 'PENDING' };
}

/**
 * Prepares a Customer Pickup order and marks its pickup parcel as READY_FOR_PICKUP
 * without creating any courier booking or consuming inventory yet.
 */
export async function markPickupReady(
  db: Kysely<DatabaseSchema>,
  input: MarkPickupReadyInput,
): Promise<DeliveryView> {
  return db.transaction().execute(async (tx) => {
    const claim = await claimIdempotencyRecord(tx, {
      organizationId: input.organizationId,
      principalType: 'USER',
      principalId: input.actorId,
      operationType: 'delivery.pickup-ready',
      idempotencyKey: input.idempotencyKey,
      requestFingerprint: input.orderId,
    }).catch((error: unknown) => {
      if (error instanceof IdempotencyKeyReuseError) {
        throw new DeliveryDomainError('IDEMPOTENCY_CONFLICT', error.message);
      }
      throw error;
    });
    if (!claim.created && claim.status === 'SUCCEEDED') {
      const saved = (
        await sql<{ id: string }>`
          select result_entity_id::text as id from platform.idempotency_records where id = ${claim.id}
        `.execute(tx)
      ).rows[0]?.id;
      if (saved) return getDelivery(tx, { organizationId: input.organizationId, deliveryId: saved });
    }

    const order = (
      await sql<{
        id: string;
        order_status: string;
        delivery_method_code: string;
        pickup_location_id: string | null;
        pickup_address_override: string | null;
        pickup_recipient_name: string | null;
        pickup_recipient_phone: string | null;
        pickup_loc_name: string | null;
        pickup_loc_address: unknown;
        payment_method: 'COD' | 'BKASH_MANUAL' | 'NAGAD_MANUAL';
        total_amount: string;
        currency_code: string;
        customer_name: string;
        customer_phone: string;
      }>`
        select o.id, o.order_status, o.delivery_method_code, o.pickup_location_id::text,
          o.pickup_address_override, o.pickup_recipient_name, o.pickup_recipient_phone,
          loc.name as pickup_loc_name, loc.address_json as pickup_loc_address,
          o.payment_method, o.total_amount::text, o.currency_code,
          snap.display_name as customer_name, snap.phone as customer_phone
        from orders.orders o
        join orders.order_customer_snapshots snap on snap.order_id = o.id
        left join warehouse.locations loc on loc.id = o.pickup_location_id and loc.organization_id = o.organization_id
        where o.organization_id = ${input.organizationId} and o.id = ${input.orderId}
        for update of o
      `.execute(tx)
    ).rows[0];
    if (!order) throw new DeliveryDomainError('NOT_FOUND', 'Order was not found.');
    if (order.delivery_method_code !== 'CUSTOMER_PICKUP' || !order.pickup_location_id) {
      throw new DeliveryDomainError(
        'VALIDATION_FAILED',
        'Only Customer Pickup orders can be marked ready for pickup.',
      );
    }
    if (!['PENDING', 'CONFIRMED'].includes(order.order_status)) {
      throw new DeliveryDomainError(
        'INVALID_TRANSITION',
        'Only pending or confirmed orders can be prepared for pickup.',
      );
    }

    const { fulfillmentId } = await ensurePackedFulfillmentForPickupInTransaction(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      orderId: order.id,
      pickupLocationId: order.pickup_location_id,
    });
    const pickupAddress =
      order.pickup_address_override ||
      formatWarehouseLocationAddress(order.pickup_loc_address) ||
      order.pickup_loc_name ||
      'Customer pickup';
    const { deliveryId } = await ensurePickupDeliveryInTransaction(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      orderId: order.id,
      fulfillmentId,
      paymentMethod: order.payment_method,
      totalAmount: order.total_amount,
      currencyCode: order.currency_code,
      recipientName: order.pickup_recipient_name || order.customer_name,
      recipientPhone: order.pickup_recipient_phone || order.customer_phone,
      pickupAddress,
    });

    await sql`
      update platform.idempotency_records
      set status = 'SUCCEEDED', result_entity_type = 'delivery.delivery',
          result_entity_id = ${deliveryId}::uuid,
          safe_response = ${JSON.stringify({ deliveryId })}::jsonb,
          completed_at = now()
      where id = ${claim.id}
    `.execute(tx);
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'delivery.pickup.ready',
      targetType: 'delivery.delivery',
      targetId: deliveryId,
      metadata: { orderId: order.id, fulfillmentId },
    });
    await sql`
      insert into platform.outbox_events (
        organization_id, event_type, event_version, aggregate_type, aggregate_id, aggregate_version, payload, occurred_at
      ) values (
        ${input.organizationId}, 'delivery.pickup.ready', 1, 'delivery.delivery', ${deliveryId}, 1,
        ${JSON.stringify({ deliveryId, orderId: order.id, fulfillmentId })}::jsonb, now()
      )
    `.execute(tx);
    return getDelivery(tx, { organizationId: input.organizationId, deliveryId });
  });
}

/**
 * Atomically hands over a Customer Pickup order in person. Supports walk-in
 * immediate handover even when no fulfillment or delivery exists yet, and
 * optionally collects Pay-at-Pickup cash directly into a Finance account.
 */
export async function handOverCustomerPickup(
  db: Kysely<DatabaseSchema>,
  input: HandOverCustomerPickupInput,
): Promise<PickupHandoverResult> {
  const collectedByPhone = input.collectedByPhone?.trim()
    ? normalizeBanglaDigits(input.collectedByPhone.trim())
    : undefined;
  if (collectedByPhone) {
    try {
      normalizeManualOrderPhone(collectedByPhone);
    } catch {
      throw new DeliveryDomainError('VALIDATION_FAILED', 'Collector phone number is not valid.');
    }
  }

  return db.transaction().execute(async (tx) => {
    const claim = await claimIdempotencyRecord(tx, {
      organizationId: input.organizationId,
      principalType: 'USER',
      principalId: input.actorId,
      operationType: 'delivery.pickup-handover',
      idempotencyKey: input.idempotencyKey,
      requestFingerprint: JSON.stringify({
        orderId: input.orderId,
        expectedOrderVersion: input.expectedOrderVersion ?? null,
        collectedByName: input.collectedByName?.trim() || null,
        collectedByPhone: collectedByPhone ?? null,
        note: input.note?.trim() || null,
        paymentReference: input.paymentReference?.trim() || null,
        collectPaymentNow: Boolean(input.collectPaymentNow),
        collectedAmount: input.collectedAmount ?? null,
        financialAccountId: input.financialAccountId ?? null,
      }),
    }).catch((error: unknown) => {
      if (error instanceof IdempotencyKeyReuseError) {
        throw new DeliveryDomainError('IDEMPOTENCY_CONFLICT', error.message);
      }
      throw error;
    });
    if (!claim.created && claim.status === 'SUCCEEDED') {
      const safe = (
        await sql<{
          safe_response: {
            deliveryId: string;
            paymentId?: string | null;
            financeTransactionId?: string | null;
          };
        }>`select safe_response from platform.idempotency_records where id = ${claim.id}`.execute(tx)
      ).rows[0]?.safe_response;
      if (safe?.deliveryId) {
        return {
          delivery: await getDelivery(tx, {
            organizationId: input.organizationId,
            deliveryId: safe.deliveryId,
          }),
          orderId: input.orderId,
          paymentId: safe.paymentId ?? null,
          financeTransactionId: safe.financeTransactionId ?? null,
        };
      }
    }

    const order = (
      await sql<{
        id: string;
        order_number: string;
        order_status: string;
        version: string;
        customer_id: string | null;
        delivery_method_code: string;
        pickup_location_id: string | null;
        pickup_address_override: string | null;
        pickup_recipient_name: string | null;
        pickup_recipient_phone: string | null;
        pickup_loc_name: string | null;
        pickup_loc_address: unknown;
        payment_method: 'COD' | 'BKASH_MANUAL' | 'NAGAD_MANUAL';
        total_amount: string;
        currency_code: string;
        customer_name: string;
        customer_phone: string;
      }>`
        select o.id, o.order_number, o.order_status, o.version::text, o.customer_id::text,
          o.delivery_method_code, o.pickup_location_id::text,
          o.pickup_address_override, o.pickup_recipient_name, o.pickup_recipient_phone,
          loc.name as pickup_loc_name, loc.address_json as pickup_loc_address,
          o.payment_method, o.total_amount::text, o.currency_code,
          snap.display_name as customer_name, snap.phone as customer_phone
        from orders.orders o
        join orders.order_customer_snapshots snap on snap.order_id = o.id
        left join warehouse.locations loc on loc.id = o.pickup_location_id and loc.organization_id = o.organization_id
        where o.organization_id = ${input.organizationId} and o.id = ${input.orderId}
        for update of o
      `.execute(tx)
    ).rows[0];
    if (!order) throw new DeliveryDomainError('NOT_FOUND', 'Order was not found.');
    if (order.delivery_method_code !== 'CUSTOMER_PICKUP' || !order.pickup_location_id) {
      throw new DeliveryDomainError(
        'VALIDATION_FAILED',
        'Only Customer Pickup orders can be handed over as a pickup.',
      );
    }
    if (
      input.expectedOrderVersion !== undefined &&
      Number(order.version) !== input.expectedOrderVersion
    ) {
      throw new DeliveryDomainError(
        'STALE_VERSION',
        'Order has changed; reload before completing pickup handover.',
      );
    }
    if (!['PENDING', 'CONFIRMED'].includes(order.order_status)) {
      throw new DeliveryDomainError(
        'INVALID_TRANSITION',
        'Only pending or confirmed orders can be handed over for pickup.',
      );
    }

    const packed = await ensurePackedFulfillmentForPickupInTransaction(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      orderId: order.id,
      pickupLocationId: order.pickup_location_id,
    });

    if (packed.status === 'PACKED') {
      try {
        await dispatchFulfillmentInTransaction(tx, {
          organizationId: input.organizationId,
          actorId: input.actorId,
          fulfillmentId: packed.fulfillmentId,
        });
      } catch (error) {
        if (error instanceof FulfillmentDomainError) {
          throw new DeliveryDomainError('CONFLICT', error.message);
        }
        throw error;
      }
    } else if (packed.status !== 'DISPATCHED') {
      throw new DeliveryDomainError(
        'CONFLICT',
        'Fulfillment cannot be dispatched for pickup in its current state.',
      );
    }

    const pickupAddress =
      order.pickup_address_override ||
      formatWarehouseLocationAddress(order.pickup_loc_address) ||
      order.pickup_loc_name ||
      'Customer pickup';
    const collectorName =
      input.collectedByName?.trim() || order.pickup_recipient_name || order.customer_name;
    const collectorPhone =
      collectedByPhone || order.pickup_recipient_phone || order.customer_phone;
    const handoverNote = input.note?.trim() || null;

    const { deliveryId, outcomeStatus } = await ensurePickupDeliveryInTransaction(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      orderId: order.id,
      fulfillmentId: packed.fulfillmentId,
      paymentMethod: order.payment_method,
      totalAmount: order.total_amount,
      currencyCode: order.currency_code,
      recipientName: collectorName,
      recipientPhone: collectorPhone,
      pickupAddress,
    });
    if (outcomeStatus === 'DELIVERED') {
      throw new DeliveryDomainError(
        'INVALID_TRANSITION',
        'This pickup order has already been handed over.',
      );
    }

    await sql`
      update delivery.delivery_lines
      set delivered_quantity = quantity, version = version + 1, updated_at = now()
      where organization_id = ${input.organizationId} and delivery_id = ${deliveryId}
    `.execute(tx);
    await sql`
      update delivery.deliveries
      set operational_status = 'DELIVERED',
          outcome_status = 'DELIVERED',
          handed_over_at = coalesce(handed_over_at, now()),
          delivered_at = now(),
          pickup_collected_by_name = ${collectorName},
          pickup_collected_by_phone = ${collectorPhone},
          pickup_handover_note = ${handoverNote},
          last_tracking_event_at = now(),
          version = version + 1,
          updated_at = now()
      where organization_id = ${input.organizationId} and id = ${deliveryId}
    `.execute(tx);
    await sql`
      insert into delivery.delivery_attempts (
        organization_id, delivery_id, attempt_number, outcome, notes
      ) values (
        ${input.organizationId}, ${deliveryId},
        (select coalesce(max(attempt_number), 0) + 1 from delivery.delivery_attempts where organization_id = ${input.organizationId} and delivery_id = ${deliveryId}),
        'DELIVERED', ${handoverNote ?? 'Picked up by customer in person.'}
      )
    `.execute(tx);
    await sql`
      insert into delivery.delivery_events (
        organization_id, delivery_id, event_type, normalized_status, source, metadata
      ) values (
        ${input.organizationId}, ${deliveryId}, 'PICKED_UP', 'DELIVERED', 'MANUAL',
        ${JSON.stringify({ collectedByName: collectorName, collectedByPhone: collectorPhone })}::jsonb
      )
    `.execute(tx);

    await recognizeCogsForDeliveredFulfillmentInTransaction(tx, {
      organizationId: input.organizationId,
      fulfillmentId: packed.fulfillmentId,
    });

    const undelivered = await sql<{ count: string }>`
      select count(*)::text as count
      from orders.order_lines ol
      where ol.order_id = ${order.id}
        and ol.line_status = 'ACTIVE'
        and (
          select coalesce(sum(dl.delivered_quantity), 0)
          from delivery.delivery_lines dl
          join delivery.deliveries d on d.id = dl.delivery_id
          where dl.order_line_id = ol.id
            and d.outcome_status = 'DELIVERED'
        ) < ol.quantity
    `.execute(tx);
    if (Number(undelivered.rows[0]?.count ?? 1) === 0) {
      const allDeliveredEvent = (
        await sql<{ id: string }>`
          insert into platform.outbox_events (
            organization_id, event_type, event_version, aggregate_type, aggregate_id, aggregate_version, payload, occurred_at
          ) values (
            ${input.organizationId}, 'delivery.all_lines_delivered', 1, 'orders.order', ${order.id}, 1,
            ${JSON.stringify({ orderId: order.id, deliveryId, deliveryMethod: 'CUSTOMER_PICKUP' })}::jsonb, now()
          )
          returning id::text
        `.execute(tx)
      ).rows[0]!;

      if (order.order_status === 'CONFIRMED') {
        await sql`
          update orders.orders
          set order_status = 'COMPLETED', completed_at = now(), version = version + 1, updated_at = now()
          where organization_id = ${input.organizationId} and id = ${order.id}
        `.execute(tx);
        await sql`
          insert into orders.order_completion_events (
            order_id, organization_id, trigger_outbox_event_id, completed_by_actor_id, completion_reason
          ) values (
            ${order.id}, ${input.organizationId}, null, ${input.actorId}, 'All lines handed over via Customer Pickup.'
          )
          on conflict (order_id) do nothing
        `.execute(tx);
        await sql`
          insert into platform.event_consumer_receipts (
            outbox_event_id, consumer_name, status, attempt_count, last_attempt_at, processed_at
          ) values (
            ${allDeliveredEvent.id}::bigint, 'orders.autocomplete.v1', 'COMPLETED', 1, now(), now()
          )
          on conflict (outbox_event_id, consumer_name) do nothing
        `.execute(tx);
        await appendAuditEvent(tx, {
          organizationId: input.organizationId,
          actorType: 'USER',
          actorId: input.actorId,
          action: 'orders.order.completed',
          targetType: 'orders.order',
          targetId: order.id,
          metadata: { source: 'CUSTOMER_PICKUP_HANDOVER', deliveryId },
        });
        await sql`
          insert into platform.outbox_events (
            organization_id, event_type, event_version, aggregate_type, aggregate_id, aggregate_version, payload, occurred_at
          ) values (
            ${input.organizationId}, 'orders.order.completed', 1, 'orders.order', ${order.id}, 1,
            ${JSON.stringify({ orderId: order.id, source: 'CUSTOMER_PICKUP_HANDOVER' })}::jsonb, now()
          )
        `.execute(tx);
        if (order.customer_id) {
          await recalculateCustomerLifecycleInTransaction(tx, {
            organizationId: input.organizationId,
            customerId: order.customer_id,
            actorId: input.actorId,
          });
        }
      }
    }

    let paymentId: string | null = null;
    let financeTransactionId: string | null = null;
    if (input.collectPaymentNow && order.payment_method === 'COD') {
      const paymentSummary = await getOrderPaymentSummary(tx, {
        organizationId: input.organizationId,
        orderId: order.id,
        paymentMethod: 'COD',
        expectedAmount: order.total_amount,
      });
      const collectAmount = input.collectedAmount?.trim() || paymentSummary.outstanding;
      if (Number(collectAmount) > 0) {
        const ref =
          input.paymentReference?.trim() || `PICKUP-${order.order_number}-${Date.now().toString(36).toUpperCase()}`;
        try {
          const collected = await recordCodCollectionInTransaction(tx, {
            organizationId: input.organizationId,
            actorId: input.actorId,
            deliveryId,
            amount: collectAmount,
            externalReference: ref,
            note: handoverNote ?? 'Collected at customer pickup.',
          });
          paymentId = collected.paymentId;
        } catch (error) {
          if (error instanceof PaymentDomainError) {
            throw new DeliveryDomainError('CONFLICT', error.message);
          }
          throw error;
        }
        if (input.financialAccountId?.trim()) {
          try {
            const posted = await postPaymentToFinancialAccountInTransaction(tx, {
              organizationId: input.organizationId,
              actorId: input.actorId,
              paymentId,
              accountId: input.financialAccountId.trim(),
              description: `Pay at pickup collected for ${order.order_number}`,
            });
            financeTransactionId = posted.financeTransactionId;
          } catch (error) {
            if (error instanceof FinanceDomainError) {
              throw new DeliveryDomainError('CONFLICT', error.message);
            }
            throw error;
          }
        }
      }
    }

    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'delivery.pickup.handed_over',
      targetType: 'delivery.delivery',
      targetId: deliveryId,
      metadata: {
        orderId: order.id,
        fulfillmentId: packed.fulfillmentId,
        collectedByName: collectorName,
        paymentId,
        financeTransactionId,
      },
    });
    await sql`
      insert into platform.outbox_events (
        organization_id, event_type, event_version, aggregate_type, aggregate_id, aggregate_version, payload, occurred_at
      ) values (
        ${input.organizationId}, 'delivery.delivered', 1, 'delivery.delivery', ${deliveryId}, 1,
        ${JSON.stringify({ deliveryId, orderId: order.id, deliveryMethod: 'CUSTOMER_PICKUP' })}::jsonb, now()
      )
    `.execute(tx);
    await sql`
      update platform.idempotency_records
      set status = 'SUCCEEDED', result_entity_type = 'delivery.delivery',
          result_entity_id = ${deliveryId}::uuid,
          safe_response = ${JSON.stringify({ deliveryId, paymentId, financeTransactionId })}::jsonb,
          completed_at = now()
      where id = ${claim.id}
    `.execute(tx);

    return {
      delivery: await getDelivery(tx, { organizationId: input.organizationId, deliveryId }),
      orderId: order.id,
      paymentId,
      financeTransactionId,
    };
  });
}
