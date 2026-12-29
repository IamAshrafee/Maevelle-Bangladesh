import { sql, type Kysely } from 'kysely';
export * from './shopper-security.js';
export * from './shopper-email-change.js';
export * from './shopper-support.js';
export * from './shopper-association-review.js';
export * from './shopper-verification-code.js';
export * from './shopper-auth-funnel.js';
import type { DatabaseSchema } from './index.js';
import { appendAuditEvent } from './platform.js';

export interface ShopperPrincipal {
  /** Server-only live shopper session proof; never serialize in a DTO. */
  readonly sessionKeyHash?: string;
  readonly sessionVersion?: number;
  readonly organizationId: string;
  readonly accountId: string;
  readonly customerId: string;
  readonly userId: string;
}

async function findMappedShopper(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  userId: string,
): Promise<ShopperPrincipal | null | undefined> {
  const existing = await sql<{
    id: string;
    customer_id: string;
    status: string;
    customer_status: string;
    user_active: boolean;
  }>`
      select account.id::text,account.customer_id::text,account.status,
        customer.status as customer_status,
        (identity.status='ACTIVE' and identity.email_verified=true) as user_active
      from customers.customer_accounts account
      join customers.customers customer
        on customer.organization_id=account.organization_id and customer.id=account.customer_id
      join iam.users identity on identity.id=account.user_id
      where account.organization_id=${organizationId} and account.user_id=${userId}::uuid
    `.execute(db);
  const link = existing.rows[0];
  return !link
    ? undefined
    : link.user_active && link.status === 'ACTIVE' && link.customer_status === 'ACTIVE'
      ? { organizationId, accountId: link.id, customerId: link.customer_id, userId }
      : null;
}

/**
 * Called only after a shopper-realm session has been verified. Never searches
 * CRM contacts by email or phone: historical contacts need a separate claim.
 */
export async function resolveOrEnrollShopper(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  userId: string,
  sessionVersion?: number,
): Promise<ShopperPrincipal | null> {
  const authority =
    sessionVersion === undefined
      ? undefined
      : await sql`select 1 from iam.shopper_login_users
    where id=${userId}::uuid and shopper_organization_id=${organizationId}::uuid
    and shopper_session_version=${sessionVersion} and status='ACTIVE' and email_verified`.execute(
          db,
        );
  if (authority && !authority.rows.length) return null;
  // Established sessions are read-only. Holding a user lock while waiting for
  // an account lock inverts the authority locks taken by Wishlist mutations.
  const mapped = await findMappedShopper(db, organizationId, userId);
  if (mapped !== undefined)
    return mapped
      ? { ...mapped, ...(sessionVersion === undefined ? {} : { sessionVersion }) }
      : null;
  return db.transaction().execute(async (tx) => {
    const identity = await sql<{ id: string; name: string }>`
      select id::text,name from iam.users
      where id=${userId}::uuid and status='ACTIVE' and email_verified=true
        and (${sessionVersion ?? null}::integer is null or (auth_realm='SHOPPER'
          and shopper_organization_id=${organizationId}::uuid and shopper_session_version=${sessionVersion ?? null}))
      for update
    `.execute(tx);
    const user = identity.rows[0];
    if (!user) return null;
    const existing = await findMappedShopper(tx, organizationId, userId);
    if (existing !== undefined)
      return existing
        ? { ...existing, ...(sessionVersion === undefined ? {} : { sessionVersion }) }
        : null;

    const customer = await sql<{ id: string }>`
      insert into customers.customers
        (organization_id,customer_number,display_name,first_source,latest_source)
      values (${organizationId},'CUS-' || upper(replace(uuidv7()::text,'-','')),
        ${user.name.trim() || 'Customer'},'STOREFRONT','STOREFRONT')
      returning id::text
    `.execute(tx);
    const customerId = customer.rows[0]!.id;
    const account = await sql<{ id: string }>`
      insert into customers.customer_accounts
        (organization_id,customer_id,user_id,link_type,status)
      values (${organizationId},${customerId}::uuid,${userId}::uuid,'GUEST_CONVERSION','ACTIVE')
      returning id::text
    `.execute(tx);
    await appendAuditEvent(tx, {
      organizationId,
      actorType: 'USER',
      actorId: userId,
      action: 'customers.customer.account_linked',
      targetType: 'customers.customer',
      targetId: customerId,
      metadata: { linkType: 'GUEST_CONVERSION', source: 'SHOPPER_REALM' },
    });
    await sql`
      insert into platform.outbox_events
        (organization_id,event_type,event_version,aggregate_type,aggregate_id,
          aggregate_version,payload,occurred_at)
      values (${organizationId},'customers.customer.account_linked',1,
        'customers.customer',${customerId}::uuid,1,
        ${JSON.stringify({ customerId, userId, linkType: 'GUEST_CONVERSION' })}::jsonb,now())
    `.execute(tx);
    return {
      organizationId,
      accountId: account.rows[0]!.id,
      customerId,
      userId,
      ...(sessionVersion === undefined ? {} : { sessionVersion }),
    };
  });
}
