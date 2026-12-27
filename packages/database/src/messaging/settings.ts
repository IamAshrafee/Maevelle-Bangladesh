import { sql, type Kysely } from 'kysely';

import type { BusinessHoursView } from '@maevelle/contracts/messaging';
import type { DatabaseSchema } from '../index.js';
import { appendAuditEvent } from '../platform.js';
import { appendRealtimeEvent, MessagingDomainError, type MessagingActorContext } from './index.js';

type Db = Kysely<DatabaseSchema>;
type Interval = { start: string; end: string };
type WeeklySchedule = Record<string, readonly Interval[]>;

const weekdays = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

export async function getChannelSettings(
  db: Db,
  input: { organizationId: string; connectionId: string },
) {
  const result = await sql<{
    id: string;
    channel_kind: 'WEBSITE' | 'FACEBOOK' | 'INSTAGRAM';
    display_name: string;
    status: string;
    configuration: Record<string, unknown>;
    version: string;
  }>`select id,channel_kind,display_name,status,configuration,version::text from messaging.channel_connections where organization_id=${input.organizationId} and id=${input.connectionId}`.execute(
    db,
  );
  const row = result.rows[0];
  if (!row)
    throw new MessagingDomainError('CONVERSATION_NOT_FOUND', 'Messaging connection was not found.');
  return {
    id: row.id,
    channelKind: row.channel_kind,
    displayName: row.display_name,
    status: row.status,
    enabled: row.status !== 'DISABLED',
    acceptsOfflineMessages: row.configuration.acceptsOfflineMessages !== false,
    greeting:
      typeof row.configuration.greeting === 'string'
        ? row.configuration.greeting
        : 'How can we help?',
    offlineMessage:
      typeof row.configuration.offlineMessage === 'string'
        ? row.configuration.offlineMessage
        : 'Send us a message and our team will reply as soon as possible.',
    version: row.version,
  };
}

export async function listChannelSettings(db: Db, organizationId: string) {
  const result = await sql<{ id: string }>`select id from messaging.channel_connections
    where organization_id=${organizationId} order by channel_kind,display_name,id`.execute(db);
  return Promise.all(
    result.rows.map((row) => getChannelSettings(db, { organizationId, connectionId: row.id })),
  );
}

export async function updateChannelSettings(
  db: Db,
  input: {
    actor: MessagingActorContext;
    connectionId: string;
    enabled: boolean;
    acceptsOfflineMessages: boolean;
    greeting: string;
    offlineMessage: string;
    expectedVersion: string;
  },
) {
  if (
    !input.greeting.trim() ||
    input.greeting.trim().length > 240 ||
    !input.offlineMessage.trim() ||
    input.offlineMessage.trim().length > 500
  )
    throw new MessagingDomainError(
      'VALIDATION_FAILED',
      'Greeting and offline message lengths are invalid.',
    );
  await db.transaction().execute(async (tx) => {
    const result = await sql<{
      id: string;
    }>`update messaging.channel_connections set status=case when ${input.enabled} then case when status='DISABLED' then 'ACTIVE' else status end else 'DISABLED' end,configuration=configuration||${JSON.stringify({ acceptsOfflineMessages: input.acceptsOfflineMessages, greeting: input.greeting.trim(), offlineMessage: input.offlineMessage.trim() })}::jsonb,updated_at=now(),version=version+1 where organization_id=${input.actor.organizationId} and id=${input.connectionId} and version=${input.expectedVersion}::bigint returning id`.execute(
      tx,
    );
    if (!result.rows[0])
      throw new MessagingDomainError(
        'STALE_VERSION',
        'Messaging connection changed before this request.',
      );
    await appendAuditEvent(tx, {
      organizationId: input.actor.organizationId,
      actorType: 'USER',
      actorId: input.actor.actorId,
      membershipId: input.actor.membershipId,
      action: 'messaging.channel.settings_updated',
      targetType: 'messaging.channel_connection',
      targetId: input.connectionId,
      metadata: {
        enabled: input.enabled,
        acceptsOfflineMessages: input.acceptsOfflineMessages,
      },
    });
    await appendRealtimeEvent(tx as Db, {
      organizationId: input.actor.organizationId,
      audienceType: 'ORGANIZATION',
      eventType: 'messaging.channel.settings_changed.v1',
      aggregateId: input.connectionId,
      aggregateVersion: String(Number(input.expectedVersion) + 1),
      payload: { connectionId: input.connectionId },
    });
  });
  return getChannelSettings(db, {
    organizationId: input.actor.organizationId,
    connectionId: input.connectionId,
  });
}

function validTime(value: string): boolean {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function validateTimezone(value: string): void {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date());
  } catch {
    throw new MessagingDomainError('VALIDATION_FAILED', 'Timezone must be a valid IANA timezone.');
  }
}

function validateSchedule(value: unknown): WeeklySchedule {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new MessagingDomainError('VALIDATION_FAILED', 'Weekly schedule must be an object.');
  const schedule = value as Record<string, unknown>;
  for (const [day, intervals] of Object.entries(schedule)) {
    if (
      !weekdays.includes(day as (typeof weekdays)[number]) ||
      !Array.isArray(intervals) ||
      intervals.length > 4
    )
      throw new MessagingDomainError(
        'VALIDATION_FAILED',
        'Weekly schedule contains an invalid day or interval list.',
      );
    for (const interval of intervals) {
      if (!interval || typeof interval !== 'object')
        throw new MessagingDomainError('VALIDATION_FAILED', 'Business hour intervals are invalid.');
      const candidate = interval as Record<string, unknown>;
      if (
        typeof candidate.start !== 'string' ||
        typeof candidate.end !== 'string' ||
        !validTime(candidate.start) ||
        !validTime(candidate.end) ||
        candidate.start === candidate.end
      )
        throw new MessagingDomainError(
          'VALIDATION_FAILED',
          'Business hour intervals require distinct HH:mm start and end values.',
        );
    }
  }
  return Object.fromEntries(
    weekdays.map((day) => [day, (schedule[day] as Interval[] | undefined) ?? []]),
  );
}

function mapHours(row: {
  id: string;
  connection_id: string | null;
  timezone: string;
  weekly_schedule: WeeklySchedule;
  offline_accepts_messages: boolean;
  manual_closure_until: Date | null;
  version: string;
  exceptions: unknown;
}): BusinessHoursView {
  const exceptions = Array.isArray(row.exceptions)
    ? (row.exceptions as {
        id: string;
        localDate: string;
        intervals: Interval[];
        isClosed: boolean;
        label: string | null;
      }[])
    : [];
  return {
    id: row.id,
    connectionId: row.connection_id,
    timezone: row.timezone,
    weeklySchedule: row.weekly_schedule,
    exceptions,
    offlineAcceptsMessages: row.offline_accepts_messages,
    manualClosureUntil: row.manual_closure_until?.toISOString() ?? null,
    version: row.version,
  };
}

export async function getBusinessHours(
  db: Db,
  input: { organizationId: string; connectionId?: string | null },
): Promise<BusinessHoursView | null> {
  const result = await sql<{
    id: string;
    connection_id: string | null;
    timezone: string;
    weekly_schedule: WeeklySchedule;
    offline_accepts_messages: boolean;
    manual_closure_until: Date | null;
    version: string;
    exceptions: unknown;
  }>`select hours.id,hours.connection_id,hours.timezone,hours.weekly_schedule,hours.offline_accepts_messages,hours.manual_closure_until,hours.version::text,
    coalesce((select jsonb_agg(jsonb_build_object('id',exception.id,'localDate',exception.local_date::text,'intervals',exception.intervals,'isClosed',exception.is_closed,'label',exception.label) order by exception.local_date) from messaging.business_hour_exceptions exception where exception.organization_id=hours.organization_id and exception.business_hours_id=hours.id),'[]'::jsonb) exceptions
    from messaging.business_hours hours where hours.organization_id=${input.organizationId} and hours.connection_id is not distinct from ${input.connectionId ?? null}::uuid`.execute(
    db,
  );
  return result.rows[0] ? mapHours(result.rows[0]) : null;
}

export async function upsertBusinessHours(
  db: Db,
  input: {
    actor: MessagingActorContext;
    connectionId?: string | null;
    timezone: string;
    weeklySchedule: unknown;
    offlineAcceptsMessages: boolean;
    manualClosureUntil?: string | null;
    expectedVersion?: string;
    exceptions?: readonly {
      localDate: string;
      intervals: readonly Interval[];
      isClosed: boolean;
      label?: string | null;
    }[];
  },
): Promise<BusinessHoursView> {
  validateTimezone(input.timezone);
  const schedule = validateSchedule(input.weeklySchedule);
  const manualClosure = input.manualClosureUntil ? new Date(input.manualClosureUntil) : null;
  if (manualClosure && Number.isNaN(manualClosure.getTime()))
    throw new MessagingDomainError('VALIDATION_FAILED', 'Manual closure time is invalid.');
  for (const exception of input.exceptions ?? []) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(exception.localDate))
      throw new MessagingDomainError('VALIDATION_FAILED', 'Exception date is invalid.');
    validateSchedule({ mon: exception.intervals });
  }
  return db.transaction().execute(async (tx) => {
    const existing = await sql<{
      id: string;
      version: string;
    }>`select id,version::text from messaging.business_hours where organization_id=${input.actor.organizationId} and connection_id is not distinct from ${input.connectionId ?? null}::uuid for update`.execute(
      tx,
    );
    const currentVersion = existing.rows[0]?.version ?? '0';
    if (input.expectedVersion !== undefined && currentVersion !== input.expectedVersion)
      throw new MessagingDomainError(
        'STALE_VERSION',
        'Business hours changed before this request.',
        { currentVersion },
      );
    let id: string;
    if (existing.rows[0]) {
      id = existing.rows[0].id;
      await sql`update messaging.business_hours set timezone=${input.timezone},weekly_schedule=${JSON.stringify(schedule)}::jsonb,offline_accepts_messages=${input.offlineAcceptsMessages},manual_closure_until=${manualClosure},updated_by_membership_id=${input.actor.membershipId},updated_at=now(),version=version+1 where organization_id=${input.actor.organizationId} and id=${id}`.execute(
        tx,
      );
      await sql`delete from messaging.business_hour_exceptions where organization_id=${input.actor.organizationId} and business_hours_id=${id}`.execute(
        tx,
      );
    } else {
      const created = await sql<{
        id: string;
      }>`insert into messaging.business_hours(organization_id,connection_id,timezone,weekly_schedule,offline_accepts_messages,manual_closure_until,created_by_membership_id,updated_by_membership_id)
        values(${input.actor.organizationId},${input.connectionId ?? null},${input.timezone},${JSON.stringify(schedule)}::jsonb,${input.offlineAcceptsMessages},${manualClosure},${input.actor.membershipId},${input.actor.membershipId})
        on conflict (organization_id,connection_id) do nothing returning id`.execute(
        tx,
      );
      if (!created.rows[0])
        throw new MessagingDomainError('STALE_VERSION', 'Business hours were saved by another operator.');
      id = created.rows[0].id;
    }
    for (const exception of input.exceptions ?? []) {
      await sql`insert into messaging.business_hour_exceptions(organization_id,business_hours_id,local_date,intervals,is_closed,label) values(${input.actor.organizationId},${id},${exception.localDate}::date,${JSON.stringify(exception.intervals)}::jsonb,${exception.isClosed},${exception.label ?? null})`.execute(
        tx,
      );
    }
    await appendAuditEvent(tx, {
      organizationId: input.actor.organizationId,
      actorType: 'USER',
      actorId: input.actor.actorId,
      membershipId: input.actor.membershipId,
      action: 'messaging.business_hours.updated',
      targetType: 'messaging.business_hours',
      targetId: id,
      afterDiff: {
        connectionId: input.connectionId ?? null,
        timezone: input.timezone,
        offlineAcceptsMessages: input.offlineAcceptsMessages,
      },
    });
    return (await getBusinessHours(tx as Db, {
      organizationId: input.actor.organizationId,
      connectionId: input.connectionId ?? null,
    }))!;
  });
}

function localParts(
  at: Date,
  timeZone: string,
): { date: string; weekday: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    weekday: get('weekday').slice(0, 3).toLowerCase(),
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
  };
}

function timeMinutes(value: string): number {
  const [hour, minute] = value.split(':').map(Number);
  return hour! * 60 + minute!;
}

export async function evaluateBusinessHours(
  db: Db,
  input: { organizationId: string; connectionId: string; at?: Date },
): Promise<{
  isOpen: boolean;
  acceptsMessages: boolean;
  timezone: string;
  reason: 'OPEN' | 'OUTSIDE_HOURS' | 'MANUAL_CLOSURE' | 'UNCONFIGURED';
  responseExpectation: {
    readonly label: string;
    readonly nextOpenAt: string | null;
    readonly timezone: string;
  };
}> {
  const configured =
    (await getBusinessHours(db, {
      organizationId: input.organizationId,
      connectionId: input.connectionId,
    })) ??
    (await getBusinessHours(db, { organizationId: input.organizationId, connectionId: null }));
  if (!configured)
    return {
      isOpen: true,
      acceptsMessages: true,
      timezone: 'Asia/Dhaka',
      reason: 'UNCONFIGURED',
      responseExpectation: {
        label: 'Typically replies in a few minutes',
        nextOpenAt: null,
        timezone: 'Asia/Dhaka',
      },
    };
  const at = input.at ?? new Date();
  if (configured.manualClosureUntil && new Date(configured.manualClosureUntil) > at) {
    const reopen = new Date(configured.manualClosureUntil);
    const formatted = new Intl.DateTimeFormat('en-BD', {
      timeZone: configured.timezone,
      weekday: 'short',
      hour: 'numeric',
      minute: '2-digit',
    }).format(reopen);
    return {
      isOpen: false,
      acceptsMessages: configured.offlineAcceptsMessages,
      timezone: configured.timezone,
      reason: 'MANUAL_CLOSURE',
      responseExpectation: {
        label: `Back ${formatted}`,
        nextOpenAt: reopen.toISOString(),
        timezone: configured.timezone,
      },
    };
  }
  const local = localParts(at, configured.timezone);
  const exception = configured.exceptions.find((item) => item.localDate === local.date);
  const intervals = exception
    ? exception.isClosed
      ? []
      : exception.intervals
    : (configured.weeklySchedule[local.weekday] ?? []);
  let isOpen = intervals.some((interval) => {
    const start = timeMinutes(interval.start),
      end = timeMinutes(interval.end);
    return end > start ? local.minutes >= start && local.minutes < end : local.minutes >= start;
  });
  if (!isOpen && !exception) {
    const currentIndex = weekdays.indexOf(local.weekday as (typeof weekdays)[number]);
    const previousDay = weekdays[(currentIndex + 6) % 7]!;
    isOpen = (configured.weeklySchedule[previousDay] ?? []).some((interval) => {
      const start = timeMinutes(interval.start),
        end = timeMinutes(interval.end);
      return end < start && local.minutes < end;
    });
  }
  if (isOpen) {
    return {
      isOpen: true,
      acceptsMessages: true,
      timezone: configured.timezone,
      reason: 'OPEN',
      responseExpectation: {
        label: 'Typically replies in a few minutes',
        nextOpenAt: null,
        timezone: configured.timezone,
      },
    };
  }
  const nextLabel = computeNextOpenLabel(configured, at, local);
  return {
    isOpen: false,
    acceptsMessages: configured.offlineAcceptsMessages,
    timezone: configured.timezone,
    reason: 'OUTSIDE_HOURS',
    responseExpectation: {
      label: nextLabel.label,
      nextOpenAt: nextLabel.nextOpenAt,
      timezone: configured.timezone,
    },
  };
}

function formatHHMM(hhmm: string): string {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${suffix}`;
}

function computeNextOpenLabel(
  configured: BusinessHoursView,
  at: Date,
  local: { date: string; weekday: string; minutes: number },
): { label: string; nextOpenAt: string | null } {
  const dayNames: Readonly<Record<string, string>> = {
    sun: 'Sun',
    mon: 'Mon',
    tue: 'Tue',
    wed: 'Wed',
    thu: 'Thu',
    fri: 'Fri',
    sat: 'Sat',
  };
  for (let offset = 0; offset <= 7; offset += 1) {
    const candidate = new Date(at.getTime() + offset * 86_400_000);
    const parts = localParts(candidate, configured.timezone);
    const exception = configured.exceptions.find((item) => item.localDate === parts.date);
    const intervals = exception
      ? exception.isClosed
        ? []
        : exception.intervals
      : (configured.weeklySchedule[parts.weekday] ?? []);
    const sorted = [...intervals].sort((a, b) => timeMinutes(a.start) - timeMinutes(b.start));
    const match = sorted.find((interval) =>
      offset === 0 ? timeMinutes(interval.start) > local.minutes : true,
    );
    if (match) {
      const prefix =
        offset === 0 ? 'today' : offset === 1 ? 'tomorrow' : (dayNames[parts.weekday] ?? parts.weekday);
      return {
        label: `Back ${prefix} at ${formatHHMM(match.start)}`,
        nextOpenAt: null,
      };
    }
  }
  return { label: 'Leave a message — we will reply soon', nextOpenAt: null };
}

export async function listAssignmentRules(db: Db, organizationId: string) {
  const result = await sql<{
    id: string;
    name: string;
    position: number;
    is_enabled: boolean;
    conditions: Record<string, unknown>;
    actions: Record<string, unknown>;
    version: string;
  }>`select id,name,position,is_enabled,conditions,actions,version::text from messaging.assignment_rules where organization_id=${organizationId} order by position,id`.execute(
    db,
  );
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    position: row.position,
    isEnabled: row.is_enabled,
    conditions: row.conditions,
    actions: row.actions,
    version: row.version,
  }));
}

export async function createAssignmentRule(
  db: Db,
  input: {
    actor: MessagingActorContext;
    name: string;
    position?: number;
    isEnabled?: boolean;
    conditions: Record<string, unknown>;
    actions: Record<string, unknown>;
  },
) {
  if (input.position !== undefined && (
    !Number.isInteger(input.position) || input.position < 0 || input.position > 2_147_483_647
  ))
    throw new MessagingDomainError(
      'VALIDATION_FAILED',
      'Rule position must be a non-negative integer.',
    );
  validateAssignmentRule(input.conditions, input.actions);
  return db.transaction().execute(async (tx) => {
    await lockRuleOrder(tx as Db, input.actor.organizationId);
    const last = await sql<{ position: number }>`select position from messaging.assignment_rules
      where organization_id=${input.actor.organizationId} order by position desc limit 1`.execute(tx);
    const position = input.position ?? ((last.rows[0]?.position ?? -1) + 1);
    if (position > 2_147_483_647)
      throw new MessagingDomainError('VALIDATION_FAILED', 'There is no position after the last assignment rule.');
    const result = await sql<{
    id: string;
    version: string;
    }>`insert into messaging.assignment_rules(organization_id,name,position,is_enabled,conditions,actions,created_by_membership_id,updated_by_membership_id)
      values(${input.actor.organizationId},${input.name.trim()},${position},${input.isEnabled ?? true},${JSON.stringify(input.conditions)}::jsonb,${JSON.stringify(input.actions)}::jsonb,${input.actor.membershipId},${input.actor.membershipId})
      on conflict (organization_id,position) do nothing returning id,version::text`.execute(tx);
    if (!result.rows[0])
      throw new MessagingDomainError('STALE_VERSION', 'That assignment rule position is already in use.');
    return result.rows[0];
  });
}

async function lockRuleOrder(db: Db, organizationId: string) {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`messaging:assignment-rules:${organizationId}`},0))`.execute(db);
}

export async function swapAssignmentRules(
  db: Db,
  input: {
    actor: MessagingActorContext;
    ruleId: string;
    expectedVersion: string;
    otherRuleId: string;
    otherExpectedVersion: string;
  },
): Promise<void> {
  const { organizationId, membershipId } = input.actor;
  if (input.ruleId === input.otherRuleId)
    throw new MessagingDomainError('VALIDATION_FAILED', 'Select two different assignment rules.');
  await db.transaction().execute(async (tx) => {
    await lockRuleOrder(tx as Db, organizationId);
    const { rows } = await sql<{ id: string; position: number; version: string }>`
      select id,position,version::text from messaging.assignment_rules
      where organization_id=${organizationId} order by position for update`.execute(tx);
    const rule = rows.find((item) => item.id === input.ruleId);
    const other = rows.find((item) => item.id === input.otherRuleId);
    if (!rule || !other)
      throw new MessagingDomainError('CONVERSATION_NOT_FOUND', 'Assignment rule was not found.');
    if (rule.version !== input.expectedVersion || other.version !== input.otherExpectedVersion)
      throw new MessagingDomainError('STALE_VERSION', 'Assignment rules changed. Refresh the rule list and try again.');

    // The unique position constraint applies after each update, so stage one rule in a free slot.
    let freePosition = 0;
    for (const item of rows) {
      if (item.position !== freePosition) break;
      freePosition += 1;
    }
    await sql`update messaging.assignment_rules set position=${freePosition}
      where organization_id=${organizationId} and id=${rule.id}`.execute(tx);
    await sql`update messaging.assignment_rules set position=${rule.position},
      updated_at=now(),updated_by_membership_id=${membershipId},version=version+1
      where organization_id=${organizationId} and id=${other.id}`.execute(tx);
    await sql`update messaging.assignment_rules set position=${other.position},
      updated_at=now(),updated_by_membership_id=${membershipId},version=version+1
      where organization_id=${organizationId} and id=${rule.id}`.execute(tx);
  });
}

function validateAssignmentRule(
  conditions: Record<string, unknown>,
  actions: Record<string, unknown>,
): void {
  const conditionKeys = Object.keys(conditions);
  const actionKeys = Object.keys(actions);
  if (
    conditionKeys.some((key) => !['channelKind', 'priority'].includes(key)) ||
    actionKeys.some((key) => !['assign', 'membershipId', 'priority'].includes(key))
  )
    throw new MessagingDomainError(
      'VALIDATION_FAILED',
      'Assignment rule contains unsupported fields.',
    );
  if (
    conditions.channelKind !== undefined &&
    !['WEBSITE', 'FACEBOOK', 'INSTAGRAM'].includes(String(conditions.channelKind))
  )
    throw new MessagingDomainError('VALIDATION_FAILED', 'Assignment rule channel is invalid.');
  if (
    conditions.priority !== undefined &&
    !['LOW', 'NORMAL', 'HIGH', 'URGENT'].includes(String(conditions.priority))
  )
    throw new MessagingDomainError(
      'VALIDATION_FAILED',
      'Assignment rule priority condition is invalid.',
    );
  if (!['UNASSIGNED', 'DEFAULT', 'AVAILABLE'].includes(String(actions.assign ?? '')))
    throw new MessagingDomainError(
      'VALIDATION_FAILED',
      'Assignment rule action must select UNASSIGNED, DEFAULT, or AVAILABLE.',
    );
  if (actions.assign === 'DEFAULT' && typeof actions.membershipId !== 'string')
    throw new MessagingDomainError(
      'VALIDATION_FAILED',
      'Default assignment requires a membershipId.',
    );
  if (
    actions.priority !== undefined &&
    !['LOW', 'NORMAL', 'HIGH', 'URGENT'].includes(String(actions.priority))
  )
    throw new MessagingDomainError(
      'VALIDATION_FAILED',
      'Assignment rule priority action is invalid.',
    );
}

export async function updateAssignmentRule(
  db: Db,
  input: {
    actor: MessagingActorContext;
    ruleId: string;
    name?: string;
    position?: number;
    isEnabled?: boolean;
    conditions?: Record<string, unknown>;
    actions?: Record<string, unknown>;
    expectedVersion: string;
  },
) {
  return db.transaction().execute(async (tx) => {
    const { organizationId } = input.actor;
    if (input.position !== undefined) {
      await lockRuleOrder(tx as Db, organizationId);
      const collision = await sql`select 1 from messaging.assignment_rules
        where organization_id=${organizationId} and position=${input.position} and id<>${input.ruleId}`.execute(tx);
      if (collision.rows.length)
        throw new MessagingDomainError('STALE_VERSION', 'That assignment rule position is already in use.');
    }
    if (input.conditions || input.actions) {
      const current = await sql<{
        conditions: Record<string, unknown>;
        actions: Record<string, unknown>;
      }>`select conditions,actions from messaging.assignment_rules
        where organization_id=${organizationId} and id=${input.ruleId}`.execute(tx);
      if (!current.rows[0])
        throw new MessagingDomainError('CONVERSATION_NOT_FOUND', 'Assignment rule was not found.');
      validateAssignmentRule(
        input.conditions ?? current.rows[0].conditions,
        input.actions ?? current.rows[0].actions,
      );
    }
    const result = await sql<{ id: string; version: string }>`update messaging.assignment_rules
      set name=coalesce(${input.name?.trim() ?? null},name),position=coalesce(${input.position ?? null},position),
        is_enabled=coalesce(${input.isEnabled ?? null},is_enabled),
        conditions=coalesce(${input.conditions ? JSON.stringify(input.conditions) : null}::jsonb,conditions),
        actions=coalesce(${input.actions ? JSON.stringify(input.actions) : null}::jsonb,actions),
        updated_by_membership_id=${input.actor.membershipId},updated_at=now(),version=version+1
      where organization_id=${organizationId} and id=${input.ruleId} and version=${input.expectedVersion}::bigint
      returning id,version::text`.execute(tx);
    if (!result.rows[0])
      throw new MessagingDomainError('STALE_VERSION', 'Assignment rule changed before this request.');
    return result.rows[0];
  });
}

export async function processMessagingAssignmentRules(db: Db, limit = 25): Promise<number> {
  const candidates = await sql<{
    organization_id: string;
    conversation_id: string;
    channel_kind: string;
    priority: string;
  }>`select conversation.organization_id,conversation.id conversation_id,conversation.channel_kind,conversation.priority from messaging.conversations conversation where conversation.assignee_membership_id is null and conversation.status in ('NEW','OPEN') and (conversation.channel_kind<>'WEBSITE' or conversation.last_inbound_at is not null) and exists(select 1 from messaging.assignment_rules rule where rule.organization_id=conversation.organization_id and rule.is_enabled) order by conversation.created_at,conversation.id limit ${Math.min(Math.max(limit, 1), 100)}`.execute(
    db,
  );
  let applied = 0;
  for (const candidate of candidates.rows) {
    const rules = await sql<{
      id: string;
      conditions: Record<string, unknown>;
      actions: Record<string, unknown>;
      updated_by_membership_id: string;
    }>`select id,conditions,actions,updated_by_membership_id from messaging.assignment_rules where organization_id=${candidate.organization_id} and is_enabled order by position,id`.execute(
      db,
    );
    const rule = rules.rows.find(
      (item) =>
        (item.conditions.channelKind === undefined ||
          item.conditions.channelKind === candidate.channel_kind) &&
        (item.conditions.priority === undefined || item.conditions.priority === candidate.priority),
    );
    if (!rule) continue;
    let assignee: string | null = null;
    if (rule.actions.assign === 'DEFAULT' && typeof rule.actions.membershipId === 'string')
      assignee = rule.actions.membershipId;
    if (rule.actions.assign === 'AVAILABLE') {
      const selected = await sql<{
        membership_id: string;
      }>`select availability.membership_id from messaging.agent_availability availability join iam.organization_memberships membership on membership.organization_id=availability.organization_id and membership.id=availability.membership_id where availability.organization_id=${candidate.organization_id} and availability.status='ONLINE' and availability.last_heartbeat_at>now()-interval '2 minutes' and availability.capacity>0 and membership.status='ACTIVE' order by (select count(*) from messaging.conversations work where work.organization_id=availability.organization_id and work.assignee_membership_id=availability.membership_id and work.status in ('NEW','OPEN','PENDING')),availability.updated_at,availability.membership_id limit 1`.execute(
        db,
      );
      assignee = selected.rows[0]?.membership_id ?? null;
    }
    const priority =
      typeof rule.actions.priority === 'string' ? rule.actions.priority : candidate.priority;
    const result = await db.transaction().execute(async (tx) => {
      const updated = await sql<{
        version: string;
      }>`update messaging.conversations set assignee_membership_id=${assignee}::uuid,assigned_at=case when ${assignee}::uuid is null then null else now() end,assigned_by_membership_id=case when ${assignee}::uuid is null then null else ${rule.updated_by_membership_id}::uuid end,priority=${priority},updated_at=now(),version=version+1 where organization_id=${candidate.organization_id} and id=${candidate.conversation_id} and assignee_membership_id is null returning version::text`.execute(
        tx,
      );
      if (!updated.rows[0]) return false;
      await sql`insert into messaging.conversation_assignment_events(organization_id,conversation_id,new_assignee_membership_id,actor_membership_id,assignment_source,reason,conversation_version) values(${candidate.organization_id},${candidate.conversation_id},${assignee},${rule.updated_by_membership_id},'RULE',${`Rule ${rule.id}`},${updated.rows[0].version}::bigint)`.execute(
        tx,
      );
      await sql`insert into messaging.conversation_events(organization_id,conversation_id,event_type,actor_membership_id,to_value,reason) values(${candidate.organization_id},${candidate.conversation_id},'ASSIGNMENT_CHANGED',${rule.updated_by_membership_id},${JSON.stringify({ assigneeMembershipId: assignee, priority })}::jsonb,${`Rule ${rule.id}`})`.execute(
        tx,
      );
      const payload = {
        conversationId: candidate.conversation_id,
        assigneeMembershipId: assignee,
        recipientMembershipId: assignee,
        priority,
        version: updated.rows[0].version,
        ruleId: rule.id,
      };
      await appendRealtimeEvent(tx as Db, {
        organizationId: candidate.organization_id,
        audienceType: 'ORGANIZATION',
        conversationId: candidate.conversation_id,
        eventType: 'messaging.conversation.assigned.v1',
        aggregateId: candidate.conversation_id,
        aggregateVersion: updated.rows[0].version,
        payload,
      });
      await sql`insert into platform.outbox_events(organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at) values(${candidate.organization_id},'messaging.conversation.assigned.v1',1,'messaging.conversation',${candidate.conversation_id},${updated.rows[0].version}::bigint,${JSON.stringify(payload)}::jsonb,now())`.execute(
        tx,
      );
      return true;
    });
    if (result) applied += 1;
  }
  return applied;
}
