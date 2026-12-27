import { sql, type RawBuilder } from 'kysely';

import type { ConversationAccess } from './index.js';

type InboxScope = 'all' | 'mine' | 'unassigned';

// Website sessions can create a conversation before the visitor sends anything.
export const inboxVisibilitySql = sql`(c.channel_kind<>'WEBSITE' or c.last_inbound_at is not null)`;

// PostgreSQL orders at microsecond precision. JavaScript Date truncates to milliseconds.
export function timestampCursorSql(timestamp: RawBuilder<unknown>) {
  return sql<string>`to_char(${timestamp} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
}

export function isTimestampCursor(value: unknown): value is string {
  return typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3,6}Z$/.test(value)
    && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString() === `${value.slice(0, 23)}Z`;
}

export function isConversationCursorId(value: unknown): value is string {
  return typeof value === 'string'
    && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

export function inboxScopeSql(scope: InboxScope, membershipId: string) {
  switch (scope) {
    case 'mine':
      return sql`c.assignee_membership_id=${membershipId}::uuid`;
    case 'unassigned':
      return sql`c.assignee_membership_id is null`;
    case 'all':
      return sql`true`;
  }
}

export function conversationAccessSql(access: ConversationAccess, membershipId: string) {
  return access === 'ALL'
    ? sql`true`
    : sql`(${inboxScopeSql('unassigned', membershipId)} or ${inboxScopeSql('mine', membershipId)})`;
}
