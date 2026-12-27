import { afterAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { encryptSecret } from '@maevelle/security';
import { createDatabase } from './index.js';
import { createOrganization } from './platform.js';
import { deliverPendingInvitationEmails, listMembershipInvitations } from './iam-invitations.js';

const database = createDatabase({
  connectionString: process.env.TEST_DATABASE_URL!,
  maxConnections: 4,
});
const key = { id: 'runtime-auth-key', value: Buffer.alloc(32, 11) };
afterAll(async () => database.close());

async function fixture() {
  const org = await createOrganization(database.db, {
    code: `invite-mail-${crypto.randomUUID().slice(0, 8)}`,
    displayName: 'Invitation test',
    timezone: 'UTC',
    defaultLocale: 'en',
    defaultCurrency: 'BDT',
  });
  const email = `owner-${crypto.randomUUID()}@example.test`;
  const user = await sql<{
    id: string;
  }>`insert into iam.users(name,email,email_normalized) values('Owner',${email},${email}) returning id`.execute(
    database.db,
  );
  const member = await sql<{
    id: string;
  }>`insert into iam.organization_memberships(organization_id,user_id,membership_type,status,activated_at) values(${org.id},${user.rows[0]!.id}::uuid,'OWNER','ACTIVE',now()) returning id`.execute(
    database.db,
  );
  const invited = `invited-${crypto.randomUUID()}@example.test`;
  const row = await sql<{
    id: string;
  }>`insert into iam.membership_invitations(organization_id,email,email_normalized,display_name,token_hash,token_prefix,encrypted_delivery_token,invited_by_membership_id,expires_at)
    values(${org.id}::uuid,${invited},${invited},'Invited',${crypto.randomUUID()},'test',${encryptSecret('invitation-secret', key)},${member.rows[0]!.id}::uuid,now()+interval '1 day') returning id`.execute(
    database.db,
  );
  return { organizationId: org.id, id: row.rows[0]!.id };
}

describe('team invitation email delivery', () => {
  it('keeps the organization sender stable when a temporary failure is retried', async () => {
    const data = await fixture();
    await sql`insert into settings.runtime_settings(organization_id,module,setting_key,value_json)
      values(${data.organizationId}::uuid,'email','email.fromName',${JSON.stringify('First Sender')}::jsonb)`.execute(
      database.db,
    );
    const senders: Array<string | undefined> = [];
    const adapter = {
      name: 'test',
      async send(request: { senderFrom?: string }) {
        senders.push(request.senderFrom);
        return senders.length === 1
          ? { status: 'FAILED' as const, retryable: true, errorCode: 'TEMPORARY' }
          : { status: 'SENT' as const };
      },
    };
    const defaults = {
      fromName: 'Default',
      fromAddress: 'default@example.test',
      replyTo: 'reply@example.test',
    };
    await deliverPendingInvitationEmails(
      database.db,
      adapter,
      key,
      'https://example.test',
      20,
      data.organizationId,
      defaults,
    );
    await sql`update settings.runtime_settings set value_json=${JSON.stringify('Second Sender')}::jsonb
      where organization_id=${data.organizationId}::uuid and setting_key='email.fromName'`.execute(
      database.db,
    );
    await sql`update iam.membership_invitations set delivery_lease_until=now()-interval '1 second' where id=${data.id}::uuid`.execute(
      database.db,
    );
    await deliverPendingInvitationEmails(
      database.db,
      adapter,
      key,
      'https://example.test',
      20,
      data.organizationId,
      defaults,
    );
    expect(senders).toEqual([
      'First Sender <default@example.test>',
      'First Sender <default@example.test>',
    ]);
  });
  it('respects the organization email switch and operational pause', async () => {
    const data = await fixture();
    let calls = 0;
    const adapter = {
      name: 'test',
      async send() {
        calls++;
        return { status: 'SENT' as const };
      },
    };
    await sql`insert into settings.runtime_settings(organization_id,module,setting_key,value_json)
      values(${data.organizationId}::uuid,'email','email.enabled','false'::jsonb)`.execute(
      database.db,
    );
    expect(
      await deliverPendingInvitationEmails(
        database.db,
        adapter,
        key,
        'https://example.test',
        20,
        data.organizationId,
      ),
    ).toBe(0);
    await sql`delete from settings.runtime_settings where organization_id=${data.organizationId}::uuid and setting_key='email.enabled'`.execute(
      database.db,
    );
    await sql`insert into platform.operational_controls(organization_id,control_key,control_type,enabled)
      values(${data.organizationId}::uuid,'email_delivery_enabled','KILL_SWITCH',false)`.execute(
      database.db,
    );
    expect(
      await deliverPendingInvitationEmails(
        database.db,
        adapter,
        key,
        'https://example.test',
        20,
        data.organizationId,
      ),
    ).toBe(0);
    expect(calls).toBe(0);
  });
  it('stops for review when a worker disappeared during a send', async () => {
    const data = await fixture();
    await sql`update iam.membership_invitations set delivery_lease_until=now()-interval '1 second',delivery_attempt_count=1 where id=${data.id}::uuid`.execute(
      database.db,
    );
    let calls = 0;
    const adapter = {
      name: 'test',
      async send() {
        calls++;
        return { status: 'SENT' as const };
      },
    };
    expect(
      await deliverPendingInvitationEmails(
        database.db,
        adapter,
        key,
        'https://example.test',
        20,
        data.organizationId,
      ),
    ).toBe(0);
    expect(calls).toBe(0);
    expect(
      (await listMembershipInvitations(database.db, data.organizationId)).items[0]!.delivery_state,
    ).toBe('NEEDS_ATTENTION');
  });
  it('stops permanent or uncertain failures until an operator renews the invitation', async () => {
    const data = await fixture();
    let calls = 0;
    const adapter = {
      name: 'test',
      async send() {
        calls++;
        return { status: 'FAILED' as const, retryable: false, errorCode: 'UNKNOWN_OUTCOME' };
      },
    };
    expect(
      await deliverPendingInvitationEmails(
        database.db,
        adapter,
        key,
        'https://example.test',
        20,
        data.organizationId,
      ),
    ).toBe(1);
    expect(
      await deliverPendingInvitationEmails(
        database.db,
        adapter,
        key,
        'https://example.test',
        20,
        data.organizationId,
      ),
    ).toBe(0);
    expect(calls).toBe(1);
    const state = await sql<{
      last_delivery_error_code: string;
    }>`select last_delivery_error_code from iam.membership_invitations where id=${data.id}::uuid`.execute(
      database.db,
    );
    expect(state.rows[0]!.last_delivery_error_code).toBe('UNKNOWN_OUTCOME');
    expect(
      (await listMembershipInvitations(database.db, data.organizationId)).items[0]!.delivery_state,
    ).toBe('NEEDS_ATTENTION');
  });

  it('waits before retrying temporary failures', async () => {
    const data = await fixture();
    const adapter = {
      name: 'test',
      async send() {
        return { status: 'FAILED' as const, retryable: true, errorCode: 'TEMPORARY' };
      },
    };
    expect(
      await deliverPendingInvitationEmails(
        database.db,
        adapter,
        key,
        'https://example.test',
        20,
        data.organizationId,
      ),
    ).toBe(1);
    expect(
      await deliverPendingInvitationEmails(
        database.db,
        adapter,
        key,
        'https://example.test',
        20,
        data.organizationId,
      ),
    ).toBe(0);
    expect(
      (await listMembershipInvitations(database.db, data.organizationId)).items[0]!.delivery_state,
    ).toBe('RETRY_SCHEDULED');
  });

  it('does not erase a replacement invitation when the old send finishes', async () => {
    const data = await fixture();
    const replacement = encryptSecret('replacement-secret', key);
    const adapter = {
      name: 'test',
      async send() {
        await sql`update iam.membership_invitations set encrypted_delivery_token=${replacement},version=version+1,delivery_lease_until=null where id=${data.id}::uuid`.execute(
          database.db,
        );
        return { status: 'SENT' as const };
      },
    };
    await deliverPendingInvitationEmails(
      database.db,
      adapter,
      key,
      'https://example.test',
      20,
      data.organizationId,
    );
    const state = await sql<{
      encrypted_delivery_token: string;
      last_sent_at: Date | null;
    }>`select encrypted_delivery_token,last_sent_at from iam.membership_invitations where id=${data.id}::uuid`.execute(
      database.db,
    );
    expect(state.rows[0]!.encrypted_delivery_token).toBe(replacement);
    expect(state.rows[0]!.last_sent_at).toBeNull();
  });

  it('does not mark an expired in-flight lease as safely sent', async () => {
    const data = await fixture();
    const adapter = {
      name: 'test',
      async send() {
        await sql`update iam.membership_invitations set delivery_lease_until=now()-interval '1 second' where id=${data.id}::uuid`.execute(
          database.db,
        );
        return { status: 'SENT' as const };
      },
    };
    await deliverPendingInvitationEmails(
      database.db,
      adapter,
      key,
      'https://example.test',
      20,
      data.organizationId,
    );
    await deliverPendingInvitationEmails(
      database.db,
      adapter,
      key,
      'https://example.test',
      20,
      data.organizationId,
    );
    const state = (await listMembershipInvitations(database.db, data.organizationId)).items[0]!;
    expect(state.delivery_state).toBe('NEEDS_ATTENTION');
    expect(state.last_sent_at).toBeNull();
  });
});
