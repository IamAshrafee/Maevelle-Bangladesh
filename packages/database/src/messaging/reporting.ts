import { sql, type Kysely } from 'kysely';

import {
  MAX_MESSAGING_REPORT_DAYS,
  MESSAGING_REPORT_TIMEZONE,
  type ChannelKind,
  type MessagingReportSummary,
} from '@maevelle/contracts/messaging';
import type { DatabaseSchema } from '../index.js';
import { MessagingDomainError } from './index.js';
import { getMessagingActivity, replySentAtSql, recordedReplySentSql } from './reporting-activity.js';
import { getMessagingConversationCohort } from './reporting-cohort.js';

type Db = Kysely<DatabaseSchema>;

async function resolveReportBounds(db: Db, input: { from: string; to: string }) {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/;
  let from = new Date(input.from);
  let to = new Date(input.to);
  const invalid = () => new MessagingDomainError(
    'VALIDATION_FAILED',
    `Choose a valid reporting range of up to ${MAX_MESSAGING_REPORT_DAYS} days.`,
  );
  if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime())) throw invalid();
  if (dateOnly.test(input.from) || dateOnly.test(input.to)) {
    if (from.getUTCFullYear() < 1 || to.getUTCFullYear() < 1 ||
      from.toISOString().slice(0, 10) !== input.from || to.toISOString().slice(0, 10) !== input.to ||
      from > to || to.getTime() - from.getTime() >= MAX_MESSAGING_REPORT_DAYS * 86_400_000)
      throw invalid();
    const { rows } = await sql<{ from_at: Date; to_at: Date }>`select
      ${input.from}::date::timestamp at time zone ${MESSAGING_REPORT_TIMEZONE} from_at,
      (${input.to}::date + 1)::timestamp at time zone ${MESSAGING_REPORT_TIMEZONE} to_at`.execute(db);
    ({ from_at: from, to_at: to } = rows[0]!);
  } else if (from >= to || to.getTime() - from.getTime() > MAX_MESSAGING_REPORT_DAYS * 86_400_000) {
    throw invalid();
  }
  return { from, to };
}

export async function getMessagingReportSummary(
  db: Db,
  input: {
    organizationId: string;
    from: string;
    to: string;
    channelKind?: ChannelKind;
    assigneeMembershipId?: string;
  },
): Promise<MessagingReportSummary> {
  const { from, to } = await resolveReportBounds(db, input);
  const channelFilter = sql`(${input.channelKind ?? null}::text is null or c.channel_kind=${input.channelKind ?? null})`;
  const dimensions = sql`c.organization_id=${input.organizationId} and ${channelFilter}
    and (${input.assigneeMembershipId ?? null}::uuid is null or c.assignee_membership_id=${input.assigneeMembershipId ?? null}::uuid)`;
  const spanMs = to.getTime() - from.getTime();
  const previousFrom = new Date(from.getTime() - spanMs);
  const previousTo = from;
  const { queue, agents, feedback, activity, cohort, previousActivity, previousCohort } = await db
    .transaction()
    .setIsolationLevel('repeatable read')
    .setAccessMode('read only')
    .execute(async (tx) => {
      const queue = await sql<{
        unanswered: string;
        reopened: string;
        pending_follow_ups: string;
        overdue_follow_ups: string;
      }>`select
        (select count(*)::text from messaging.conversations c where ${dimensions}
          and c.status in ('NEW','OPEN','PENDING') and c.last_inbound_at is not null
          and not exists(select 1 from messaging.messages message
            where message.organization_id=c.organization_id and message.conversation_id=c.id
              and ${recordedReplySentSql} and ${replySentAtSql}>=c.last_inbound_at)) unanswered,
        (select count(distinct event.conversation_id)::text from messaging.conversation_events event
          join messaging.conversations c on c.organization_id=event.organization_id and c.id=event.conversation_id
          where ${dimensions} and event.created_at>=${from} and event.created_at<${to} and event.event_type='STATUS_CHANGED'
            and event.to_value='"OPEN"'::jsonb and event.from_value in ('"RESOLVED"'::jsonb,'"CLOSED"'::jsonb)) reopened,
        (select count(*)::text from messaging.conversation_follow_ups follow_up
          join messaging.conversations c on c.organization_id=follow_up.organization_id and c.id=follow_up.conversation_id
          where ${dimensions} and follow_up.status='PENDING') pending_follow_ups,
        (select count(*)::text from messaging.conversation_follow_ups follow_up
          join messaging.conversations c on c.organization_id=follow_up.organization_id and c.id=follow_up.conversation_id
          where ${dimensions} and follow_up.status='PENDING' and follow_up.due_at<now()) overdue_follow_ups`.execute(tx);
      const agents = await sql<{ membership_id: string; display_name: string | null; eligible: boolean }>`
        select membership.id membership_id,membership.display_name,
        (membership.status='ACTIVE' and (membership.membership_type='OWNER' or exists(
          select 1 from iam.membership_capability_grants grant_record where grant_record.membership_id=membership.id
            and grant_record.capability_code in ('messaging.inbox.view_assigned','messaging.inbox.view_all','messaging.reply')
        ))) eligible
        from iam.organization_memberships membership where membership.organization_id=${input.organizationId}
        order by membership.display_name nulls last,membership.id`.execute(tx);
      // CSAT feedback is collected on Website Live Chat; filter explicitly to match UI copy.
      const feedback = await sql<{ total: string; helpful: string; needs_follow_up: string; unhelpful: string }>`
        select count(*)::text total,
          count(*) filter(where f.rating='HELPFUL')::text helpful,
          count(*) filter(where f.rating='NEEDS_FOLLOW_UP')::text needs_follow_up,
          count(*) filter(where f.rating='UNHELPFUL')::text unhelpful
        from messaging.conversation_feedback f
        join messaging.conversations c on c.organization_id=f.organization_id and c.id=f.conversation_id
        where ${dimensions} and c.channel_kind='WEBSITE' and f.created_at>=${from} and f.created_at<${to}`.execute(tx);
      const previousActivity = await getMessagingActivity(tx, dimensions, previousFrom, previousTo);
      const previousCohort = await getMessagingConversationCohort(tx, dimensions, previousFrom, previousTo);
      return {
        queue: queue.rows[0]!,
        agents: agents.rows,
        feedback: feedback.rows[0]!,
        activity: await getMessagingActivity(tx, dimensions, from, to),
        cohort: await getMessagingConversationCohort(tx, dimensions, from, to),
        previousActivity,
        previousCohort,
      };
    });

  const senderCounts = new Map(activity.by_sender.map((entry) => [entry.membershipId, entry.count]));
  const assignmentById = new Map(cohort.assignments.map((entry) => [entry.membershipId, entry]));
  const agentRows = agents.map((item) => {
    const assignment = assignmentById.get(item.membership_id);
    return {
      membershipId: item.membership_id,
      displayName: item.display_name ?? 'Team member',
      assigned: assignment?.count ?? 0,
      outboundMessages: senderCounts.get(item.membership_id) ?? 0,
      firstResponseCount: assignment?.firstResponseCount ?? 0,
      averageFirstResponseSeconds: assignment?.averageFirstResponseSeconds ?? null,
      resolvedCount: assignment?.resolvedCount ?? 0,
      eligible: item.eligible,
    };
  });
  const channelActivity = new Map(activity.by_channel.map((entry) => [entry.channelKind, entry]));
  const channelCohorts = new Map(cohort.channels.map((entry) => [entry.channelKind, entry]));
  const channelKinds = new Set([...channelActivity.keys(), ...channelCohorts.keys()]);
  const byChannel = [...channelKinds].sort().map((channelKind) => {
    const messageCounts = channelActivity.get(channelKind);
    const conversationCounts = channelCohorts.get(channelKind);
    return {
      channelKind,
      count: conversationCounts?.count ?? 0,
      inboundMessages: messageCounts?.inboundMessages ?? 0,
      outboundMessages: messageCounts?.outboundMessages ?? 0,
      providerReplies: messageCounts?.providerReplies ?? 0,
      firstResponseCount: conversationCounts?.firstResponseCount ?? 0,
      averageFirstResponseSeconds: conversationCounts?.averageFirstResponseSeconds ?? null,
    };
  });
  const totalFeedback = Number(feedback.total);
  const helpfulCount = Number(feedback.helpful);

  return {
    from: from.toISOString(),
    to: to.toISOString(),
    totals: {
      total: Number(cohort.total),
      new: Number(cohort.new_count),
      open: Number(cohort.open_count),
      pending: Number(cohort.pending),
      resolved: Number(cohort.resolved),
      closed: Number(cohort.closed),
      unanswered: Number(queue.unanswered),
      inboundMessages: byChannel.reduce((total, channel) => total + channel.inboundMessages, 0),
      outboundMessages: byChannel.reduce((total, channel) => total + channel.outboundMessages, 0),
      providerReplies: byChannel.reduce((total, channel) => total + channel.providerReplies, 0),
      reopened: Number(queue.reopened),
      pendingFollowUps: Number(queue.pending_follow_ups),
      overdueFollowUps: Number(queue.overdue_follow_ups),
    },
    response: {
      firstResponseCount: Number(cohort.first_response_count),
      averageFirstResponseSeconds: cohort.average_first_response_seconds === null
        ? null : Number(cohort.average_first_response_seconds),
      medianFirstResponseSeconds: cohort.median_first_response_seconds === null
        ? null : Number(cohort.median_first_response_seconds),
      p90FirstResponseSeconds: cohort.p90_first_response_seconds === null
        ? null : Number(cohort.p90_first_response_seconds),
      resolutionCount: Number(cohort.resolution_count),
      averageResolutionSeconds: cohort.average_resolution_seconds === null
        ? null : Number(cohort.average_resolution_seconds),
      medianResolutionSeconds: cohort.median_resolution_seconds === null
        ? null : Number(cohort.median_resolution_seconds),
      p90ResolutionSeconds: cohort.p90_resolution_seconds === null
        ? null : Number(cohort.p90_resolution_seconds),
    },
    byChannel,
    dailyActivity: activity.daily_activity,
    hourlyActivity: activity.hourly_activity,
    comparison: {
      previousFrom: previousFrom.toISOString(),
      previousTo: previousTo.toISOString(),
      totalConversations: Number(previousCohort.total),
      inboundMessages: previousActivity.by_channel.reduce((sum, channel) => sum + channel.inboundMessages, 0),
      outboundMessages: previousActivity.by_channel.reduce((sum, channel) => sum + channel.outboundMessages, 0),
      averageFirstResponseSeconds: previousCohort.average_first_response_seconds === null
        ? null : Number(previousCohort.average_first_response_seconds),
      averageResolutionSeconds: previousCohort.average_resolution_seconds === null
        ? null : Number(previousCohort.average_resolution_seconds),
    },
    assigneeOptions: agentRows
      .filter((agent) => agent.eligible || agent.assigned || agent.membershipId === input.assigneeMembershipId)
      .map(({ membershipId, displayName }) => ({ membershipId, displayName })),
    byAgent: agentRows
      .filter((agent) => agent.assigned > 0 || agent.outboundMessages > 0)
      .toSorted((left, right) => {
        if (right.outboundMessages !== left.outboundMessages) {
          return right.outboundMessages - left.outboundMessages;
        }
        if (right.assigned !== left.assigned) return right.assigned - left.assigned;
        return left.displayName.localeCompare(right.displayName);
      })
      .map(({
        membershipId,
        displayName,
        assigned,
        outboundMessages,
        firstResponseCount,
        averageFirstResponseSeconds,
        resolvedCount,
      }) => ({
        membershipId,
        displayName,
        assigned,
        outboundMessages,
        firstResponseCount,
        averageFirstResponseSeconds,
        resolvedCount,
      })),
    feedback: {
      totalResponses: totalFeedback,
      helpfulCount,
      needsFollowUpCount: Number(feedback.needs_follow_up),
      unhelpfulCount: Number(feedback.unhelpful),
      helpfulRatePercent: totalFeedback > 0 ? Math.round((helpfulCount / totalFeedback) * 100) : null,
    },
  };
}
