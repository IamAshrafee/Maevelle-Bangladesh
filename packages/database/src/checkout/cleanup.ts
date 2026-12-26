import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export interface CheckoutCartCleanupResult {
  readonly expiredDrafts: number;
  readonly purgedDrafts: number;
  readonly purgedGuestSessions: number;
  readonly expiredCarts: number;
  readonly purgedReceipts: number;
}

const DEFAULT_BATCH_LIMIT = 200;

/**
 * Bounded, lock-friendly maintenance pass for ephemeral Cart and Checkout state.
 * Preserves all committed placement receipts and orders permanently; only transitions
 * expired unplaced records and prunes old expired records past retention.
 */
export async function cleanupExpiredCheckoutAndCartState(
  db: Kysely<DatabaseSchema>,
  limit = DEFAULT_BATCH_LIMIT,
): Promise<CheckoutCartCleanupResult> {
  const batchLimit = Math.max(1, Math.min(500, Math.floor(limit)));

  const expiredDraftsResult = await sql<{ count: number }>`
    with due as (
      select organization_id, id
      from orders.checkout_drafts
      where status = 'ACTIVE' and expires_at <= clock_timestamp()
      order by expires_at asc
      limit ${batchLimit}
      for update skip locked
    ),
    updated as (
      update orders.checkout_drafts d
      set status = 'EXPIRED', revision = d.revision + 1, updated_at = clock_timestamp()
      from due
      where d.organization_id = due.organization_id and d.id = due.id
      returning 1
    )
    select count(*)::integer as count from updated
  `.execute(db);

  const purgedDraftsResult = await sql<{ count: number }>`
    with due as (
      select d.organization_id, d.id
      from orders.checkout_drafts d
      where d.status in ('EXPIRED', 'ABANDONED')
        and d.updated_at < clock_timestamp() - interval '30 days'
        and not exists (
          select 1 from orders.checkout_placements p
          where p.organization_id = d.organization_id and p.draft_id = d.id
        )
      order by d.updated_at asc
      limit ${batchLimit}
      for update skip locked
    ),
    deleted as (
      delete from orders.checkout_drafts d
      using due
      where d.organization_id = due.organization_id and d.id = due.id
      returning 1
    )
    select count(*)::integer as count from deleted
  `.execute(db);

  const purgedGuestSessionsResult = await sql<{ count: number }>`
    with due as (
      select s.organization_id, s.id
      from orders.checkout_guest_sessions s
      where (s.expires_at < clock_timestamp() - interval '7 days'
        or s.revoked_at < clock_timestamp() - interval '7 days')
        and not exists (
          select 1 from orders.checkout_drafts d
          where d.organization_id = s.organization_id and d.guest_session_id = s.id
        )
      order by s.expires_at asc
      limit ${batchLimit}
      for update skip locked
    ),
    deleted as (
      delete from orders.checkout_guest_sessions s
      using due
      where s.organization_id = due.organization_id and s.id = due.id
      returning 1
    )
    select count(*)::integer as count from deleted
  `.execute(db);

  const expiredCartsResult = await sql<{ count: number }>`
    with due as (
      select id
      from cart.carts
      where status = 'ACTIVE' and expires_at <= clock_timestamp()
      order by expires_at asc
      limit ${batchLimit}
      for update skip locked
    ),
    updated as (
      update cart.carts c
      set status = 'EXPIRED', updated_at = clock_timestamp()
      from due
      where c.id = due.id
      returning 1
    )
    select count(*)::integer as count from updated
  `.execute(db);

  const purgedReceiptsResult = await sql<{ count: number }>`
    with due as (
      select id
      from platform.idempotency_records
      where expires_at is not null
        and expires_at < clock_timestamp() - interval '14 days'
        and status in ('SUCCEEDED', 'FAILED')
      order by expires_at asc
      limit ${batchLimit}
      for update skip locked
    ),
    deleted as (
      delete from platform.idempotency_records r
      using due
      where r.id = due.id
      returning 1
    )
    select count(*)::integer as count from deleted
  `.execute(db);

  return {
    expiredDrafts: expiredDraftsResult.rows[0]?.count ?? 0,
    purgedDrafts: purgedDraftsResult.rows[0]?.count ?? 0,
    purgedGuestSessions: purgedGuestSessionsResult.rows[0]?.count ?? 0,
    expiredCarts: expiredCartsResult.rows[0]?.count ?? 0,
    purgedReceipts: purgedReceiptsResult.rows[0]?.count ?? 0,
  };
}
