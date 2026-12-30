import { sql, type Kysely } from 'kysely';

import type { OrderWorkspaceCommunicationsSummary } from '@maevelle/contracts';

import type { DatabaseSchema } from '../../index.js';
import { normalizeCustomerPhone } from '../../customer-identities.js';

export async function loadOrderCommunicationsSummary(
  db: Kysely<DatabaseSchema>,
  input: {
    readonly organizationId: string;
    readonly orderId: string;
    readonly customerEmail: string | null;
    readonly customerPhone: string;
  },
): Promise<OrderWorkspaceCommunicationsSummary> {
  const normalizedEmail = input.customerEmail?.trim().toLowerCase() || null;
  let normalizedPhone: string | null = null;
  try {
    normalizedPhone = normalizeCustomerPhone(input.customerPhone);
  } catch {
    normalizedPhone = null;
  }

  const [countsRes, latestRes, linkedPayCountRes, emailSupRes, smsSupRes] = await Promise.all([
    sql<{
      channel: string;
      total_count: string;
      delivered_count: string;
      failed_count: string;
      pending_count: string;
    }>`
      select
        channel,
        count(*)::text as total_count,
        count(*) filter (where status = 'DELIVERED')::text as delivered_count,
        count(*) filter (where status in ('FAILED', 'BOUNCED', 'DROPPED', 'COMPLAINED'))::text as failed_count,
        count(*) filter (where status in ('QUEUED', 'PROCESSING', 'SENT'))::text as pending_count
      from notifications.notifications
      where organization_id = ${input.organizationId}
        and source_domain = 'orders.order'
        and source_id = ${input.orderId}
        and channel in ('EMAIL', 'SMS')
      group by channel
    `.execute(db),
    sql<{
      id: string;
      channel: string;
      notification_type: string;
      status: string;
      created_at: Date;
    }>`
      select distinct on (channel) id, channel, notification_type, status, created_at
      from notifications.notifications
      where organization_id = ${input.organizationId}
        and source_domain = 'orders.order'
        and source_id = ${input.orderId}
        and channel in ('EMAIL', 'SMS')
      order by channel, created_at desc
    `.execute(db),
    sql<{ cnt: string }>`
      select count(*)::text as cnt
      from notifications.notifications n
      where n.organization_id = ${input.organizationId}
        and n.channel in ('EMAIL', 'SMS')
        and (
          (n.source_domain = 'payments.payment' and n.source_id in (
            select alloc.payment_id
            from payments.payment_allocations alloc
            where alloc.organization_id = ${input.organizationId}
              and alloc.order_id = ${input.orderId}
          ))
          or (n.source_domain = 'payments.payment_attempt' and n.source_id in (
            select a.id
            from payments.payment_attempts a
            join payments.payment_intents pi
              on pi.organization_id = a.organization_id and pi.id = a.payment_intent_id
            where a.organization_id = ${input.organizationId}
              and pi.order_id = ${input.orderId}
          ))
        )
    `.execute(db),
    normalizedEmail
      ? sql<{ reason: string }>`
          select reason
          from notifications.email_suppressions
          where organization_id = ${input.organizationId}
            and normalized_email = ${normalizedEmail}
            and active = true
          order by created_at desc
          limit 1
        `.execute(db)
      : Promise.resolve({ rows: [] }),
    normalizedPhone
      ? sql<{ reason: string }>`
          select reason
          from notifications.sms_suppressions
          where organization_id = ${input.organizationId}
            and normalized_phone = ${normalizedPhone}
            and active = true
          order by created_at desc
          limit 1
        `.execute(db)
      : Promise.resolve({ rows: [] }),
  ]);

  const byChannel = (channel: 'EMAIL' | 'SMS') => {
    const counts = countsRes.rows.find((r) => r.channel === channel);
    const latest = latestRes.rows.find((r) => r.channel === channel);
    return {
      totalCount: Number(counts?.total_count ?? 0),
      deliveredCount: Number(counts?.delivered_count ?? 0),
      failedCount: Number(counts?.failed_count ?? 0),
      pendingCount: Number(counts?.pending_count ?? 0),
      latest: latest
        ? {
            id: latest.id,
            notificationType: latest.notification_type,
            status: latest.status,
            createdAt: latest.created_at.toISOString(),
          }
        : null,
    };
  };

  return {
    email: {
      ...byChannel('EMAIL'),
      isSuppressed: emailSupRes.rows.length > 0,
      suppressionReason: emailSupRes.rows[0]?.reason ?? null,
    },
    sms: {
      ...byChannel('SMS'),
      isSuppressed: smsSupRes.rows.length > 0,
      suppressionReason: smsSupRes.rows[0]?.reason ?? null,
    },
    linkedPaymentNotificationCount: Number(linkedPayCountRes.rows[0]?.cnt ?? 0),
  };
}
