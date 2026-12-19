import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from '../index.js';

export async function up(db: Kysely<DatabaseSchema>): Promise<void> {
  await sql`
    insert into notifications.notification_policies
      (notification_type, delivery_requirement, category, default_priority, contains_sensitive_data)
    select notification_type, 'REQUIRED_OPERATIONAL', 'SECURITY', 'HIGH', true
    from unnest(array[
      'IAM_EMAIL_CHANGE_REQUESTED',
      'IAM_EMAIL_CHANGED',
      'IAM_PASSWORD_CHANGED',
      'IAM_ACCESS_CHANGED',
      'IAM_MEMBERSHIP_ACTIVE',
      'IAM_MEMBERSHIP_DISABLED',
      'IAM_MEMBERSHIP_REMOVED',
      'IAM_OWNER_TRANSFERRED',
      'IAM_SESSIONS_REVOKED',
      'IAM_TWO_FACTOR_POLICY_CHANGED',
      'IAM_TWO_FACTOR_ADMIN_RESET',
      'IAM_TWO_FACTOR_ENROLLMENT_STARTED',
      'IAM_TWO_FACTOR_ENABLED',
      'IAM_TWO_FACTOR_DISABLED',
      'IAM_TWO_FACTOR_BACKUP_CODES_REGENERATED',
      'IAM_TWO_FACTOR_RECOVERY_CODE_USED'
    ]::text[]) as types(notification_type)
    on conflict (notification_type) do nothing;

    insert into notifications.notification_channel_policies
      (notification_type, channel, enabled, automatic_enabled, manual_allowed)
    select notification_type, channel, true, true, false
    from unnest(array[
      'IAM_EMAIL_CHANGE_REQUESTED',
      'IAM_EMAIL_CHANGED',
      'IAM_PASSWORD_CHANGED',
      'IAM_ACCESS_CHANGED',
      'IAM_MEMBERSHIP_ACTIVE',
      'IAM_MEMBERSHIP_DISABLED',
      'IAM_MEMBERSHIP_REMOVED',
      'IAM_OWNER_TRANSFERRED',
      'IAM_SESSIONS_REVOKED',
      'IAM_TWO_FACTOR_POLICY_CHANGED',
      'IAM_TWO_FACTOR_ADMIN_RESET',
      'IAM_TWO_FACTOR_ENROLLMENT_STARTED',
      'IAM_TWO_FACTOR_ENABLED',
      'IAM_TWO_FACTOR_DISABLED',
      'IAM_TWO_FACTOR_BACKUP_CODES_REGENERATED',
      'IAM_TWO_FACTOR_RECOVERY_CODE_USED'
    ]::text[]) as types(notification_type)
    cross join (values ('IN_APP'), ('EMAIL')) as channels(channel)
    on conflict (notification_type, channel) do nothing;
  `.execute(db);
}

export async function down(): Promise<void> {
  throw new Error('Security notification policies must not be removed automatically.');
}
