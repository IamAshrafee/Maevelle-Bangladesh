import { sql, type Kysely, type RawBuilder } from 'kysely';
import {
  MESSAGING_REPORT_TIMEZONE,
  type ChannelKind,
  type MessagingReportDay,
  type MessagingReportHour,
} from '@maevelle/contracts/messaging';
import type { DatabaseSchema } from '../index.js';

export const recordedReplySentSql = sql`(message.direction='OUTBOUND'
  and (message.sender_type='STAFF' or (
    message.sender_type='PROVIDER' and c.channel_kind in ('FACEBOOK','INSTAGRAM')
  )) and message.delivery_state in ('SENT','DELIVERED','READ'))`;
export const replySentAtSql = sql`coalesce(message.sent_at,message.delivered_at,message.read_at,message.created_at)`;
export const inboundAtSql = sql`coalesce(message.provider_created_at,message.created_at)`;

export async function getMessagingActivity(
  db: Kysely<DatabaseSchema>,
  scope: RawBuilder<unknown>,
  from: Date,
  to: Date,
) {
  const result = await sql<{
    daily_activity: MessagingReportDay[];
    hourly_activity: MessagingReportHour[];
    by_sender: { membershipId: string; count: number }[];
    by_channel: { channelKind: ChannelKind; inboundMessages: number; outboundMessages: number; providerReplies: number }[];
  }>`with activity as (
    select case when message.direction='INBOUND' then ${inboundAtSql} else ${replySentAtSql} end occurred_at,
      message.direction, message.sender_type, message.sender_membership_id, c.channel_kind
    from messaging.messages message
    join messaging.conversations c on c.organization_id=message.organization_id and c.id=message.conversation_id
    where ${scope} and (
      (message.direction='INBOUND' and ${inboundAtSql}>=${from} and ${inboundAtSql}<${to})
      or (${recordedReplySentSql} and ${replySentAtSql}>=${from} and ${replySentAtSql}<${to})
    )
  ), daily_counts as (
    select (occurred_at at time zone ${MESSAGING_REPORT_TIMEZONE})::date as activity_date,
      count(*) filter (where direction='INBOUND') inbound,
      count(*) filter (where direction='OUTBOUND') outbound
    from activity group by activity_date
  ), days as (
    select generated_date::date as activity_date from generate_series(
      (${from}::timestamptz at time zone ${MESSAGING_REPORT_TIMEZONE})::date::timestamp,
      ((${to}::timestamptz - interval '1 microsecond') at time zone ${MESSAGING_REPORT_TIMEZONE})::date::timestamp,
      interval '1 day'
    ) as dates(generated_date)
  ), hourly_counts as (
    select extract(hour from (occurred_at at time zone ${MESSAGING_REPORT_TIMEZONE}))::int as activity_hour,
      count(*) filter (where direction='INBOUND') inbound,
      count(*) filter (where direction='OUTBOUND') outbound
    from activity group by activity_hour
  ), hours as (
    select generated_hour::int as activity_hour from generate_series(0, 23) as hour_series(generated_hour)
  ), sender_counts as (
    select sender_membership_id, count(*) total from activity
    where direction='OUTBOUND' and sender_type='STAFF' and sender_membership_id is not null group by sender_membership_id
  ), channel_counts as (
    select channel_kind,count(*) filter(where direction='INBOUND') inbound,
      count(*) filter(where direction='OUTBOUND') outbound,
      count(*) filter(where direction='OUTBOUND' and sender_type='PROVIDER') provider_replies
    from activity group by channel_kind
  )
  select (select coalesce(jsonb_agg(jsonb_build_object(
    'date', to_char(days.activity_date,'YYYY-MM-DD'), 'inboundMessages', coalesce(daily_counts.inbound,0),
    'outboundMessages', coalesce(daily_counts.outbound,0)
  ) order by days.activity_date),'[]'::jsonb) from days left join daily_counts using(activity_date)) daily_activity,
  (select coalesce(jsonb_agg(jsonb_build_object(
    'hour', hours.activity_hour, 'inboundMessages', coalesce(hourly_counts.inbound,0),
    'outboundMessages', coalesce(hourly_counts.outbound,0)
  ) order by hours.activity_hour),'[]'::jsonb) from hours left join hourly_counts using(activity_hour)) hourly_activity,
  (select coalesce(jsonb_agg(jsonb_build_object('membershipId',sender_membership_id,'count',total)),'[]'::jsonb)
    from sender_counts) by_sender,
  (select coalesce(jsonb_agg(jsonb_build_object('channelKind',channel_kind,'inboundMessages',inbound,
    'outboundMessages',outbound,'providerReplies',provider_replies)),'[]'::jsonb) from channel_counts) by_channel`.execute(db);
  return result.rows[0]!;
}
