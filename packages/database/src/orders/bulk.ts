import { sql, type Kysely } from 'kysely';

import type { DatabaseSchema } from '../index.js';
import { assignTagToOrder, removeTagFromOrder, updateOrderStatus } from './lifecycle.js';
import { OrderDomainError } from './types.js';

export interface BulkOrderActionItemResult {
  readonly orderId: string;
  readonly orderReference?: string;
  readonly ok: boolean;
  readonly code?: string;
  readonly message?: string;
}

export interface BulkOrderActionResult {
  readonly succeeded: number;
  readonly failed: number;
  readonly results: readonly BulkOrderActionItemResult[];
}

const MAX_BULK_CONFIRM = 50;
const MAX_BULK_TAG = 100;

/**
 * Confirms multiple orders one by one through the authoritative
 * `updateOrderStatus` transition so optimistic concurrency, audit logs, and
 * outbox events remain strictly enforced for every order.
 */
export async function bulkConfirmOrders(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    orders: readonly { readonly orderId: string; readonly expectedVersion: number }[];
    reason?: string;
  },
): Promise<BulkOrderActionResult> {
  if (input.orders.length === 0) {
    throw new OrderDomainError('VALIDATION_FAILED', 'Select at least one order to confirm.');
  }
  if (input.orders.length > MAX_BULK_CONFIRM) {
    throw new OrderDomainError(
      'VALIDATION_FAILED',
      `At most ${MAX_BULK_CONFIRM} orders can be confirmed in one batch.`,
    );
  }

  const uniqueIds = Array.from(new Set(input.orders.map((o) => o.orderId)));
  const refRows = await sql<{ id: string; ref: string }>`
    select id, coalesce(display_reference, order_number) as ref
    from orders.orders
    where organization_id = ${input.organizationId}
      and id = any(${uniqueIds}::uuid[])
  `.execute(db);
  const refById = new Map(refRows.rows.map((r) => [r.id, r.ref]));

  const seen = new Set<string>();
  const results: BulkOrderActionItemResult[] = [];
  let succeeded = 0;
  let failed = 0;

  for (const item of input.orders) {
    if (seen.has(item.orderId)) continue;
    seen.add(item.orderId);
    const orderReference = refById.get(item.orderId);
    try {
      await updateOrderStatus(db, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        orderId: item.orderId,
        expectedVersion: item.expectedVersion,
        nextStatus: 'CONFIRMED',
        ...(input.reason ? { reason: input.reason } : {}),
      });
      succeeded += 1;
      results.push({
        orderId: item.orderId,
        ...(orderReference ? { orderReference } : {}),
        ok: true,
      });
    } catch (caught) {
      failed += 1;
      if (caught instanceof OrderDomainError) {
        results.push({
          orderId: item.orderId,
          ...(orderReference ? { orderReference } : {}),
          ok: false,
          code: caught.code,
          message: caught.message,
        });
      } else {
        throw caught;
      }
    }
  }

  return { succeeded, failed, results };
}

/**
 * Assigns or removes a tag across multiple orders through the authoritative
 * tag operations so org isolation and audit entries are preserved.
 */
export async function bulkUpdateOrderTags(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    orderIds: readonly string[];
    tagId: string;
    operation: 'ASSIGN' | 'REMOVE';
  },
): Promise<BulkOrderActionResult> {
  const uniqueIds = Array.from(new Set(input.orderIds));
  if (uniqueIds.length === 0) {
    throw new OrderDomainError('VALIDATION_FAILED', 'Select at least one order.');
  }
  if (uniqueIds.length > MAX_BULK_TAG) {
    throw new OrderDomainError(
      'VALIDATION_FAILED',
      `At most ${MAX_BULK_TAG} orders can be updated in one batch.`,
    );
  }

  const results: BulkOrderActionItemResult[] = [];
  let succeeded = 0;
  let failed = 0;

  for (const orderId of uniqueIds) {
    try {
      if (input.operation === 'ASSIGN') {
        await assignTagToOrder(db, {
          organizationId: input.organizationId,
          orderId,
          tagId: input.tagId,
          actorId: input.actorId,
        });
      } else {
        await removeTagFromOrder(db, {
          organizationId: input.organizationId,
          orderId,
          tagId: input.tagId,
          actorId: input.actorId,
        });
      }
      succeeded += 1;
      results.push({ orderId, ok: true });
    } catch (caught) {
      failed += 1;
      if (caught instanceof OrderDomainError) {
        results.push({
          orderId,
          ok: false,
          code: caught.code,
          message: caught.message,
        });
      } else {
        throw caught;
      }
    }
  }

  return { succeeded, failed, results };
}
