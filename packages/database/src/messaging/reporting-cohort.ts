import { sql, type Kysely, type RawBuilder } from 'kysely';
import type { ChannelKind } from '@maevelle/contracts/messaging';
import type { DatabaseSchema } from '../index.js';
import { inboundAtSql, recordedReplySentSql, replySentAtSql } from './reporting-activity.js';

export async function getMessagingConversationCohort(
  db: Kysely<DatabaseSchema>,
  scope: RawBuilder<unknown>,
  from: Date,
  to: Date,
) {
  const result = await sql<{
    total: string;
    new_count: string;
    open_count: string;
    pending: string;
    resolved: string;
    closed: string;
    first_response_count: string;
    average_first_response_seconds: string | null;
    median_first_response_seconds: string | null;
    p90_first_response_seconds: string | null;
    resolution_count: string;
    average_resolution_seconds: string | null;
    median_resolution_seconds: string | null;
    p90_resolution_seconds: string | null;
    channels: { channelKind: ChannelKind; count: number; firstResponseCount: number; averageFirstResponseSeconds: number | null }[];
    assignments: {
      membershipId: string;
      count: number;
      firstResponseCount: number;
      averageFirstResponseSeconds: number | null;
      resolvedCount: number;
    }[];
  }>`with cohort as (
    select c.id,c.organization_id,c.channel_kind,c.assignee_membership_id,c.status,
      c.resolved_at,c.closed_at,first_contact.started_at
    from messaging.conversations c
    join lateral(select min(${inboundAtSql}) started_at from messaging.messages message
      where message.organization_id=c.organization_id and message.conversation_id=c.id
        and message.direction='INBOUND') first_contact on first_contact.started_at>=${from} and first_contact.started_at<${to}
    where ${scope} and c.last_inbound_at>=${from}
  ), measurements as (
    select c.channel_kind,c.assignee_membership_id,c.status,
      extract(epoch from (first_reply.sent_at-c.started_at)) first_response_seconds,
      extract(epoch from (coalesce(first_resolution.occurred_at,case
        when coalesce(c.resolved_at,c.closed_at)<${to} then coalesce(c.resolved_at,c.closed_at)
      end)-c.started_at)) resolution_seconds
    from cohort c
    left join lateral(select min(${replySentAtSql}) sent_at from messaging.messages message
      where message.organization_id=c.organization_id and message.conversation_id=c.id
        and ${recordedReplySentSql} and ${replySentAtSql}>=c.started_at and ${replySentAtSql}<${to}) first_reply on true
    left join lateral(select min(event.created_at) occurred_at from messaging.conversation_events event
      where event.organization_id=c.organization_id and event.conversation_id=c.id and event.event_type='STATUS_CHANGED'
        and event.to_value in ('"RESOLVED"'::jsonb,'"CLOSED"'::jsonb)
        and event.created_at>=c.started_at and event.created_at<${to}) first_resolution on true
  ), channel_counts as (
    select channel_kind,count(*) total,count(first_response_seconds) replied,round(avg(first_response_seconds)) average_seconds
    from measurements group by channel_kind
  ), assignment_counts as (
    select assignee_membership_id,
      count(*) total,
      count(first_response_seconds) replied,
      round(avg(first_response_seconds)) average_seconds,
      count(*) filter(where status in ('RESOLVED','CLOSED')) resolved_count
    from measurements
    where assignee_membership_id is not null
    group by assignee_membership_id
  )
  select count(*)::text total, count(*) filter(where status='NEW')::text new_count,
    count(*) filter(where status='OPEN')::text open_count,count(*) filter(where status='PENDING')::text pending,
    count(*) filter(where status='RESOLVED')::text resolved,count(*) filter(where status='CLOSED')::text closed,
    count(first_response_seconds)::text first_response_count,
    round(avg(first_response_seconds))::text average_first_response_seconds,
    round(percentile_cont(0.5) within group (order by first_response_seconds))::text median_first_response_seconds,
    round(percentile_cont(0.9) within group (order by first_response_seconds))::text p90_first_response_seconds,
    count(*) filter(where resolution_seconds>=0)::text resolution_count,
    round(avg(resolution_seconds) filter(where resolution_seconds>=0))::text average_resolution_seconds,
    round(percentile_cont(0.5) within group (order by resolution_seconds) filter(where resolution_seconds>=0))::text median_resolution_seconds,
    round(percentile_cont(0.9) within group (order by resolution_seconds) filter(where resolution_seconds>=0))::text p90_resolution_seconds,
    (select coalesce(jsonb_agg(jsonb_build_object('channelKind',channel_kind,'count',total,'firstResponseCount',replied,
      'averageFirstResponseSeconds',average_seconds)),'[]'::jsonb) from channel_counts) channels,
    (select coalesce(jsonb_agg(jsonb_build_object('membershipId',assignee_membership_id,'count',total,
      'firstResponseCount',replied,'averageFirstResponseSeconds',average_seconds,'resolvedCount',resolved_count)),'[]'::jsonb)
      from assignment_counts) assignments
  from measurements`.execute(db);
  return result.rows[0]!;
}
