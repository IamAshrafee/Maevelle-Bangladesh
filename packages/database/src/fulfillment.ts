import { sql, type Kysely, type Transaction } from 'kysely';

import type { DatabaseSchema } from './index.js';
import { consumeReservationAllocationInTransaction, InventoryDomainError } from './inventory.js';
import { assignOutboundCostsForFulfillmentInTransaction, CostingDomainError } from './costing.js';
import { appendAuditEvent, claimIdempotencyRecord, IdempotencyKeyReuseError } from './platform.js';
import { requireActiveLocationCapability } from './warehouse.js';
import { getOrderPaymentSummary, type PaymentMethodCode } from './payments.js';
import {
  dispatchFulfillmentUnitsInTransaction,
  releaseFulfillmentUnitAllocations,
} from './inventory-units.js';

export type FulfillmentStatus =
  'DRAFT' | 'READY' | 'PICKING' | 'PACKED' | 'DISPATCHED' | 'CANCELLED';

export class FulfillmentDomainError extends Error {
  public constructor(
    public readonly code:
      | 'NOT_FOUND'
      | 'VALIDATION_FAILED'
      | 'INVALID_TRANSITION'
      | 'STALE_VERSION'
      | 'OVER_FULFILLMENT'
      | 'IDEMPOTENCY_CONFLICT'
      | 'CONFLICT',
    message: string,
  ) {
    super(message);
    this.name = 'FulfillmentDomainError';
  }
}

export interface FulfillmentRecipientView {
  readonly name: string;
  readonly phone: string;
  readonly address?: string;
  readonly city?: string;
  readonly district?: string;
}

export interface FulfillmentDeliverySummaryView {
  readonly id: string;
  readonly deliveryNumber: string;
  readonly operationalStatus: string;
  readonly courierName?: string;
  readonly trackingReference?: string;
  readonly trackingUrl?: string;
  readonly codRequired?: boolean;
  readonly codExpectedAmount?: string;
}

export interface FulfillmentView {
  readonly id: string;
  readonly version: number;
  readonly fulfillmentNumber: string;
  readonly orderId: string;
  readonly orderNumber: string;
  readonly locationId: string;
  readonly locationName: string;
  readonly status: FulfillmentStatus;
  readonly createdAt: string;
  readonly dispatchedAt?: string;
  readonly lines: readonly {
    id: string;
    orderLineId: string;
    sku: string;
    productTitle: string;
    quantity: string;
    consumed: string;
  }[];
  readonly recipient?: FulfillmentRecipientView;
  readonly paymentMethod?: string;
  readonly totalAmount?: string;
  readonly currencyCode?: string;
  readonly delivery?: FulfillmentDeliverySummaryView | null;
  readonly totalUnits?: number;
}

function fingerprint(input: unknown): string {
  return JSON.stringify(input);
}

function assertLines(lines: readonly { orderLineId: string; quantity: string }[]): void {
  if (!lines.length)
    throw new FulfillmentDomainError('VALIDATION_FAILED', 'At least one Order line is required.');
  const ids = new Set<string>();
  for (const line of lines) {
    if (!line.orderLineId || ids.has(line.orderLineId))
      throw new FulfillmentDomainError('VALIDATION_FAILED', 'Fulfillment lines must be unique.');
    ids.add(line.orderLineId);
    if (!/^[1-9]\d*(?:\.0{1,6})?$/.test(line.quantity))
      throw new FulfillmentDomainError(
        'VALIDATION_FAILED',
        'Fulfillment quantity must be a positive whole number of units.',
      );
  }
}

async function beginIdempotent(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    operation: string;
    idempotencyKey: string;
    request: unknown;
  },
): Promise<{ replay?: unknown; recordId?: string }> {
  try {
    const record = await claimIdempotencyRecord(db, {
      organizationId: input.organizationId,
      principalType: 'USER',
      principalId: input.actorId,
      operationType: input.operation,
      idempotencyKey: input.idempotencyKey,
      requestFingerprint: fingerprint(input.request),
    });
    if (!record.created) {
      const existing = await sql<{
        safe_response: unknown;
        status: string;
      }>`select safe_response, status from platform.idempotency_records where id = ${record.id}`.execute(
        db,
      );
      if (existing.rows[0]?.status === 'SUCCEEDED')
        return { replay: existing.rows[0].safe_response };
      throw new FulfillmentDomainError(
        'IDEMPOTENCY_CONFLICT',
        'The same fulfillment command is already in progress.',
      );
    }
    return { recordId: record.id };
  } catch (error) {
    if (error instanceof IdempotencyKeyReuseError)
      throw new FulfillmentDomainError('IDEMPOTENCY_CONFLICT', error.message);
    throw error;
  }
}

async function completeIdempotency(
  db: Kysely<DatabaseSchema>,
  recordId: string,
  entityType: string,
  entityId: string,
  response: unknown,
): Promise<void> {
  await sql`update platform.idempotency_records set status = 'SUCCEEDED', result_entity_type = ${entityType}, result_entity_id = ${entityId}::uuid, safe_response = ${JSON.stringify(response)}::jsonb, completed_at = now() where id = ${recordId}`.execute(
    db,
  );
}

async function emit(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId?: string;
    actorType?: 'USER' | 'SYSTEM';
    action: string;
    eventType: string;
    fulfillmentId: string;
    metadata?: unknown;
  },
): Promise<void> {
  await appendAuditEvent(db, {
    organizationId: input.organizationId,
    actorType: input.actorType ?? 'USER',
    ...(input.actorId ? { actorId: input.actorId } : {}),
    action: input.action,
    targetType: 'fulfillment.fulfillment',
    targetId: input.fulfillmentId,
    metadata: input.metadata,
  });
  await sql`insert into platform.outbox_events (organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at)
    select fulfillment.organization_id,${input.eventType},1,'fulfillment.fulfillment',fulfillment.id,fulfillment.version,
      jsonb_build_object('fulfillmentId',fulfillment.id,'orderId',fulfillment.order_id),now()
    from fulfillment.fulfillments fulfillment
    where fulfillment.organization_id=${input.organizationId} and fulfillment.id=${input.fulfillmentId}`.execute(
    db,
  );
}

function fulfillmentNumber(): string {
  return `FUL-${new Date().getUTCFullYear()}-${crypto.randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()}`;
}

export async function getFulfillment(
  db: Kysely<DatabaseSchema>,
  input: { organizationId: string; fulfillmentId: string },
): Promise<FulfillmentView> {
  const header = await sql<{
    id: string;
    version: string;
    fulfillment_number: string;
    order_id: string;
    order_number: string;
    location_id: string;
    location_name: string;
    status: FulfillmentStatus;
    created_at: Date;
    dispatched_at: Date | null;
    payment_method: string | null;
    total_amount: string | null;
    currency_code: string | null;
    recipient_name: string | null;
    phone: string | null;
    address_line_1: string | null;
    city: string | null;
    district: string | null;
    delivery_id: string | null;
    delivery_number: string | null;
    delivery_status: string | null;
    manual_carrier_name: string | null;
    tracking_reference: string | null;
    delivery_cod_required: boolean | null;
    delivery_cod_expected_amount: string | null;
    courier_provider_code: string | null;
    courier_tracking_number: string | null;
    courier_tracking_url: string | null;
  }>`
    select fulfillment.id, fulfillment.version::text, fulfillment.fulfillment_number, fulfillment.order_id,
      order_row.order_number, fulfillment.location_id, location.name as location_name, fulfillment.status,
      fulfillment.created_at, fulfillment.dispatched_at,
      order_row.payment_method, order_row.total_amount::text, order_row.currency_code,
      addr.recipient_name, addr.phone, addr.address_line_1, addr.city, addr.district,
      del.id as delivery_id, del.delivery_number, del.operational_status as delivery_status,
      del.manual_carrier_name, del.tracking_reference, del.cod_required as delivery_cod_required,
      del.cod_expected_amount::text as delivery_cod_expected_amount,
      booking.provider_code as courier_provider_code,
      booking.tracking_number as courier_tracking_number,
      booking.tracking_url as courier_tracking_url
    from fulfillment.fulfillments fulfillment
    join orders.orders order_row on order_row.id = fulfillment.order_id
    join warehouse.locations location on location.id = fulfillment.location_id
    left join orders.order_addresses addr on addr.order_id = order_row.id and addr.address_type = 'DELIVERY'
    left join delivery.deliveries del on del.fulfillment_id = fulfillment.id
    left join lateral (
      select cb.provider_code, cb.tracking_number, cb.tracking_url
      from delivery.courier_bookings cb
      where cb.delivery_id = del.id and cb.status in ('BOOKED', 'PENDING')
      order by cb.created_at desc limit 1
    ) booking on true
    where fulfillment.organization_id = ${input.organizationId} and fulfillment.id = ${input.fulfillmentId}
  `.execute(db);
  const row = header.rows[0];
  if (!row) throw new FulfillmentDomainError('NOT_FOUND', 'Fulfillment was not found.');
  const lines = await sql<{
    id: string;
    order_line_id: string;
    sku_snapshot: string;
    product_title_snapshot: string;
    quantity: string;
    consumed: string;
  }>`
    select line.id, line.order_line_id, order_line.sku_snapshot, order_line.product_title_snapshot,
      line.quantity::text, allocation.quantity_consumed::text as consumed
    from fulfillment.fulfillment_lines line
    join orders.order_lines order_line on order_line.id = line.order_line_id
    join inventory.fulfillment_inventory_allocations allocation on allocation.fulfillment_line_id = line.id
    where line.organization_id = ${input.organizationId} and line.fulfillment_id = ${row.id}
    order by line.created_at asc, line.id asc
  `.execute(db);

  const mappedLines = lines.rows.map((line) => ({
    id: line.id,
    orderLineId: line.order_line_id,
    sku: line.sku_snapshot,
    productTitle: line.product_title_snapshot,
    quantity: line.quantity,
    consumed: line.consumed,
  }));
  const totalUnits = mappedLines.reduce((acc, l) => acc + (Number(l.quantity) || 0), 0);

  const recipient: FulfillmentRecipientView | undefined = row.recipient_name
    ? {
        name: row.recipient_name,
        phone: row.phone || '',
        ...(row.address_line_1 ? { address: row.address_line_1 } : {}),
        ...(row.city ? { city: row.city } : {}),
        ...(row.district ? { district: row.district } : {}),
      }
    : undefined;

  const courierName = row.courier_provider_code || row.manual_carrier_name;
  const trackingReference = row.courier_tracking_number || row.tracking_reference;
  const trackingUrl = row.courier_tracking_url;

  const delivery: FulfillmentDeliverySummaryView | null = row.delivery_id
    ? {
        id: row.delivery_id,
        deliveryNumber: row.delivery_number || '',
        operationalStatus: row.delivery_status || 'READY',
        ...(courierName ? { courierName } : {}),
        ...(trackingReference ? { trackingReference } : {}),
        ...(trackingUrl ? { trackingUrl } : {}),
        codRequired: row.delivery_cod_required ?? false,
        codExpectedAmount: row.delivery_cod_expected_amount || '0',
      }
    : null;

  return {
    id: row.id,
    version: Number(row.version),
    fulfillmentNumber: row.fulfillment_number,
    orderId: row.order_id,
    orderNumber: row.order_number,
    locationId: row.location_id,
    locationName: row.location_name,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    ...(row.dispatched_at ? { dispatchedAt: row.dispatched_at.toISOString() } : {}),
    lines: mappedLines,
    ...(recipient ? { recipient } : {}),
    ...(row.payment_method ? { paymentMethod: row.payment_method } : {}),
    ...(row.total_amount ? { totalAmount: row.total_amount } : {}),
    ...(row.currency_code ? { currencyCode: row.currency_code } : {}),
    delivery,
    totalUnits,
  };
}

export async function listFulfillments(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
): Promise<readonly FulfillmentView[]> {
  return (await listFulfillmentPage(db, organizationId, { pageSize: 100 })).items;
}

export async function listFulfillmentPage(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  filters: {
    readonly page?: number;
    readonly pageSize?: number;
    readonly search?: string;
    readonly status?: FulfillmentStatus;
    readonly locationIds?: readonly string[];
  } = {},
): Promise<{
  readonly items: readonly FulfillmentView[];
  readonly pagination: {
    readonly page: number;
    readonly pageSize: number;
    readonly totalItems: number;
    readonly totalPages: number;
  };
}> {
  const page = Math.max(1, Math.trunc(filters.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.trunc(filters.pageSize ?? 25)));
  const offset = (page - 1) * pageSize;
  const search = filters.search?.trim() || null;
  const status = filters.status ?? null;
  const locationFilter = filters.locationIds?.length
    ? sql`and fulfillment.location_id in (${sql.join(filters.locationIds.map((id) => sql`${id}::uuid`))})`
    : sql``;
  const [ids, total] = await Promise.all([
    sql<{ id: string }>`select fulfillment.id
      from fulfillment.fulfillments fulfillment
      join orders.orders order_row on order_row.id=fulfillment.order_id and order_row.organization_id=fulfillment.organization_id
      left join orders.order_addresses addr on addr.order_id=order_row.id and addr.address_type='DELIVERY'
      where fulfillment.organization_id=${organizationId}
        and (${status}::text is null or fulfillment.status=${status})
        and (${search}::text is null or fulfillment.fulfillment_number ilike '%'||${search}||'%'
          or order_row.order_number ilike '%'||${search}||'%'
          or addr.recipient_name ilike '%'||${search}||'%'
          or addr.phone ilike '%'||${search}||'%')
        ${locationFilter}
      order by fulfillment.created_at desc,fulfillment.id desc
      limit ${pageSize} offset ${offset}`.execute(db),
    sql<{ total: string }>`select count(distinct fulfillment.id)::text as total
      from fulfillment.fulfillments fulfillment
      join orders.orders order_row on order_row.id=fulfillment.order_id and order_row.organization_id=fulfillment.organization_id
      left join orders.order_addresses addr on addr.order_id=order_row.id and addr.address_type='DELIVERY'
      where fulfillment.organization_id=${organizationId}
        and (${status}::text is null or fulfillment.status=${status})
        and (${search}::text is null or fulfillment.fulfillment_number ilike '%'||${search}||'%'
          or order_row.order_number ilike '%'||${search}||'%'
          or addr.recipient_name ilike '%'||${search}||'%'
          or addr.phone ilike '%'||${search}||'%')
        ${locationFilter}`.execute(db),
  ]);
  const totalItems = Number(total.rows[0]?.total ?? 0);
  const items = await Promise.all(
    ids.rows.map((row) => getFulfillment(db, { organizationId, fulfillmentId: row.id })),
  );
  return {
    items,
    pagination: {
      page,
      pageSize,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
    },
  };
}

export async function createFulfillment(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    orderId: string;
    locationId: string;
    lines: readonly { orderLineId: string; quantity: string }[];
    idempotencyKey: string;
  },
): Promise<FulfillmentView> {
  assertLines(input.lines);
  return db.transaction().execute(async (transaction) => {
    const started = await beginIdempotent(transaction, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      operation: 'fulfillment.create',
      idempotencyKey: input.idempotencyKey,
      request: { orderId: input.orderId, locationId: input.locationId, lines: input.lines },
    });
    if (started.replay) {
      const replay = started.replay as { fulfillmentId: string };
      return getFulfillment(transaction, {
        organizationId: input.organizationId,
        fulfillmentId: replay.fulfillmentId,
      });
    }
    await requireActiveLocationCapability(
      transaction,
      input.organizationId,
      input.locationId,
      'STOCK_HOLDING',
    );
    const order = await sql<{
      id: string;
      order_status: string;
    }>`select id, order_status from orders.orders where id = ${input.orderId} and organization_id = ${input.organizationId} for update`.execute(
      transaction,
    );
    if (!order.rows[0]) throw new FulfillmentDomainError('NOT_FOUND', 'Order was not found.');
    if (!['PENDING', 'CONFIRMED'].includes(order.rows[0].order_status))
      throw new FulfillmentDomainError(
        'INVALID_TRANSITION',
        'This Order is not eligible for fulfillment.',
      );
    for (const line of [...input.lines].sort((left, right) =>
      left.orderLineId.localeCompare(right.orderLineId),
    )) {
      const source = await sql<{
        order_quantity: string;
        reservation_allocation_id: string;
        location_id: string;
        available_reservation_quantity: string;
      }>`
        select order_line.quantity::text as order_quantity, allocation.id as reservation_allocation_id,
          allocation.location_id, (allocation.reserved_quantity - allocation.consumed_quantity - allocation.released_quantity)::text as available_reservation_quantity
        from orders.order_lines order_line
        join orders.order_inventory_reservations bridge on bridge.order_line_id = order_line.id
        join inventory.inventory_reservation_allocations allocation on allocation.reservation_id = bridge.reservation_id
        where order_line.organization_id = ${input.organizationId}
          and order_line.order_id = ${input.orderId}
          and order_line.id = ${line.orderLineId}
          and order_line.line_status = 'ACTIVE'
        for update of order_line, allocation
      `.execute(transaction);
      const sourceRow = source.rows[0];
      if (!sourceRow)
        throw new FulfillmentDomainError('NOT_FOUND', 'Order line reservation was not found.');
      if (sourceRow.location_id !== input.locationId)
        throw new FulfillmentDomainError(
          'VALIDATION_FAILED',
          'Fulfillment location must match the Order reservation location.',
        );
      const claimed = await sql<{ quantity: string }>`
        select coalesce(sum(fulfillment_line.quantity), 0)::text as quantity
        from fulfillment.fulfillment_lines fulfillment_line
        join fulfillment.fulfillments existing on existing.id = fulfillment_line.fulfillment_id
        where fulfillment_line.organization_id = ${input.organizationId} and fulfillment_line.order_line_id = ${line.orderLineId}
          and existing.status <> 'CANCELLED'
      `.execute(transaction);
      const permitted = await sql<{
        valid: boolean;
      }>`select ${line.quantity}::numeric <= ${sourceRow.order_quantity}::numeric - ${claimed.rows[0]!.quantity}::numeric and ${line.quantity}::numeric <= ${sourceRow.available_reservation_quantity}::numeric as valid`.execute(
        transaction,
      );
      if (!permitted.rows[0]!.valid)
        throw new FulfillmentDomainError(
          'OVER_FULFILLMENT',
          'Fulfillment quantity exceeds the remaining reserved Order quantity.',
        );
    }
    const created = await sql<{
      id: string;
    }>`insert into fulfillment.fulfillments (organization_id, fulfillment_number, order_id, location_id, created_by_actor_id) values (${input.organizationId}, ${fulfillmentNumber()}, ${input.orderId}, ${input.locationId}, ${input.actorId}) returning id`.execute(
      transaction,
    );
    const fulfillmentId = created.rows[0]?.id;
    if (!fulfillmentId) throw new Error('Fulfillment creation did not return an id.');
    for (const line of input.lines) {
      const source = await sql<{ reservation_allocation_id: string }>`
        select allocation.id as reservation_allocation_id
        from orders.order_inventory_reservations bridge
        join inventory.inventory_reservation_allocations allocation on allocation.reservation_id = bridge.reservation_id
        where bridge.order_line_id = ${line.orderLineId} and bridge.organization_id = ${input.organizationId}
      `.execute(transaction);
      const fulfillmentLine = await sql<{
        id: string;
      }>`insert into fulfillment.fulfillment_lines (organization_id, fulfillment_id, order_line_id, quantity) values (${input.organizationId}, ${fulfillmentId}, ${line.orderLineId}, ${line.quantity}::numeric) returning id`.execute(
        transaction,
      );
      await sql`insert into inventory.fulfillment_inventory_allocations (organization_id, fulfillment_line_id, reservation_allocation_id) values (${input.organizationId}, ${fulfillmentLine.rows[0]!.id}, ${source.rows[0]!.reservation_allocation_id})`.execute(
        transaction,
      );
    }
    await completeIdempotency(
      transaction,
      started.recordId!,
      'fulfillment.fulfillment',
      fulfillmentId,
      { fulfillmentId },
    );
    await emit(transaction, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      action: 'fulfillment.fulfillment.created',
      eventType: 'fulfillment.created',
      fulfillmentId,
      metadata: {
        orderId: input.orderId,
        locationId: input.locationId,
        lineCount: input.lines.length,
      },
    });
    return getFulfillment(transaction, { organizationId: input.organizationId, fulfillmentId });
  });
}

export async function transitionFulfillment(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    fulfillmentId: string;
    expectedVersion: number;
    nextStatus: 'READY' | 'PICKING' | 'PACKED';
  },
): Promise<FulfillmentView> {
  return db.transaction().execute(async (transaction) => {
    const current = await sql<{
      status: FulfillmentStatus;
      version: string;
    }>`select status, version::text from fulfillment.fulfillments where organization_id = ${input.organizationId} and id = ${input.fulfillmentId} for update`.execute(
      transaction,
    );
    const row = current.rows[0];
    if (!row) throw new FulfillmentDomainError('NOT_FOUND', 'Fulfillment was not found.');
    if (Number(row.version) !== input.expectedVersion)
      throw new FulfillmentDomainError(
        'STALE_VERSION',
        'Fulfillment has changed; reload before updating.',
      );
    const valid =
      (row.status === 'DRAFT' && input.nextStatus === 'READY') ||
      (row.status === 'READY' && input.nextStatus === 'PICKING') ||
      (row.status === 'PICKING' && input.nextStatus === 'PACKED');
    if (!valid)
      throw new FulfillmentDomainError(
        'INVALID_TRANSITION',
        'This fulfillment transition is not allowed.',
      );
    await sql`update fulfillment.fulfillments set status = ${input.nextStatus}, ready_at = case when ${input.nextStatus} = 'READY' then now() else ready_at end, picking_started_at = case when ${input.nextStatus} = 'PICKING' then now() else picking_started_at end, packed_at = case when ${input.nextStatus} = 'PACKED' then now() else packed_at end, version = version + 1, updated_at = now() where id = ${input.fulfillmentId}`.execute(
      transaction,
    );
    await emit(transaction, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      action: `fulfillment.fulfillment.${input.nextStatus.toLocaleLowerCase()}`,
      eventType: `fulfillment.${input.nextStatus.toLocaleLowerCase()}`,
      fulfillmentId: input.fulfillmentId,
    });
    return getFulfillment(transaction, {
      organizationId: input.organizationId,
      fulfillmentId: input.fulfillmentId,
    });
  });
}

export async function dispatchFulfillment(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    fulfillmentId: string;
    expectedVersion: number;
    idempotencyKey: string;
    fault?: () => void;
  },
): Promise<FulfillmentView> {
  return db.transaction().execute(async (transaction) => {
    const started = await beginIdempotent(transaction, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      operation: 'fulfillment.dispatch',
      idempotencyKey: input.idempotencyKey,
      request: { fulfillmentId: input.fulfillmentId, expectedVersion: input.expectedVersion },
    });
    if (started.replay) {
      const replay = started.replay as { fulfillmentId: string };
      return getFulfillment(transaction, {
        organizationId: input.organizationId,
        fulfillmentId: replay.fulfillmentId,
      });
    }
    await dispatchFulfillmentInTransaction(transaction, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      fulfillmentId: input.fulfillmentId,
      expectedVersion: input.expectedVersion,
      ...(input.fault ? { fault: input.fault } : {}),
    });
    await completeIdempotency(
      transaction,
      started.recordId!,
      'fulfillment.fulfillment',
      input.fulfillmentId,
      { fulfillmentId: input.fulfillmentId },
    );
    return getFulfillment(transaction, {
      organizationId: input.organizationId,
      fulfillmentId: input.fulfillmentId,
    });
  });
}

/**
 * Published Fulfillment boundary for a Delivery handover. The surrounding
 * transaction owns idempotency while Fulfillment keeps inventory and costing
 * side effects atomic with the physical dispatch state transition.
 */
export async function dispatchFulfillmentInTransaction(
  transaction: Transaction<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    fulfillmentId: string;
    expectedVersion?: number;
    fault?: () => void;
  },
): Promise<void> {
  const order = await lockFulfillmentOrderInTransaction(transaction, input);
  if (!['PENDING', 'CONFIRMED'].includes(order.order_status))
    throw new FulfillmentDomainError('INVALID_TRANSITION', 'This Order cannot be dispatched.');
  if (order.payment_method !== 'COD') {
    const summary = await getOrderPaymentSummary(transaction, {
      organizationId: input.organizationId,
      orderId: order.id,
      paymentMethod: order.payment_method,
      expectedAmount: order.total_amount,
    });
    if (summary.status !== 'PAID')
      throw new FulfillmentDomainError(
        'CONFLICT',
        'Prepaid Orders require fully verified payment before dispatch.',
      );
  }
  const current = await sql<{
    status: FulfillmentStatus;
    version: string;
  }>`select status, version::text from fulfillment.fulfillments where organization_id = ${input.organizationId} and id = ${input.fulfillmentId} for update`.execute(
    transaction,
  );
  const row = current.rows[0];
  if (!row) throw new FulfillmentDomainError('NOT_FOUND', 'Fulfillment was not found.');
  if (input.expectedVersion !== undefined && Number(row.version) !== input.expectedVersion)
    throw new FulfillmentDomainError(
      'STALE_VERSION',
      'Fulfillment has changed; reload before dispatching.',
    );
  if (row.status !== 'PACKED')
    throw new FulfillmentDomainError(
      'INVALID_TRANSITION',
      'Only a packed fulfillment may be dispatched.',
    );
  const allocations = await sql<{
    fulfillment_line_id: string;
    reservation_allocation_id: string;
    quantity: string;
    quantity_consumed: string;
  }>`
      select allocation.fulfillment_line_id, allocation.reservation_allocation_id, line.quantity::text,
        allocation.quantity_consumed::text
      from inventory.fulfillment_inventory_allocations allocation
      join fulfillment.fulfillment_lines line on line.id = allocation.fulfillment_line_id
      where allocation.organization_id = ${input.organizationId} and line.fulfillment_id = ${input.fulfillmentId}
      order by allocation.reservation_allocation_id
      for update of allocation, line
    `.execute(transaction);
  for (const allocation of allocations.rows) {
    if (Number(allocation.quantity_consumed) !== 0)
      throw new FulfillmentDomainError('CONFLICT', 'Fulfillment inventory was already consumed.');
    try {
      const consumed = await consumeReservationAllocationInTransaction(transaction, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        reservationAllocationId: allocation.reservation_allocation_id,
        quantity: allocation.quantity,
        fulfillmentId: input.fulfillmentId,
      });
      await sql`update inventory.fulfillment_inventory_allocations set quantity_consumed = ${consumed.consumed}::numeric, inventory_transaction_id = ${consumed.inventoryTransactionId}::uuid, version = version + 1, updated_at = now() where fulfillment_line_id = ${allocation.fulfillment_line_id} and reservation_allocation_id = ${allocation.reservation_allocation_id}`.execute(
        transaction,
      );
    } catch (error) {
      if (error instanceof InventoryDomainError)
        throw new FulfillmentDomainError('CONFLICT', error.message);
      throw error;
    }
  }
  try {
    await assignOutboundCostsForFulfillmentInTransaction(transaction, {
      organizationId: input.organizationId,
      fulfillmentId: input.fulfillmentId,
    });
  } catch (error) {
    if (error instanceof CostingDomainError)
      throw new FulfillmentDomainError('CONFLICT', error.message);
    throw error;
  }
  input.fault?.();
  await sql`update fulfillment.fulfillments set status = 'DISPATCHED', dispatched_at = now(), version = version + 1, updated_at = now() where id = ${input.fulfillmentId}`.execute(
    transaction,
  );
  await dispatchFulfillmentUnitsInTransaction(transaction, {
    organizationId: input.organizationId,
    actorId: input.actorId,
    fulfillmentId: input.fulfillmentId,
  });
  await emit(transaction, {
    organizationId: input.organizationId,
    actorId: input.actorId,
    action: 'fulfillment.fulfillment.dispatched',
    eventType: 'fulfillment.dispatched',
    fulfillmentId: input.fulfillmentId,
    metadata: { physicalInventoryConsumed: true },
  });
}

/** All dispatch entry points take the Order fence before delivery/fulfillment locks. */
export async function lockFulfillmentOrderInTransaction(
  transaction: Kysely<DatabaseSchema>,
  input: { organizationId: string; fulfillmentId: string },
) {
  const row = (
    await sql<{
      id: string;
      order_status: string;
      payment_method: PaymentMethodCode;
      total_amount: string;
    }>`
    select o.id,o.order_status,o.payment_method,o.total_amount::text from orders.orders o join fulfillment.fulfillments f
      on f.organization_id=o.organization_id and f.order_id=o.id
    where f.organization_id=${input.organizationId} and f.id=${input.fulfillmentId} for update of o`.execute(
      transaction,
    )
  ).rows[0];
  if (!row) throw new FulfillmentDomainError('NOT_FOUND', 'Fulfillment Order was not found.');
  return row;
}

export async function cancelFulfillment(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    fulfillmentId: string;
    expectedVersion: number;
    idempotencyKey: string;
  },
): Promise<FulfillmentView> {
  return db.transaction().execute(async (transaction) => {
    const started = await beginIdempotent(transaction, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      operation: 'fulfillment.cancel',
      idempotencyKey: input.idempotencyKey,
      request: { fulfillmentId: input.fulfillmentId, expectedVersion: input.expectedVersion },
    });
    if (started.replay) {
      const replay = started.replay as { fulfillmentId: string };
      return getFulfillment(transaction, {
        organizationId: input.organizationId,
        fulfillmentId: replay.fulfillmentId,
      });
    }
    const current = await sql<{
      status: FulfillmentStatus;
      version: string;
    }>`select status, version::text from fulfillment.fulfillments where organization_id = ${input.organizationId} and id = ${input.fulfillmentId} for update`.execute(
      transaction,
    );
    const row = current.rows[0];
    if (!row) throw new FulfillmentDomainError('NOT_FOUND', 'Fulfillment was not found.');
    if (Number(row.version) !== input.expectedVersion)
      throw new FulfillmentDomainError(
        'STALE_VERSION',
        'Fulfillment has changed; reload before cancelling.',
      );
    if (row.status === 'DISPATCHED')
      throw new FulfillmentDomainError(
        'INVALID_TRANSITION',
        'Dispatched stock cannot be cancelled or restored automatically.',
      );
    if (row.status === 'CANCELLED') {
      await completeIdempotency(
        transaction,
        started.recordId!,
        'fulfillment.fulfillment',
        input.fulfillmentId,
        { fulfillmentId: input.fulfillmentId },
      );
      return getFulfillment(transaction, {
        organizationId: input.organizationId,
        fulfillmentId: input.fulfillmentId,
      });
    }

    const delivery = await sql<{
      id: string;
      operational_status: string;
    }>`select id, operational_status from delivery.deliveries
      where organization_id = ${input.organizationId} and fulfillment_id = ${input.fulfillmentId}
      for update`.execute(transaction);
    const deliveryRow = delivery.rows[0];
    if (deliveryRow) {
      if (!['READY', 'CANCELLED'].includes(deliveryRow.operational_status)) {
        throw new FulfillmentDomainError(
          'INVALID_TRANSITION',
          `Cannot cancel fulfillment because linked delivery is in status ${deliveryRow.operational_status}. Cancel the courier booking or use the recovery workflow first.`,
        );
      }
      if (deliveryRow.operational_status === 'READY') {
        await sql`update delivery.deliveries set operational_status='CANCELLED', outcome_status='CANCELLED_BEFORE_HANDOVER', version=version+1, updated_at=now() where id=${deliveryRow.id}`.execute(
          transaction,
        );
        await sql`update delivery.cod_collection_instructions set status='CANCELLED' where organization_id=${input.organizationId} and delivery_id=${deliveryRow.id} and status='ACTIVE'`.execute(
          transaction,
        );
      }
    }

    await sql`update fulfillment.fulfillments set status = 'CANCELLED', cancelled_at = now(), version = version + 1, updated_at = now() where id = ${input.fulfillmentId}`.execute(
      transaction,
    );
    await releaseFulfillmentUnitAllocations(transaction, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      fulfillmentId: input.fulfillmentId,
    });
    await completeIdempotency(
      transaction,
      started.recordId!,
      'fulfillment.fulfillment',
      input.fulfillmentId,
      { fulfillmentId: input.fulfillmentId },
    );
    await emit(transaction, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      action: 'fulfillment.fulfillment.cancelled',
      eventType: 'fulfillment.cancelled',
      fulfillmentId: input.fulfillmentId,
    });
    return getFulfillment(transaction, {
      organizationId: input.organizationId,
      fulfillmentId: input.fulfillmentId,
    });
  });
}

/**
 * Published Order→Fulfillment boundary for commercial cancellation.
 * Open warehouse work is cancelled in the caller's transaction. Once any
 * stock has been dispatched, Order cancellation must use the return/delivery
 * recovery workflow instead of pretending the physical movement never happened.
 */
export async function cancelOpenFulfillmentsForOrderInTransaction(
  transaction: Transaction<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId?: string;
    actorType?: 'USER' | 'SYSTEM';
    orderId: string;
  },
): Promise<number> {
  const fulfillments = await sql<{ id: string; status: FulfillmentStatus }>`
    select id, status
    from fulfillment.fulfillments
    where organization_id = ${input.organizationId} and order_id = ${input.orderId}
    order by id
    for update
  `.execute(transaction);
  if (fulfillments.rows.some((fulfillment) => fulfillment.status === 'DISPATCHED'))
    throw new FulfillmentDomainError(
      'INVALID_TRANSITION',
      'Dispatched inventory cannot be cancelled through the Order. Use the delivery or return recovery workflow.',
    );
  const open = fulfillments.rows.filter((fulfillment) => fulfillment.status !== 'CANCELLED');
  for (const fulfillment of open) {
    const delivery = await sql<{
      id: string;
      operational_status: string;
    }>`select id, operational_status from delivery.deliveries
      where organization_id = ${input.organizationId} and fulfillment_id = ${fulfillment.id}
      for update`.execute(transaction);
    const deliveryRow = delivery.rows[0];
    if (deliveryRow) {
      if (!['READY', 'CANCELLED'].includes(deliveryRow.operational_status)) {
        throw new FulfillmentDomainError(
          'INVALID_TRANSITION',
          `Cannot cancel Order fulfillments because delivery ${deliveryRow.id} is in status ${deliveryRow.operational_status}.`,
        );
      }
      if (deliveryRow.operational_status === 'READY') {
        await sql`update delivery.deliveries set operational_status='CANCELLED', outcome_status='CANCELLED_BEFORE_HANDOVER', version=version+1, updated_at=now() where id=${deliveryRow.id}`.execute(
          transaction,
        );
        await sql`update delivery.cod_collection_instructions set status='CANCELLED' where organization_id=${input.organizationId} and delivery_id=${deliveryRow.id} and status='ACTIVE'`.execute(
          transaction,
        );
      }
    }

    await sql`
      update fulfillment.fulfillments
      set status = 'CANCELLED', cancelled_at = now(), version = version + 1, updated_at = now()
      where organization_id = ${input.organizationId} and id = ${fulfillment.id}
    `.execute(transaction);
    await releaseFulfillmentUnitAllocations(transaction, {
      organizationId: input.organizationId,
      actorId: input.actorId ?? 'system',
      fulfillmentId: fulfillment.id,
    });
    await emit(transaction, {
      organizationId: input.organizationId,
      ...(input.actorId ? { actorId: input.actorId } : {}),
      ...(input.actorType ? { actorType: input.actorType } : {}),
      action: 'fulfillment.fulfillment.cancelled',
      eventType: 'fulfillment.cancelled',
      fulfillmentId: fulfillment.id,
      metadata: { orderId: input.orderId, reason: 'ORDER_CANCELLED' },
    });
  }
  return open.length;
}
