import { sql, type Kysely } from 'kysely';

import type { OrderWorkspaceLine } from '@maevelle/contracts';

import type { DatabaseSchema } from '../../index.js';

export async function loadOrderLineReviewStates(
  db: Kysely<DatabaseSchema>,
  input: { readonly organizationId: string; readonly orderId: string },
): Promise<ReadonlyMap<string, NonNullable<OrderWorkspaceLine['reviewState']>>> {
  const result = await sql<{
    order_line_id: string;
    token_id: string | null;
    invitation_sent_at: Date | null;
    review_id: string | null;
    lifecycle_status: string | null;
    visibility_status: string | null;
    withdrawn_at: Date | null;
    rating: number | null;
    moderation_status: string | null;
    submitted_at: Date | null;
  }>`
    select
      ol.id as order_line_id,
      tok.id as token_id,
      tok.invitation_sent_at,
      rev.id as review_id,
      rev.lifecycle_status,
      rev.visibility_status,
      rev.withdrawn_at,
      rr.rating,
      rr.moderation_status,
      rr.submitted_at
    from orders.order_lines ol
    left join lateral (
      select id, invitation_sent_at
      from reviews.review_access_tokens
      where organization_id = ol.organization_id and order_line_id = ol.id
      order by created_at desc
      limit 1
    ) tok on true
    left join reviews.reviews rev
      on rev.organization_id = ol.organization_id and rev.verification_order_line_id = ol.id
    left join lateral (
      select rating, moderation_status, submitted_at
      from reviews.review_revisions
      where organization_id = ol.organization_id and review_id = rev.id
      order by revision_number desc
      limit 1
    ) rr on rev.id is not null
    where ol.organization_id = ${input.organizationId} and ol.order_id = ${input.orderId}
  `.execute(db);

  const map = new Map<string, NonNullable<OrderWorkspaceLine['reviewState']>>();
  for (const row of result.rows) {
    let status: NonNullable<OrderWorkspaceLine['reviewState']>['status'] = 'NOT_INVITED';
    if (row.withdrawn_at) status = 'WITHDRAWN';
    else if (row.visibility_status === 'PUBLISHED') status = 'PUBLISHED';
    else if (row.review_id) status = 'SUBMITTED';
    else if (row.invitation_sent_at || row.token_id) status = 'INVITED';

    map.set(row.order_line_id, {
      status,
      rating: row.rating,
      reviewId: row.review_id,
      moderationStatus: row.moderation_status,
      submittedAt: row.submitted_at ? row.submitted_at.toISOString() : null,
    });
  }
  return map;
}
