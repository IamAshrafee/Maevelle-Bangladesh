import { sql, type DatabaseClient } from '@maevelle/database';
import { appendAuditEvent } from '@maevelle/database/platform';

export async function recordShopperAuthActivity(
  database: DatabaseClient,
  identity: { id: string; organizationId: string },
  action: 'signed_in' | 'email_verified' | 'password_reset',
) {
  await database.db.transaction().execute(async (tx) => {
    if (action === 'signed_in')
      await sql`update iam.users set shopper_last_sign_in_at=clock_timestamp()
      where id=${identity.id}::uuid and shopper_organization_id=${identity.organizationId}::uuid`.execute(
        tx,
      );
    const customer = (
      await sql<{ customer_id: string }>`select customer_id from customers.customer_accounts
      where organization_id=${identity.organizationId}::uuid and user_id=${identity.id}::uuid and status='ACTIVE'`.execute(
        tx,
      )
    ).rows[0];
    await appendAuditEvent(tx, {
      organizationId: identity.organizationId,
      actorType: 'USER',
      actorId: identity.id,
      action: 'shopper.account.' + action,
      targetType: 'shopper.account',
      targetId: identity.id,
      metadata: { source: 'SHOPPER', customerId: customer?.customer_id ?? null },
    });
  });
}
