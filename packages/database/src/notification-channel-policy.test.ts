import { afterAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { createDatabase } from './index.js';
import { createOrganization } from './platform.js';
import { updateNotificationChannelEnabled } from './notification-channel-policy.js';

const database = createDatabase({
  connectionString: process.env.TEST_DATABASE_URL!,
  maxConnections: 3,
});
afterAll(async () => database.close());

describe('notification channel switch', () => {
  it('preserves automatic and manual settings for each organization and channel', async () => {
    const org = await createOrganization(database.db, {
      code: `policy-${crypto.randomUUID().slice(0, 8)}`,
      displayName: 'Policy test',
      timezone: 'UTC',
      defaultLocale: 'en',
      defaultCurrency: 'BDT',
    });
    const email = `policy-${crypto.randomUUID()}@example.test`;
    const user = await sql<{
      id: string;
    }>`insert into iam.users(name,email,email_normalized) values('Policy test',${email},${email}) returning id`.execute(
      database.db,
    );
    for (const channel of ['EMAIL', 'SMS'] as const) {
      await sql`insert into notifications.organization_policy_overrides(organization_id,notification_type,channel,enabled,automatic_enabled,manual_allowed)
        values(${org.id}::uuid,'ORDER_PLACED',${channel},true,false,false)`.execute(database.db);
      const result = await updateNotificationChannelEnabled(database.db, {
        organizationId: org.id,
        actorId: user.rows[0]!.id,
        notificationType: 'ORDER_PLACED',
        channel,
        enabled: false,
        reason: 'Test channel switch',
      });
      expect(result).toMatchObject({
        enabled: false,
        automatic_enabled: false,
        manual_allowed: false,
      });
    }
    await Promise.all([
      updateNotificationChannelEnabled(database.db, {
        organizationId: org.id,
        actorId: user.rows[0]!.id,
        notificationType: 'ORDER_PLACED',
        channel: 'EMAIL',
        enabled: true,
        reason: 'Concurrent channel update',
      }),
      sql`update notifications.organization_policy_overrides set manual_allowed=true where organization_id=${org.id}::uuid and notification_type='ORDER_PLACED' and channel='EMAIL'`.execute(
        database.db,
      ),
    ]);
    const concurrent = await sql<{
      enabled: boolean;
      automatic_enabled: boolean;
      manual_allowed: boolean;
    }>`select enabled,automatic_enabled,manual_allowed from notifications.organization_policy_overrides where organization_id=${org.id}::uuid and notification_type='ORDER_PLACED' and channel='EMAIL'`.execute(
      database.db,
    );
    expect(concurrent.rows[0]).toMatchObject({
      enabled: true,
      automatic_enabled: false,
      manual_allowed: true,
    });
    const audit = await sql<{
      count: string;
    }>`select count(*)::text count from audit.audit_events where organization_id=${org.id}::uuid and action='notifications.channel_enabled_updated'`.execute(
      database.db,
    );
    expect(Number(audit.rows[0]!.count)).toBe(3);
    const unknown = await createOrganization(database.db, {
      code: `policy-other-${crypto.randomUUID().slice(0, 8)}`,
      displayName: 'Other test',
      timezone: 'UTC',
      defaultLocale: 'en',
      defaultCurrency: 'BDT',
    });
    const rows = await sql<{
      count: string;
    }>`select count(*)::text count from notifications.organization_policy_overrides where organization_id=${unknown.id}::uuid`.execute(
      database.db,
    );
    expect(rows.rows[0]!.count).toBe('0');
    await expect(
      updateNotificationChannelEnabled(database.db, {
        organizationId: org.id,
        actorId: user.rows[0]!.id,
        notificationType: 'NOT_A_POLICY',
        channel: 'EMAIL',
        enabled: false,
        reason: 'Test missing policy',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
