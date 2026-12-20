import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from './index.js';
import { appendAuditEvent } from './platform.js';

export class ChannelPolicyError extends Error {
  constructor(
    public readonly code: 'NOT_FOUND' | 'VALIDATION_FAILED',
    message: string,
  ) {
    super(message);
  }
}

/** Change only the channel switch, preserving automatic and manual options even on conflict. */
export async function updateNotificationChannelEnabled(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    notificationType: string;
    channel: 'EMAIL' | 'SMS';
    enabled: boolean;
    reason: string;
  },
) {
  if (!input.reason.trim())
    throw new ChannelPolicyError('VALIDATION_FAILED', 'A reason is required.');
  return db.transaction().execute(async (tx) => {
    const before = await sql<{ enabled: boolean }>`select coalesce(o.enabled,cp.enabled) enabled
      from notifications.notification_channel_policies cp
      left join notifications.organization_policy_overrides o
        on o.organization_id=${input.organizationId}::uuid and o.notification_type=cp.notification_type and o.channel=cp.channel
      where cp.notification_type=${input.notificationType} and cp.channel=${input.channel}`.execute(
      tx,
    );
    if (!before.rows[0]) throw new ChannelPolicyError('NOT_FOUND', 'Channel policy was not found.');
    const result = await sql<{
      notification_type: string;
      enabled: boolean;
      automatic_enabled: boolean;
      manual_allowed: boolean;
    }>`
      insert into notifications.organization_policy_overrides
        (organization_id,notification_type,channel,enabled,automatic_enabled,manual_allowed,updated_by_actor_id)
      select ${input.organizationId}::uuid,cp.notification_type,cp.channel,${input.enabled},cp.automatic_enabled,cp.manual_allowed,${input.actorId}::uuid
      from notifications.notification_channel_policies cp where cp.notification_type=${input.notificationType} and cp.channel=${input.channel}
      on conflict(organization_id,notification_type,channel) do update
        set enabled=excluded.enabled,updated_by_actor_id=excluded.updated_by_actor_id,updated_at=now()
      returning notification_type,enabled,automatic_enabled,manual_allowed`.execute(tx);
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'notifications.channel_enabled_updated',
      targetType: 'notifications.notification_policy',
      reason: input.reason.trim(),
      beforeDiff: { enabled: before.rows[0].enabled },
      afterDiff: { enabled: input.enabled },
      metadata: { notificationType: input.notificationType, channel: input.channel },
    });
    return result.rows[0]!;
  });
}
