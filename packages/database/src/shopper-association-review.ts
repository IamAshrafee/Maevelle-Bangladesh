import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from './index.js';
import { CustomerDomainError } from './customers.js';
import { unlinkCustomerAccount } from './customers/accounts.js';
import { appendAuditEvent } from './platform.js';

export async function decideShopperAssociation(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    shopperId: string;
    caseId: string;
    version: string;
    decision: 'UNLINK' | 'RESTORE_PREVIOUS_LINK';
    reason: string;
  },
) {
  const reason = input.reason.trim();
  if (reason.length < 3)
    throw new CustomerDomainError('VALIDATION_FAILED', 'Enter the decision reason.');
  return db.transaction().execute(async (tx) => {
    const review = (
      await sql<{ customer_id: string | null; version: string }>`
      select customer_id,version::text from customers.shopper_support_cases where organization_id=${input.organizationId}::uuid
        and shopper_user_id=${input.shopperId}::uuid and id=${input.caseId}::uuid
        and category='ASSOCIATION' and status='IN_REVIEW'`.execute(tx)
    ).rows[0];
    if (!review?.customer_id || review.version !== input.version)
      throw new CustomerDomainError(
        'CONFLICT',
        'Open the original customer association case in review and refresh its version.',
      );
    const customerId = review.customer_id;
    const customer =
      await sql`select id from customers.customers where organization_id=${input.organizationId}::uuid
      and id=${customerId}::uuid and status='ACTIVE' for update`.execute(tx);
    const locked =
      await sql`select 1 from customers.shopper_support_cases where id=${input.caseId}::uuid
      and version=${input.version}::bigint and status='IN_REVIEW' and customer_id=${customerId}::uuid for update`.execute(
        tx,
      );
    if (!locked.rows.length)
      throw new CustomerDomainError(
        'CONFLICT',
        'The association case changed. Refresh and try again.',
      );
    const association = (
      await sql<{ id: string; status: string }>`select id,status from customers.customer_accounts
      where organization_id=${input.organizationId}::uuid and customer_id=${customerId}::uuid and user_id=${input.shopperId}::uuid
      for update`.execute(tx)
    ).rows[0];
    const shopper = (
      await sql<{
        status: string;
        email_verified: boolean;
      }>`select status,email_verified from iam.users
      where id=${input.shopperId}::uuid and shopper_organization_id=${input.organizationId}::uuid and auth_realm='SHOPPER'
      for update`.execute(tx)
    ).rows[0];
    if (!customer.rows.length || !shopper || !association)
      throw new CustomerDomainError(
        'CONFLICT',
        'The original shopper association no longer matches this case.',
      );

    if (input.decision === 'UNLINK') {
      if (association.status !== 'ACTIVE')
        throw new CustomerDomainError('CONFLICT', 'This shopper association is already inactive.');
      await unlinkCustomerAccount(tx, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        customerId,
        reason,
      });
    } else {
      if (
        association.status !== 'UNLINKED' ||
        shopper.status !== 'ACTIVE' ||
        !shopper.email_verified
      )
        throw new CustomerDomainError(
          'CONFLICT',
          'Only the original, verified shopper can regain this inactive association.',
        );
      await sql`update customers.customer_accounts set status='ACTIVE',unlinked_at=null,unlinked_by=null,unlink_reason=null,
        updated_at=now(),version=version+1 where id=${association.id}::uuid`.execute(tx);
      await appendAuditEvent(tx, {
        organizationId: input.organizationId,
        actorType: 'USER',
        actorId: input.actorId,
        action: 'customers.customer.account_linked',
        targetType: 'customers.customer',
        targetId: customerId,
        reason,
        metadata: {
          userId: input.shopperId,
          caseId: input.caseId,
          method: 'RESTORE_PREVIOUS_LINK',
        },
      });
      await sql`insert into platform.outbox_events (organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at)
        values(${input.organizationId},'customers.customer.account_linked',1,'customers.customer',${customerId},1,
          ${JSON.stringify({ customerId, userId: input.shopperId, caseId: input.caseId, method: 'RESTORE_PREVIOUS_LINK' })}::jsonb,now())`.execute(
        tx,
      );
    }
    await sql`update iam.users set shopper_session_version=shopper_session_version+1,version=version+1,updated_at=now()
      where id=${input.shopperId}::uuid`.execute(tx);
    await sql`update iam.shopper_email_changes set closed_at=now() where organization_id=${input.organizationId}::uuid
      and user_id=${input.shopperId}::uuid and closed_at is null`.execute(tx);
    await sql`delete from iam.shopper_auth_verifications where value=${input.shopperId}`.execute(
      tx,
    );
    await sql`update customers.shopper_support_cases set status='RESOLVED',resolution=${reason},closed_at=now(),updated_at=now(),version=version+1
      where id=${input.caseId}::uuid`.execute(tx);
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'shopper.account.case_closed',
      targetType: 'shopper.account',
      targetId: input.shopperId,
      reason,
      metadata: { customerId, caseId: input.caseId, decision: input.decision },
    });
    return { id: input.caseId };
  });
}
