import { sql, type Kysely } from 'kysely';

import type { OrderWorkspaceCustomerContext } from '@maevelle/contracts';

import type { DatabaseSchema } from '../../index.js';

export async function loadOrderCustomerContext(
  db: Kysely<DatabaseSchema>,
  input: {
    readonly organizationId: string;
    readonly customerId: string | null;
    readonly displayName: string;
    readonly phone: string;
    readonly email: string | null;
  },
): Promise<OrderWorkspaceCustomerContext> {
  if (!input.customerId) {
    return {
      customerId: null,
      customerNumber: null,
      displayReference: null,
      displayName: input.displayName,
      phone: input.phone,
      email: input.email,
      piiMasked: false,
      lifecycleStage: null,
      relationshipStatus: null,
      totalOrders: 1,
      lifetimeNetAmount: null,
      firstOrderAt: null,
      lastOrderAt: null,
      deliveredOrders: 0,
      failedOrRtoOrders: 0,
      deliverySuccessRate: null,
      activeRestrictions: [],
      segments: [],
      recentConversations: [],
    };
  }

  const canonicalRes = await sql<{
    id: string;
    customer_number: string;
    display_reference: string | null;
    lifecycle_stage: string | null;
    relationship_status: string | null;
  }>`
    select c.id, c.customer_number, c.display_reference, c.lifecycle_stage, c.relationship_status
    from customers.customers c
    where c.organization_id = ${input.organizationId}
      and c.id = coalesce(
        (select canonical_customer_id from customers.customers
         where organization_id = ${input.organizationId} and id = ${input.customerId}),
        ${input.customerId}::uuid
      )
    limit 1
  `.execute(db);

  const canonical = canonicalRes.rows[0];
  const canonicalId = canonical?.id ?? input.customerId;

  const [factsRes, deliveryOutcomeRes, restrictionsRes, segmentsRes, conversationsRes] =
    await Promise.all([
      sql<{
        order_count: string;
        lifetime_net_amount: string;
        first_order_at: Date | null;
        last_order_at: Date | null;
      }>`
        select
          count(*) filter (where o.order_status <> 'CANCELLED')::text as order_count,
          coalesce(sum(o.total_amount) filter (where o.order_status <> 'CANCELLED'), 0)::text as lifetime_net_amount,
          min(o.created_at) filter (where o.order_status <> 'CANCELLED') as first_order_at,
          max(o.created_at) filter (where o.order_status <> 'CANCELLED') as last_order_at
        from orders.orders o
        left join customers.customers c
          on c.organization_id = o.organization_id and c.id = o.customer_id
        where o.organization_id = ${input.organizationId}
          and coalesce(c.canonical_customer_id, o.customer_id) = ${canonicalId}
      `.execute(db),
      sql<{ delivered_count: string; failed_count: string }>`
        select
          count(*) filter (where d.outcome_status = 'DELIVERED')::text as delivered_count,
          count(*) filter (
            where d.outcome_status in ('FAILED', 'LOST', 'DAMAGED', 'RETURNED_TO_ORIGIN')
              or d.operational_status in ('RTO_INITIATED', 'RETURNING', 'RETURNED_TO_ORIGIN')
          )::text as failed_count
        from delivery.deliveries d
        join orders.orders o
          on o.organization_id = d.organization_id and o.id = d.order_id
        left join customers.customers c
          on c.organization_id = o.organization_id and c.id = o.customer_id
        where d.organization_id = ${input.organizationId}
          and coalesce(c.canonical_customer_id, o.customer_id) = ${canonicalId}
      `.execute(db),
      sql<{ id: string; restriction_type: string; reason: string; expires_at: Date | null }>`
        select id, restriction_type, reason, expires_at
        from customers.customer_restrictions
        where organization_id = ${input.organizationId}
          and customer_id = ${canonicalId}
          and status = 'ACTIVE'
          and (expires_at is null or expires_at > now())
        order by created_at desc
      `.execute(db),
      sql<{ id: string; name: string }>`
        select s.id, s.name
        from customers.customer_segment_memberships m
        join customers.customer_segments s
          on s.organization_id = m.organization_id and s.id = m.segment_id
        where m.organization_id = ${input.organizationId}
          and m.customer_id = ${canonicalId}
          and s.status = 'ACTIVE'
        order by s.name asc
        limit 6
      `.execute(db),
      sql<{
        id: string;
        channel_kind: string;
        status: string;
        subject: string | null;
        last_message_at: Date | null;
      }>`
        select conv.id, conv.channel_kind, conv.status, conv.subject, conv.last_message_at
        from messaging.contacts mc
        join messaging.conversations conv
          on conv.organization_id = mc.organization_id and conv.contact_id = mc.id
        where mc.organization_id = ${input.organizationId}
          and mc.customer_id = ${canonicalId}
        order by conv.last_message_at desc nulls last, conv.updated_at desc
        limit 3
      `.execute(db),
    ]);

  const fact = factsRes.rows[0];
  const delivered = Number(deliveryOutcomeRes.rows[0]?.delivered_count ?? 0);
  const failed = Number(deliveryOutcomeRes.rows[0]?.failed_count ?? 0);
  const decided = delivered + failed;

  return {
    customerId: canonicalId,
    customerNumber: canonical?.customer_number ?? null,
    displayReference: canonical?.display_reference ?? null,
    displayName: input.displayName,
    phone: input.phone,
    email: input.email,
    piiMasked: false,
    lifecycleStage: canonical?.lifecycle_stage ?? null,
    relationshipStatus: canonical?.relationship_status ?? null,
    totalOrders: Number(fact?.order_count ?? 0),
    lifetimeNetAmount: fact?.lifetime_net_amount ?? null,
    firstOrderAt: fact?.first_order_at ? fact.first_order_at.toISOString() : null,
    lastOrderAt: fact?.last_order_at ? fact.last_order_at.toISOString() : null,
    deliveredOrders: delivered,
    failedOrRtoOrders: failed,
    deliverySuccessRate: decided > 0 ? Math.round((delivered / decided) * 100) : null,
    activeRestrictions: restrictionsRes.rows.map((r) => ({
      id: r.id,
      restrictionType: r.restriction_type,
      reason: r.reason,
      expiresAt: r.expires_at ? r.expires_at.toISOString() : null,
    })),
    segments: segmentsRes.rows,
    recentConversations: conversationsRes.rows.map((c) => ({
      id: c.id,
      channelKind: c.channel_kind,
      status: c.status,
      subject: c.subject,
      lastMessageAt: c.last_message_at ? c.last_message_at.toISOString() : null,
    })),
  };
}
