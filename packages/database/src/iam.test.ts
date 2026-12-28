import { afterAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';

import { decryptSecret, type EncryptionKey } from '@maevelle/security';

import { createDatabase } from './index.js';
import {
  acceptMembershipInvitation,
  changeMemberLifecycle,
  createMembershipInvitation,
  inspectMembershipInvitation,
  IamError,
  membershipCanAccessScope,
  replaceMemberPermissions,
  resetMemberTwoFactor,
  resendMembershipInvitation,
  resolveTwoFactorAccessState,
  revokeMembershipInvitation,
  transferOwnership,
  updateOrganizationTwoFactorPolicy,
} from './iam.js';
import { createOrganization, createOwnerMembership, findActiveAdminContext } from './platform.js';
import { createLocation } from './warehouse.js';

const database = createDatabase({
  connectionString: process.env.TEST_DATABASE_URL!,
  maxConnections: 6,
});
const invitationKey: EncryptionKey = {
  id: 'test-invitation-key',
  value: Buffer.alloc(32, 7),
};

afterAll(async () => database.close());

async function createUser(label: string) {
  const email = `${label}-${crypto.randomUUID()}@example.test`.toLowerCase();
  return (
    await sql<{ id: string; email: string }>`
      insert into iam.users (name, email, email_normalized, email_verified)
      values (${label}, ${email}, ${email}, true)
      returning id::text, email
    `.execute(database.db)
  ).rows[0]!;
}

async function createFixture(label: string) {
  const organization = await createOrganization(database.db, {
    code: `iam-${label}-${crypto.randomUUID().slice(0, 8)}`,
    displayName: `IAM ${label}`,
    timezone: 'UTC',
    defaultLocale: 'en',
    defaultCurrency: 'USD',
  });
  const owner = await createUser(`${label}-owner`);
  await createOwnerMembership(database.db, organization.id, owner.id, `${label} Owner`);
  const ownerMembership = (
    await sql<{ id: string; version: string }>`
      select id::text, version::text from iam.organization_memberships
      where organization_id = ${organization.id}::uuid and user_id = ${owner.id}::uuid
    `.execute(database.db)
  ).rows[0]!;
  return {
    organizationId: organization.id,
    owner,
    ownerMembership,
    actor: {
      organizationId: organization.id,
      userId: owner.id,
      membershipId: ownerMembership.id,
    },
  };
}

async function createStandardMember(organizationId: string, label: string) {
  const user = await createUser(label);
  const membership = (
    await sql<{ id: string; version: string }>`
      insert into iam.organization_memberships (
        organization_id, user_id, membership_type, status, display_name, activated_at
      ) values (${organizationId}::uuid, ${user.id}::uuid, 'STANDARD', 'ACTIVE', ${label}, now())
      returning id::text, version::text
    `.execute(database.db)
  ).rows[0]!;
  return { user, membership };
}

describe('organization IAM', () => {
  it('creates an encrypted, idempotent invitation and accepts it exactly once', async () => {
    const fixture = await createFixture('invite');
    const email = `new-admin-${crypto.randomUUID()}@example.test`;
    const input = {
      actor: fixture.actor,
      email,
      displayName: 'New Administrator',
      capabilityCodes: ['catalog.view', 'orders.view'],
      scopes: [],
      idempotencyKey: crypto.randomUUID(),
      encryptionKey: invitationKey,
    } as const;
    const created = await createMembershipInvitation(database.db, input);
    const repeated = await createMembershipInvitation(database.db, input);
    expect(repeated).toMatchObject({ invitationId: created.invitationId, repeated: true });

    const stored = (
      await sql<{ encrypted_delivery_token: string; token_hash: string }>`
        select encrypted_delivery_token, token_hash from iam.membership_invitations
        where id = ${created.invitationId}::uuid
      `.execute(database.db)
    ).rows[0]!;
    expect(stored.encrypted_delivery_token).not.toContain(email);
    const token = decryptSecret(stored.encrypted_delivery_token, invitationKey);
    expect(stored.token_hash).not.toBe(token);

    const accepted = await acceptMembershipInvitation(database.db, {
      token,
      passwordHash: 'already-hashed-for-domain-test',
    });
    expect(accepted.alreadyAccepted).toBe(false);
    await expect(acceptMembershipInvitation(database.db, { token })).resolves.toMatchObject({
      membershipId: accepted.membershipId,
      alreadyAccepted: true,
    });
    const state = await sql<{
      status: string;
      encrypted_delivery_token: string | null;
      grants: string[];
      audit_count: string;
      outbox_count: string;
    }>`
      select invitation.status, invitation.encrypted_delivery_token,
        (select array_agg(capability_code order by capability_code)
          from iam.membership_capability_grants where membership_id = invitation.accepted_membership_id) grants,
        (select count(*)::text from audit.audit_events where target_id = invitation.id) audit_count,
        (select count(*)::text from platform.outbox_events where aggregate_id = invitation.id) outbox_count
      from iam.membership_invitations invitation where invitation.id = ${created.invitationId}::uuid
    `.execute(database.db);
    expect(state.rows[0]).toMatchObject({
      status: 'ACCEPTED',
      encrypted_delivery_token: null,
      grants: ['catalog.view', 'orders.view'],
      audit_count: '2',
      outbox_count: '2',
    });
  });

  it('rejects duplicate pending invitations and idempotency-key payload changes', async () => {
    const fixture = await createFixture('duplicate');
    const email = `duplicate-${crypto.randomUUID()}@example.test`;
    const key = crypto.randomUUID();
    await createMembershipInvitation(database.db, {
      actor: fixture.actor,
      email,
      displayName: 'Duplicate Target',
      capabilityCodes: ['catalog.view'],
      scopes: [],
      idempotencyKey: key,
      encryptionKey: invitationKey,
    });
    await expect(
      createMembershipInvitation(database.db, {
        actor: fixture.actor,
        email,
        displayName: 'Changed Target',
        capabilityCodes: ['catalog.view'],
        scopes: [],
        idempotencyKey: key,
        encryptionKey: invitationKey,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      createMembershipInvitation(database.db, {
        actor: fixture.actor,
        email,
        displayName: 'Duplicate Target',
        capabilityCodes: ['catalog.view'],
        scopes: [],
        encryptionKey: invitationKey,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('rejects superseded, revoked and expired invitation links before creating an account', async () => {
    const fixture = await createFixture('invite-recovery');
    const createInput = {
      actor: fixture.actor,
      email: `recovery-${crypto.randomUUID()}@example.test`,
      displayName: 'Recovery test',
      capabilityCodes: ['catalog.view'],
      scopes: [],
      encryptionKey: invitationKey,
    };
    const created = await createMembershipInvitation(database.db, createInput);
    const getDeliveryToken = async (id: string) => {
      const token = await sql<{ encrypted_delivery_token: string }>`
        select encrypted_delivery_token from iam.membership_invitations where id = ${id}::uuid
      `.execute(database.db);
      return decryptSecret(token.rows[0]!.encrypted_delivery_token, invitationKey);
    };
    const originalToken = await getDeliveryToken(created.invitationId);
    const renewed = await resendMembershipInvitation(database.db, {
      actor: fixture.actor,
      invitationId: created.invitationId,
      expectedVersion: created.version,
      encryptionKey: invitationKey,
    });
    await expect(inspectMembershipInvitation(database.db, originalToken))
      .rejects.toMatchObject({ code: 'INVITATION_INVALID' });
    const renewedToken = await getDeliveryToken(created.invitationId);
    await revokeMembershipInvitation(database.db, {
      actor: fixture.actor, invitationId: created.invitationId, expectedVersion: renewed.version,
      reason: 'Replaced invitation',
    });
    await expect(acceptMembershipInvitation(database.db, { token: renewedToken, passwordHash: 'test-hash' }))
      .rejects.toMatchObject({ code: 'INVITATION_REVOKED' });

    const expiring = await createMembershipInvitation(database.db, createInput);
    const expiredToken = await getDeliveryToken(expiring.invitationId);
    await sql`update iam.membership_invitations set created_at = now() - interval '2 hours',
      expires_at = now() - interval '1 hour'
      where id = ${expiring.invitationId}::uuid`.execute(database.db);
    await expect(inspectMembershipInvitation(database.db, expiredToken))
      .rejects.toMatchObject({ code: 'INVITATION_EXPIRED' });
    await expect(createMembershipInvitation(database.db, createInput))
      .resolves.toMatchObject({ repeated: false });
  });

  it('enforces delegation ceilings and optimistic concurrency for permission changes', async () => {
    const fixture = await createFixture('permissions');
    const delegator = await createStandardMember(fixture.organizationId, 'delegator');
    const target = await createStandardMember(fixture.organizationId, 'target');
    await sql`
      insert into iam.membership_capability_grants (membership_id, capability_code, created_by)
      values
        (${delegator.membership.id}::uuid, 'admin.team.permissions.manage', ${fixture.owner.id}::uuid),
        (${delegator.membership.id}::uuid, 'catalog.view', ${fixture.owner.id}::uuid)
    `.execute(database.db);
    const delegatorActor = {
      organizationId: fixture.organizationId,
      userId: delegator.user.id,
      membershipId: delegator.membership.id,
    };
    await expect(
      replaceMemberPermissions(database.db, {
        actor: delegatorActor,
        membershipId: target.membership.id,
        expectedVersion: 1,
        capabilityCodes: ['payments.view'],
        scopes: [],
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const changed = await replaceMemberPermissions(database.db, {
      actor: delegatorActor,
      membershipId: target.membership.id,
      expectedVersion: 1,
      capabilityCodes: ['catalog.view'],
      scopes: [],
      reason: 'Catalog access required',
    });
    expect(changed.version).toBe(2);
    await expect(
      replaceMemberPermissions(database.db, {
        actor: delegatorActor,
        membershipId: target.membership.id,
        expectedVersion: 1,
        capabilityCodes: [],
        scopes: [],
      }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
  });

  it('revokes authority immediately on suspension and protects Owner/self lifecycle', async () => {
    const fixture = await createFixture('lifecycle');
    const member = await createStandardMember(fixture.organizationId, 'operator');
    await sql`
      insert into iam.membership_capability_grants (membership_id, capability_code, created_by)
      values (${member.membership.id}::uuid, 'orders.view', ${fixture.owner.id}::uuid)
    `.execute(database.db);
    expect(
      await findActiveAdminContext(database.db, member.user.id, {
        organizationId: fixture.organizationId,
        requiredCapability: 'orders.view',
      }),
    ).toBeDefined();
    await changeMemberLifecycle(database.db, {
      actor: fixture.actor,
      membershipId: member.membership.id,
      action: 'SUSPEND',
      expectedVersion: 1,
      reason: 'Security response',
    });
    expect(
      await findActiveAdminContext(database.db, member.user.id, {
        organizationId: fixture.organizationId,
        requiredCapability: 'orders.view',
      }),
    ).toBeUndefined();
    const notices = await sql<{ channels: string[] }>`
      select array_agg(channel order by channel) channels
      from notifications.notifications
      where membership_id = ${member.membership.id}::uuid
        and notification_type = 'IAM_MEMBERSHIP_DISABLED'
    `.execute(database.db);
    expect(notices.rows[0]?.channels).toEqual(['EMAIL', 'IN_APP']);
    await expect(
      changeMemberLifecycle(database.db, {
        actor: fixture.actor,
        membershipId: fixture.ownerMembership.id,
        action: 'SUSPEND',
        expectedVersion: 1,
        reason: 'Should not work',
      }),
    ).rejects.toMatchObject({ code: 'OWNER_PROTECTED' });
    await expect(
      changeMemberLifecycle(database.db, {
        actor: {
          organizationId: fixture.organizationId,
          userId: member.user.id,
          membershipId: member.membership.id,
        },
        membershipId: member.membership.id,
        action: 'RESTORE',
        expectedVersion: 2,
        reason: 'Should not work',
      }),
    ).rejects.toBeInstanceOf(IamError);
  });

  it('validates location scopes against the tenant and enforces capability-specific scope access', async () => {
    const fixture = await createFixture('scopes');
    const other = await createFixture('other-scopes');
    const member = await createStandardMember(fixture.organizationId, 'scoped-operator');
    const allowed = await createLocation(database.db, {
      organizationId: fixture.organizationId,
      actorId: fixture.owner.id,
      code: `ALLOWED-${crypto.randomUUID().slice(0, 6)}`,
      name: 'Allowed Location',
      locationType: 'WAREHOUSE',
      capabilities: ['STOCK_HOLDING'],
    });
    const denied = await createLocation(database.db, {
      organizationId: fixture.organizationId,
      actorId: fixture.owner.id,
      code: `DENIED-${crypto.randomUUID().slice(0, 6)}`,
      name: 'Denied Location',
      locationType: 'WAREHOUSE',
      capabilities: ['STOCK_HOLDING'],
    });
    const foreign = await createLocation(database.db, {
      organizationId: other.organizationId,
      actorId: other.owner.id,
      code: `FOREIGN-${crypto.randomUUID().slice(0, 6)}`,
      name: 'Foreign Location',
      locationType: 'WAREHOUSE',
      capabilities: ['STOCK_HOLDING'],
    });
    await expect(
      replaceMemberPermissions(database.db, {
        actor: fixture.actor,
        membershipId: member.membership.id,
        expectedVersion: 1,
        capabilityCodes: ['inventory.view'],
        scopes: [
          {
            capabilityCode: 'inventory.view',
            scopeType: 'LOCATION',
            scopeId: foreign.id,
          },
        ],
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

    await replaceMemberPermissions(database.db, {
      actor: fixture.actor,
      membershipId: member.membership.id,
      expectedVersion: 1,
      capabilityCodes: ['inventory.view', 'admin.team.invite'],
      scopes: [{ capabilityCode: 'inventory.view', scopeType: 'LOCATION', scopeId: allowed.id }],
    });
    await expect(
      membershipCanAccessScope(
        database.db,
        member.membership.id,
        'inventory.view',
        'LOCATION',
        allowed.id,
      ),
    ).resolves.toBe(true);
    await expect(
      membershipCanAccessScope(
        database.db,
        member.membership.id,
        'inventory.view',
        'LOCATION',
        denied.id,
      ),
    ).resolves.toBe(false);
    const inviteInput = {
      actor: { organizationId: fixture.organizationId, userId: member.user.id, membershipId: member.membership.id },
      email: `warehouse-${crypto.randomUUID()}@example.test`,
      displayName: 'Warehouse operator',
      capabilityCodes: ['inventory.view'],
      encryptionKey: invitationKey,
    };
    await expect(createMembershipInvitation(database.db, { ...inviteInput, scopes: [] }))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(createMembershipInvitation(database.db, {
      ...inviteInput,
      scopes: [{ capabilityCode: 'inventory.view', scopeType: 'LOCATION', scopeId: denied.id }],
    })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(createMembershipInvitation(database.db, {
      ...inviteInput,
      scopes: [{ capabilityCode: 'inventory.view', scopeType: 'LOCATION', scopeId: allowed.id }],
    })).resolves.toMatchObject({ repeated: false });
  });

  it('transfers the single Owner relationship atomically', async () => {
    const fixture = await createFixture('owner-transfer');
    const successor = await createStandardMember(fixture.organizationId, 'successor');
    const transfer = {
      actor: fixture.actor,
      targetMembershipId: successor.membership.id,
      expectedOwnerVersion: 1,
      expectedTargetVersion: 1,
      reason: 'Planned ownership transition',
    };
    await expect(transferOwnership(database.db, transfer)).rejects.toMatchObject({ code: 'CONFLICT' });
    await sql`update iam.users set two_factor_enabled = true where id = ${successor.user.id}::uuid`.execute(database.db);
    const transferred = await transferOwnership(database.db, transfer);
    expect(transferred.ownerMembershipId).toBe(successor.membership.id);
    const owners = await sql<{ id: string; count: string }>`
      select min(id::text) id, count(*)::text count from iam.organization_memberships
      where organization_id = ${fixture.organizationId}::uuid and membership_type = 'OWNER' and status = 'ACTIVE'
    `.execute(database.db);
    expect(owners.rows[0]).toMatchObject({ id: successor.membership.id, count: '1' });
    const notices = await sql<{ membership_id: string; channel: string }>`
      select membership_id::text, channel from notifications.notifications
      where organization_id = ${fixture.organizationId}::uuid
        and notification_type = 'IAM_OWNER_TRANSFERRED'
    `.execute(database.db);
    for (const membershipId of [fixture.ownerMembership.id, successor.membership.id]) {
      expect(notices.rows.filter((notice) => notice.membership_id === membershipId)
        .map((notice) => notice.channel).sort()).toEqual(['EMAIL', 'IN_APP']);
    }
    await expect(
      transferOwnership(database.db, {
        actor: fixture.actor,
        targetMembershipId: successor.membership.id,
        expectedOwnerVersion: 1,
        expectedTargetVersion: 1,
        reason: 'Stale replay',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('allows removing a suspended member and reactivating a removed member via invitation', async () => {
    const fixture = await createFixture('removal-reinvite');
    const member = await createStandardMember(fixture.organizationId, 'rejoiner');

    // Suspend member (version 1 -> 2)
    const suspended = await changeMemberLifecycle(database.db, {
      actor: fixture.actor,
      membershipId: member.membership.id,
      action: 'SUSPEND',
      expectedVersion: 1,
      reason: 'Temporary suspension',
    });
    expect(suspended.status).toBe('DISABLED');

    // Remove member from DISABLED status (version 2 -> 3)
    const removed = await changeMemberLifecycle(database.db, {
      actor: fixture.actor,
      membershipId: member.membership.id,
      action: 'REMOVE',
      expectedVersion: 2,
      reason: 'Departed team',
    });
    expect(removed.status).toBe('REMOVED');

    // Re-invite the removed member back with new capabilities
    const inviteInput = {
      actor: fixture.actor,
      email: member.user.email,
      displayName: 'Rejoined Team Member',
      capabilityCodes: ['catalog.view'],
      scopes: [],
      idempotencyKey: crypto.randomUUID(),
      encryptionKey: invitationKey,
    } as const;
    const invitation = await createMembershipInvitation(database.db, inviteInput);
    const stored = (
      await sql<{ encrypted_delivery_token: string }>`
        select encrypted_delivery_token from iam.membership_invitations
        where id = ${invitation.invitationId}::uuid
      `.execute(database.db)
    ).rows[0]!;
    const token = decryptSecret(stored.encrypted_delivery_token, invitationKey);

    // Accept invitation as the existing user
    const accepted = await acceptMembershipInvitation(database.db, {
      token,
      passwordHash: 'test-hash-for-existing-user',
    });

    // Verify membership was safely reactivated with the same id
    expect(accepted.membershipId).toBe(member.membership.id);
    expect(accepted.alreadyAccepted).toBe(false);

    // Context resolution should now succeed with the newly granted capability
    const context = await findActiveAdminContext(database.db, member.user.id, {
      organizationId: fixture.organizationId,
      requiredCapability: 'catalog.view',
    });
    expect(context).toBeDefined();
    expect(context?.capabilities).toContain('catalog.view');
  });

  it('enforces capability-sensitive 2FA policy and protects administrative reset', async () => {
    const fixture = await createFixture('two-factor-policy');
    const protectedMember = await createStandardMember(fixture.organizationId, 'protected-member');
    const resetAdministrator = await createStandardMember(
      fixture.organizationId,
      'reset-administrator',
    );
    const unauthorizedMember = await createStandardMember(
      fixture.organizationId,
      'unauthorized-resetter',
    );
    await sql`
      insert into iam.membership_capability_grants (membership_id, capability_code, created_by)
      values
        (${protectedMember.membership.id}::uuid, 'admin.team.permissions.manage', ${fixture.owner.id}::uuid),
        (${resetAdministrator.membership.id}::uuid, 'admin.team.two_factor.reset', ${fixture.owner.id}::uuid)
    `.execute(database.db);

    const policy = await updateOrganizationTwoFactorPolicy(database.db, {
      actor: fixture.actor,
      expectedVersion: 0,
      mode: 'CRITICAL_CAPABILITIES',
      gracePeriodHours: 0,
      reason: 'Protect high-impact administrators',
    });
    expect(policy).toMatchObject({ mode: 'CRITICAL_CAPABILITIES', version: 1 });

    const protectedState = await resolveTwoFactorAccessState(
      database.db,
      protectedMember.user.id,
      fixture.organizationId,
    );
    expect(protectedState).toMatchObject({
      isRequired: true,
      enrollmentRequired: true,
      accessRestricted: true,
    });

    await sql`
      update iam.users set two_factor_enabled = true where id = ${protectedMember.user.id}::uuid
    `.execute(database.db);
    await sql`
      insert into iam.auth_two_factor (user_id, secret, backup_codes, verified)
      values (${protectedMember.user.id}::uuid, 'encrypted-test-secret', 'encrypted-test-codes', true)
    `.execute(database.db);

    await expect(
      resetMemberTwoFactor(database.db, {
        actor: {
          organizationId: fixture.organizationId,
          userId: unauthorizedMember.user.id,
          membershipId: unauthorizedMember.membership.id,
        },
        membershipId: protectedMember.membership.id,
        reason: 'Must not be authorized',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const resetActor = {
      organizationId: fixture.organizationId,
      userId: resetAdministrator.user.id,
      membershipId: resetAdministrator.membership.id,
    };
    await sql`
      update iam.users set two_factor_enabled = true where id = ${fixture.owner.id}::uuid
    `.execute(database.db);
    await sql`
      insert into iam.auth_two_factor (user_id, secret, backup_codes, verified)
      values (${fixture.owner.id}::uuid, 'encrypted-owner-secret', 'encrypted-owner-codes', true)
    `.execute(database.db);
    await expect(
      resetMemberTwoFactor(database.db, {
        actor: resetActor,
        membershipId: fixture.ownerMembership.id,
        reason: 'Must not reset Owner',
      }),
    ).rejects.toMatchObject({ code: 'OWNER_PROTECTED' });

    await expect(
      resetMemberTwoFactor(database.db, {
        actor: resetActor,
        membershipId: resetAdministrator.membership.id,
        reason: 'Must not reset self',
      }),
    ).rejects.toMatchObject({ code: 'SELF_CHANGE_FORBIDDEN' });

    await expect(
      resetMemberTwoFactor(database.db, {
        actor: fixture.actor,
        membershipId: protectedMember.membership.id,
        reason: 'Verified lost authenticator',
      }),
    ).resolves.toMatchObject({ reset: true, userId: protectedMember.user.id });

    const resetState = await sql<{
      two_factor_enabled: boolean;
      enrollment_count: string;
      audit_count: string;
      notification_count: string;
    }>`
      select user_record.two_factor_enabled,
        (select count(*)::text from iam.auth_two_factor where user_id = user_record.id) enrollment_count,
        (select count(*)::text from audit.audit_events where target_id = ${protectedMember.membership.id}::uuid and action = 'iam.two_factor.admin_reset') audit_count,
        (select count(*)::text from notifications.notifications where membership_id = ${protectedMember.membership.id}::uuid and notification_type = 'IAM_TWO_FACTOR_ADMIN_RESET') notification_count
      from iam.users user_record where user_record.id = ${protectedMember.user.id}::uuid
    `.execute(database.db);
    expect(resetState.rows[0]).toMatchObject({
      two_factor_enabled: false,
      enrollment_count: '0',
      audit_count: '1',
      notification_count: '2',
    });
  });

  it('records an audit event when owner membership is created at bootstrap', async () => {
    const fixture = await createFixture('owner-audit');
    const audits = await sql<{ action: string }>`
      select action from audit.audit_events
      where organization_id = ${fixture.organizationId}::uuid
        and action = 'iam.organization.owner_created'
    `.execute(database.db);
    expect(audits.rows.length).toBeGreaterThan(0);
  });
});
