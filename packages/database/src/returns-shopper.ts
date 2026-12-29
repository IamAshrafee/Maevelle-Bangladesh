import { sql, type Kysely } from 'kysely';
import type {
  ShopperCreateReturnRequestDto,
  ShopperCreateReturnResponseDto,
  ShopperReturnEligibilityDto,
  ShopperReturnEligibilityLineDto,
  ShopperReturnExchangeOptionDto,
  ShopperReturnIneligibilityReason,
  ShopperReturnReasonCode,
  ShopperReturnResolution,
} from '@maevelle/contracts';
import type { DatabaseSchema } from './index.js';
import type { ShopperPrincipal } from './shopper.js';
import {
  formatPublicThumbnailUrl,
  liveLineMediaLateralSql,
} from './checkout/order-line-media.js';
import { ownedShopperOrders } from './checkout/shopper-order-history.js';
import { appendAuditEvent, claimIdempotencyRecord, IdempotencyKeyReuseError } from './platform.js';
import { ReturnDomainError } from './returns.js';

export const RETURN_WINDOW_DAYS = 7;

const ALLOWED_REASONS = new Set<ShopperReturnReasonCode>([
  'WRONG_SIZE',
  'DAMAGED_ON_ARRIVAL',
  'DEFECTIVE',
  'WRONG_ITEM_SENT',
  'QUALITY_NOT_EXPECTED',
  'CUSTOMER_CHANGED_MIND',
  'OTHER',
]);

const ALLOWED_RESOLUTIONS = new Set<ShopperReturnResolution>([
  'EXCHANGE',
  'REFUND',
  'STORE_CREDIT',
]);

type ShopperAccountOwner = ShopperPrincipal & { kind: 'ACCOUNT'; sessionKeyHash: string };

function formatVariantOptionLabel(optionSnapshot: unknown): string | null {
  if (!Array.isArray(optionSnapshot) || optionSnapshot.length === 0) return null;
  const parts = optionSnapshot
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const obj = entry as { value?: unknown; label?: unknown; name?: unknown };
      const v = typeof obj.value === 'string' ? obj.value : typeof obj.label === 'string' ? obj.label : null;
      return v?.trim() || null;
    })
    .filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(' / ') : null;
}

const lineMediaLateralSql = liveLineMediaLateralSql;

function windowDeadlineIso(deliveredAtIso: string | null): string | null {
  if (!deliveredAtIso) return null;
  const parsed = Date.parse(deliveredAtIso);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed + RETURN_WINDOW_DAYS * 86_400_000).toISOString();
}

async function loadExchangeOptionsByProduct(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  productIds: readonly string[],
): Promise<Map<string, ShopperReturnExchangeOptionDto[]>> {
  const result = new Map<string, ShopperReturnExchangeOptionDto[]>();
  const uniqueIds = Array.from(new Set(productIds.filter(Boolean)));
  if (uniqueIds.length === 0) return result;

  const rows = await sql<{
    product_id: string;
    variant_id: string;
    sku: string;
    option_label: string | null;
    in_stock: boolean;
  }>`
    select
      v.product_id::text,
      v.id::text as variant_id,
      v.sku,
      (
        select string_agg(ov.display_value, ' / ' order by po.position, po.id, ov.position, ov.id)
        from catalog.variant_option_values vov
        join catalog.product_option_values ov on ov.id = vov.option_value_id and ov.organization_id = v.organization_id
        join catalog.product_option_axes po on po.id = ov.option_axis_id and po.organization_id = v.organization_id
        where vov.organization_id = v.organization_id and vov.variant_id = v.id
      ) as option_label,
      exists (
        select 1
        from inventory.inventory_levels lvl
        join inventory.inventory_items ii on ii.id = lvl.inventory_item_id and ii.organization_id = lvl.organization_id
        where lvl.organization_id = v.organization_id
          and ii.variant_id = v.id
          and (lvl.sellable_quantity - lvl.reserved_quantity) > 0
      ) as in_stock
    from catalog.product_variants v
    where v.organization_id = ${organizationId}::uuid
      and v.product_id = any(${uniqueIds}::uuid[])
      and v.status = 'ACTIVE'
    order by v.product_id, v.created_at asc, v.id asc
  `.execute(db);

  for (const row of rows.rows) {
    const list = result.get(row.product_id) ?? [];
    list.push({
      variantId: row.variant_id,
      sku: row.sku,
      label: row.option_label?.trim() || row.sku,
      inStock: Boolean(row.in_stock),
    });
    result.set(row.product_id, list);
  }
  return result;
}

/**
 * Evaluates self-service return/exchange eligibility for an authenticated shopper's order.
 * Reservations include BOTH pending requested quantities and approved authorized quantities
 * (excluding CANCELLED and REJECTED cases) so shoppers cannot submit duplicate requests.
 */
export async function getShopperReturnEligibility(
  db: Kysely<DatabaseSchema>,
  owner: ShopperAccountOwner,
  orderId: string,
): Promise<ShopperReturnEligibilityDto> {
  const orderRow = await sql<{
    id: string;
    order_status: string;
    latest_delivered_at: string | null;
  }>`
    select
      o.id::text,
      o.order_status,
      (
        select max(d.delivered_at)::text
        from delivery.deliveries d
        where d.organization_id = o.organization_id
          and d.order_id = o.id
          and d.outcome_status = 'DELIVERED'
      ) as latest_delivered_at
    ${ownedShopperOrders(owner)}
      and o.id = ${orderId}::uuid
    limit 1
  `.execute(db);

  const order = orderRow.rows[0];
  if (!order) {
    throw new ReturnDomainError('NOT_FOUND', 'Order was not found.');
  }

  if (order.order_status === 'CANCELLED') {
    return {
      eligible: false,
      windowDays: RETURN_WINDOW_DAYS,
      windowEndsAt: null,
      reason: 'ORDER_CANCELLED',
      lines: [],
    };
  }

  const windowEndsAt = windowDeadlineIso(order.latest_delivered_at);
  if (!order.latest_delivered_at || !windowEndsAt) {
    return {
      eligible: false,
      windowDays: RETURN_WINDOW_DAYS,
      windowEndsAt: null,
      reason: 'NOT_DELIVERED',
      lines: [],
    };
  }

  const expired = Date.parse(windowEndsAt) < Date.now();

  const lineRows = await sql<{
    order_line_id: string;
    product_id: string | null;
    product_handle: string | null;
    variant_id: string | null;
    title: string;
    option_snapshot: unknown;
    asset_id: string | null;
    rendition_version: string | null;
    delivered_qty: string;
    reserved_qty: string;
  }>`
    select
      line.id::text as order_line_id,
      line.product_id::text,
      product.handle as product_handle,
      line.variant_id::text,
      coalesce(line.product_title_snapshot, product.title) as title,
      line.option_snapshot,
      media.asset_id,
      media.rendition_version,
      coalesce((
        select sum(dl.delivered_quantity)
        from delivery.delivery_lines dl
        join delivery.deliveries d
          on d.id = dl.delivery_id and d.organization_id = dl.organization_id
        where dl.organization_id = line.organization_id
          and d.order_id = line.order_id
          and d.outcome_status = 'DELIVERED'
          and dl.order_line_id = line.id
      ), 0)::text as delivered_qty,
      coalesce((
        select sum(
          case
            when rc.authorization_status = 'PENDING' then rl.requested_quantity
            else rl.authorized_quantity
          end
        )
        from returns.return_lines rl
        join returns.return_cases rc
          on rc.id = rl.return_case_id and rc.organization_id = rl.organization_id
        where rl.organization_id = line.organization_id
          and rl.order_id = line.order_id
          and rl.order_line_id = line.id
          and rc.case_status <> 'CANCELLED'
          and rc.authorization_status <> 'REJECTED'
      ), 0)::text as reserved_qty
    from orders.order_lines line
    left join catalog.products product
      on product.id = line.product_id
      and product.organization_id = line.organization_id
      and product.status = 'ACTIVE'
      and product.publication_status = 'PUBLISHED'
    ${lineMediaLateralSql}
    where line.organization_id = ${owner.organizationId}::uuid
      and line.order_id = ${orderId}::uuid
      and line.cancelled_at is null
    order by line.created_at asc, line.id asc
  `.execute(db);

  const productIds = lineRows.rows
    .map((row) => row.product_id)
    .filter((id): id is string => Boolean(id));
  const exchangeOptionsMap = await loadExchangeOptionsByProduct(
    db,
    owner.organizationId,
    productIds,
  );

  const lines: ShopperReturnEligibilityLineDto[] = lineRows.rows
    .map((row) => {
      const deliveredQuantity = Math.max(0, Math.floor(Number(row.delivered_qty) || 0));
      const reservedQuantity = Math.max(0, Math.floor(Number(row.reserved_qty) || 0));
      const eligibleQuantity = Math.max(0, deliveredQuantity - reservedQuantity);
      return {
        orderLineId: row.order_line_id,
        productId: row.product_id,
        productHandle: row.product_handle,
        currentVariantId: row.variant_id,
        title: row.title,
        variantLabel: formatVariantOptionLabel(row.option_snapshot),
        thumbnailUrl: formatPublicThumbnailUrl(row.asset_id, row.rendition_version),
        deliveredQuantity,
        reservedQuantity,
        eligibleQuantity,
        exchangeOptions: row.product_id
          ? (exchangeOptionsMap.get(row.product_id) ?? []).filter(
              (option) => option.variantId !== row.variant_id,
            )
          : [],
      };
    })
    .filter((line) => line.deliveredQuantity > 0);

  let reason: ShopperReturnIneligibilityReason | null = null;
  if (expired) {
    reason = 'WINDOW_EXPIRED';
  } else if (lines.length === 0) {
    reason = 'NOT_DELIVERED';
  } else if (lines.every((line) => line.eligibleQuantity <= 0)) {
    reason = 'ALREADY_REQUESTED';
  }

  return {
    eligible: reason === null,
    windowDays: RETURN_WINDOW_DAYS,
    windowEndsAt,
    reason,
    lines,
  };
}

/**
 * Creates a PENDING self-service CUSTOMER_RETURN request directly inside returns.return_cases
 * with FOR UPDATE order locking, idempotency, pending-qty reservation guard, and outbox event.
 */
export async function createShopperReturnRequest(
  db: Kysely<DatabaseSchema>,
  owner: ShopperAccountOwner,
  input: ShopperCreateReturnRequestDto,
  idempotencyKey: string,
): Promise<ShopperCreateReturnResponseDto> {
  if (!ALLOWED_REASONS.has(input.reasonCode)) {
    throw new ReturnDomainError('VALIDATION_FAILED', 'Please select a valid return reason.');
  }
  if (!ALLOWED_RESOLUTIONS.has(input.preferredResolution)) {
    throw new ReturnDomainError('VALIDATION_FAILED', 'Please select a valid preferred resolution.');
  }
  if (!input.lines || input.lines.length === 0) {
    throw new ReturnDomainError('VALIDATION_FAILED', 'Select at least one delivered item.');
  }
  const customerNote = input.customerNote?.trim().slice(0, 1000) || null;

  return db.transaction().execute(async (tx) => {
    let claimRecordId: string | undefined;
    try {
      const record = await claimIdempotencyRecord(tx, {
        organizationId: owner.organizationId,
        principalType: 'USER',
        principalId: owner.userId,
        operationType: 'returns.shopper_create',
        idempotencyKey,
        requestFingerprint: JSON.stringify({
          orderId: input.orderId,
          reasonCode: input.reasonCode,
          preferredResolution: input.preferredResolution,
          customerNote,
          lines: input.lines,
        }),
      });
      if (!record.created) {
        const existingRecord = await sql<{ status: string; result_entity_id: string | null }>`
          select status, result_entity_id::text
          from platform.idempotency_records
          where id = ${record.id}::uuid
        `.execute(tx);
        if (existingRecord.rows[0]?.status === 'SUCCEEDED' && existingRecord.rows[0].result_entity_id) {
          const existing = await sql<{ id: string; return_number: string }>`
            select id::text, return_number
            from returns.return_cases
            where organization_id = ${owner.organizationId}::uuid
              and id = ${existingRecord.rows[0].result_entity_id}::uuid
            limit 1
          `.execute(tx);
          if (existing.rows[0]) {
            return { id: existing.rows[0].id, returnNumber: existing.rows[0].return_number };
          }
        }
        throw new ReturnDomainError('CONFLICT', 'The same return request is already in progress.');
      }
      claimRecordId = record.id;
    } catch (error) {
      if (error instanceof IdempotencyKeyReuseError) {
        throw new ReturnDomainError('CONFLICT', error.message);
      }
      throw error;
    }

    // Lock the owned order to serialize concurrent double-submits safely.
    const orderRow = await sql<{
      id: string;
      customer_id: string;
      order_status: string;
      order_number: string;
      is_gift: boolean;
    }>`
      select o.id::text, o.customer_id::text, o.order_status, o.order_number, o.is_gift
      ${ownedShopperOrders(owner)}
        and o.id = ${input.orderId}::uuid
      for update of o
    `.execute(tx);
    const order = orderRow.rows[0];
    if (!order) {
      throw new ReturnDomainError('NOT_FOUND', 'Order was not found.');
    }
    if (order.order_status === 'CANCELLED') {
      throw new ReturnDomainError('CONFLICT', 'Cancelled orders are not eligible for return.');
    }

    const deliveryWindow = await sql<{ latest_delivered_at: string | null }>`
      select max(delivered_at)::text as latest_delivered_at
      from delivery.deliveries
      where organization_id = ${owner.organizationId}::uuid
        and order_id = ${order.id}::uuid
        and outcome_status = 'DELIVERED'
    `.execute(tx);
    const deadlineIso = windowDeadlineIso(deliveryWindow.rows[0]?.latest_delivered_at ?? null);
    if (!deadlineIso) {
      throw new ReturnDomainError('CONFLICT', 'This order has not been delivered yet.');
    }
    if (Date.parse(deadlineIso) < Date.now()) {
      throw new ReturnDomainError(
        'CONFLICT',
        `The ${RETURN_WINDOW_DAYS}-day return/exchange window has ended for this order.`,
      );
    }

    // Validate unique orderLineIds in the submission.
    const seenLineIds = new Set<string>();
    const resolvedLines: Array<{
      orderLineId: string;
      fulfillmentLineId: string;
      deliveryLineId: string;
      quantity: number;
      requestedVariantId: string | null;
      requestedVariantLabel: string | null;
    }> = [];

    for (const lineInput of input.lines) {
      const qty = Math.floor(Number(lineInput.quantity));
      if (!Number.isFinite(qty) || qty < 1) {
        throw new ReturnDomainError('VALIDATION_FAILED', 'Return quantity must be at least 1.');
      }
      if (seenLineIds.has(lineInput.orderLineId)) {
        throw new ReturnDomainError('VALIDATION_FAILED', 'Duplicate order line in return request.');
      }
      seenLineIds.add(lineInput.orderLineId);

      const lineRow = await sql<{ id: string; product_id: string | null }>`
        select id::text, product_id::text
        from orders.order_lines
        where organization_id = ${owner.organizationId}::uuid
          and order_id = ${order.id}::uuid
          and id = ${lineInput.orderLineId}::uuid
          and cancelled_at is null
        limit 1
      `.execute(tx);
      const orderLine = lineRow.rows[0];
      if (!orderLine) {
        throw new ReturnDomainError('NOT_FOUND', 'Order item was not found.');
      }

      const delivered = await sql<{ qty: string }>`
        select coalesce(sum(dl.delivered_quantity), 0)::text as qty
        from delivery.delivery_lines dl
        join delivery.deliveries d
          on d.id = dl.delivery_id and d.organization_id = dl.organization_id
        where dl.organization_id = ${owner.organizationId}::uuid
          and d.order_id = ${order.id}::uuid
          and d.outcome_status = 'DELIVERED'
          and dl.order_line_id = ${orderLine.id}::uuid
      `.execute(tx);
      const reserved = await sql<{ qty: string }>`
        select coalesce(sum(
          case
            when rc.authorization_status = 'PENDING' then rl.requested_quantity
            else rl.authorized_quantity
          end
        ), 0)::text as qty
        from returns.return_lines rl
        join returns.return_cases rc
          on rc.id = rl.return_case_id and rc.organization_id = rl.organization_id
        where rl.organization_id = ${owner.organizationId}::uuid
          and rl.order_id = ${order.id}::uuid
          and rl.order_line_id = ${orderLine.id}::uuid
          and rc.case_status <> 'CANCELLED'
          and rc.authorization_status <> 'REJECTED'
      `.execute(tx);

      const deliveredQty = Number(delivered.rows[0]?.qty ?? 0);
      const reservedQty = Number(reserved.rows[0]?.qty ?? 0);
      if (qty + reservedQty > deliveredQty) {
        throw new ReturnDomainError(
          'CONFLICT',
          'Requested quantity exceeds remaining delivered quantity eligible for return.',
        );
      }

      const physicalRows = await sql<{
        id: string;
        fulfillment_line_id: string;
        delivered_quantity: string;
      }>`
        select dl.id::text, dl.fulfillment_line_id::text, dl.delivered_quantity::text
        from delivery.delivery_lines dl
        join delivery.deliveries d
          on d.id = dl.delivery_id and d.organization_id = dl.organization_id
        where dl.organization_id = ${owner.organizationId}::uuid
          and d.order_id = ${order.id}::uuid
          and dl.order_line_id = ${orderLine.id}::uuid
          and d.outcome_status = 'DELIVERED'
        order by dl.created_at asc, dl.id asc
        for update of dl
      `.execute(tx);
      if (physicalRows.rows.length === 0) {
        throw new ReturnDomainError('CONFLICT', 'Item does not have a delivered shipment line.');
      }

      // Compute already-reserved quantities per physical delivery_line_id so partial-delivery
      // splits never bind more requested quantity than a single delivery line shipped (#4).
      const reservedByDeliveryLine = new Map<string, number>();
      const reservedLines = await sql<{ delivery_line_id: string; qty: string }>`
        select rl.delivery_line_id::text,
          coalesce(sum(
            case
              when rc.authorization_status = 'PENDING' then rl.requested_quantity
              else rl.authorized_quantity
            end
          ), 0)::text as qty
        from returns.return_lines rl
        join returns.return_cases rc
          on rc.id = rl.return_case_id and rc.organization_id = rl.organization_id
        where rl.organization_id = ${owner.organizationId}::uuid
          and rl.order_id = ${order.id}::uuid
          and rl.order_line_id = ${orderLine.id}::uuid
          and rl.delivery_line_id is not null
          and rc.case_status <> 'CANCELLED'
          and rc.authorization_status <> 'REJECTED'
        group by rl.delivery_line_id
      `.execute(tx);
      for (const r of reservedLines.rows) {
        reservedByDeliveryLine.set(r.delivery_line_id, Number(r.qty) || 0);
      }

      let requestedVariantId: string | null = null;
      let requestedVariantLabel: string | null = null;
      if (input.preferredResolution === 'EXCHANGE' && lineInput.requestedVariantId) {
        if (!orderLine.product_id) {
          throw new ReturnDomainError(
            'VALIDATION_FAILED',
            'Selected exchange option is not available for this product.',
          );
        }
        const variantRow = await sql<{ id: string; sku: string; option_label: string | null }>`
          select
            v.id::text,
            v.sku,
            (
              select string_agg(ov.display_value, ' / ' order by po.position, po.id, ov.position, ov.id)
              from catalog.variant_option_values vov
              join catalog.product_option_values ov on ov.id = vov.option_value_id and ov.organization_id = v.organization_id
              join catalog.product_option_axes po on po.id = ov.option_axis_id and po.organization_id = v.organization_id
              where vov.organization_id = v.organization_id and vov.variant_id = v.id
            ) as option_label
          from catalog.product_variants v
          where v.organization_id = ${owner.organizationId}::uuid
            and v.id = ${lineInput.requestedVariantId}::uuid
            and v.product_id = ${orderLine.product_id}::uuid
            and v.status = 'ACTIVE'
          limit 1
        `.execute(tx);
        if (!variantRow.rows[0]) {
          throw new ReturnDomainError(
            'VALIDATION_FAILED',
            'Selected exchange option is not available for this product.',
          );
        }
        requestedVariantId = variantRow.rows[0].id;
        requestedVariantLabel = variantRow.rows[0].option_label?.trim() || variantRow.rows[0].sku;
      }

      let remainingToAllocate = qty;
      for (const phys of physicalRows.rows) {
        if (remainingToAllocate <= 0) break;
        const alreadyUsed = reservedByDeliveryLine.get(phys.id) ?? 0;
        const availableOnPhys = Math.max(0, (Number(phys.delivered_quantity) || 0) - alreadyUsed);
        if (availableOnPhys <= 0) continue;
        const take = Math.min(remainingToAllocate, availableOnPhys);
        resolvedLines.push({
          orderLineId: orderLine.id,
          fulfillmentLineId: phys.fulfillment_line_id,
          deliveryLineId: phys.id,
          quantity: take,
          requestedVariantId,
          requestedVariantLabel,
        });
        remainingToAllocate -= take;
      }
      if (remainingToAllocate > 0) {
        throw new ReturnDomainError(
          'CONFLICT',
          'Requested quantity exceeds remaining delivered quantity across shipments.',
        );
      }
    }

    const returnNumber = `RET-${new Date().getUTCFullYear()}-${crypto.randomUUID().slice(0, 12).toUpperCase()}`;
    const created = await sql<{ id: string }>`
      insert into returns.return_cases (
        organization_id, return_number, case_type, order_id, customer_id,
        reason_code, reason_text, customer_note, origin_channel, preferred_resolution,
        created_by_actor_id
      ) values (
        ${owner.organizationId}::uuid, ${returnNumber}, 'CUSTOMER_RETURN',
        ${order.id}::uuid, ${order.customer_id}::uuid,
        ${input.reasonCode}, null, ${customerNote},
        'STOREFRONT_ACCOUNT', ${input.preferredResolution},
        ${owner.userId}::uuid
      )
      returning id::text
    `.execute(tx);
    const id = created.rows[0]!.id;

    for (const line of resolvedLines) {
      await sql`
        insert into returns.return_lines (
          organization_id, return_case_id, order_id, order_line_id,
          fulfillment_line_id, delivery_line_id, requested_quantity,
          requested_variant_id, requested_variant_label
        ) values (
          ${owner.organizationId}::uuid, ${id}::uuid, ${order.id}::uuid,
          ${line.orderLineId}::uuid, ${line.fulfillmentLineId}::uuid,
          ${line.deliveryLineId}::uuid, ${line.quantity}::numeric,
          ${line.requestedVariantId}::uuid, ${line.requestedVariantLabel}
        )
      `.execute(tx);
    }

    if (claimRecordId) {
      await sql`
        update platform.idempotency_records
        set status = 'SUCCEEDED',
            result_entity_type = 'returns.return_case',
            result_entity_id = ${id}::uuid,
            safe_response = ${JSON.stringify({ id, returnNumber })}::jsonb,
            completed_at = now()
        where id = ${claimRecordId}::uuid
      `.execute(tx);
    }

    await appendAuditEvent(tx, {
      organizationId: owner.organizationId,
      actorType: 'USER',
      actorId: owner.userId,
      action: 'returns.shopper_request.created',
      targetType: 'returns.return_case',
      targetId: id,
    });

    await sql`
      insert into platform.outbox_events (
        organization_id, event_type, event_version, aggregate_type,
        aggregate_id, aggregate_version, payload, occurred_at
      ) values (
        ${owner.organizationId}::uuid, 'returns.request.submitted', 1, 'returns.return_case',
        ${id}::uuid, 1,
        ${JSON.stringify({
          returnCaseId: id,
          returnNumber,
          orderId: order.id,
          orderNumber: order.order_number,
          customerId: order.customer_id,
          isGift: Boolean(order.is_gift),
          reasonCode: input.reasonCode,
          preferredResolution: input.preferredResolution,
          customerNote,
        })}::jsonb,
        now()
      )
    `.execute(tx);

    return { id, returnNumber };
  });
}

/**
 * Allows a shopper to cancel their own return/exchange request strictly while PENDING.
 * Uses optimistic concurrency on version so racing with an Admin decision returns 409.
 */
export async function cancelShopperReturnRequest(
  db: Kysely<DatabaseSchema>,
  owner: ShopperAccountOwner,
  returnCaseId: string,
  expectedVersion: number,
  reason?: string | null,
): Promise<{ id: string; status: 'CANCELLED' }> {
  return db.transaction().execute(async (tx) => {
    const target = await sql<{
      id: string;
      case_status: string;
      authorization_status: string;
      version: string;
    }>`
      select rc.id::text, rc.case_status, rc.authorization_status, rc.version::text
      from returns.return_cases rc
      join orders.checkout_drafts draft
        on draft.organization_id = rc.organization_id
      join orders.checkout_placements p
        on p.organization_id = draft.organization_id and p.draft_id = draft.id
      join orders.orders o
        on o.organization_id = p.organization_id and o.id = p.order_id
        and o.checkout_draft_id = draft.id and o.id = rc.order_id
      where rc.organization_id = ${owner.organizationId}::uuid
        and rc.id = ${returnCaseId}::uuid
        and rc.case_type = 'CUSTOMER_RETURN'
        and draft.owner_account_id = ${owner.accountId}::uuid
        and draft.owner_user_id = ${owner.userId}::uuid
        and draft.owner_customer_id = ${owner.customerId}::uuid
        and draft.status = 'COMMITTED'
      for update of rc
    `.execute(tx);

    const row = target.rows[0];
    if (!row) {
      throw new ReturnDomainError('NOT_FOUND', 'Return request was not found.');
    }
    if (Number(row.version) !== expectedVersion) {
      throw new ReturnDomainError(
        'CONFLICT',
        'This return request was just updated. Please refresh and try again.',
      );
    }
    if (row.case_status !== 'OPEN' || row.authorization_status !== 'PENDING') {
      throw new ReturnDomainError(
        'CONFLICT',
        'Only pending return requests awaiting review can be cancelled.',
      );
    }

    const cleanReason = reason?.trim().slice(0, 300) || 'Cancelled by customer';
    await sql`
      update returns.return_cases
      set case_status = 'CANCELLED',
          transport_status = 'CANCELLED',
          cancelled_at = now(),
          cancellation_reason = ${cleanReason},
          updated_at = now(),
          version = version + 1
      where organization_id = ${owner.organizationId}::uuid
        and id = ${returnCaseId}::uuid
    `.execute(tx);

    await appendAuditEvent(tx, {
      organizationId: owner.organizationId,
      actorType: 'USER',
      actorId: owner.userId,
      action: 'returns.shopper_request.cancelled',
      targetType: 'returns.return_case',
      targetId: returnCaseId,
    });

    return { id: returnCaseId, status: 'CANCELLED' };
  });
}
