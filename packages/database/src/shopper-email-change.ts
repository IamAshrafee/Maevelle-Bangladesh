import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from './index.js';
import { CheckoutError } from './checkout/types.js';
import {
  auditShopperSecurity,
  shopperSecurityTransaction,
  type ShopperSecurityOwner,
} from './shopper-security.js';
import {
  enqueueShopperEmailChange,
  type ShopperEmailChangeDelivery,
} from './shopper-change-mail.js';

type EmailChange = {
  id: string;
  oldEmail: string;
  newEmail: string;
  expiresAt: Date;
};

export async function requestShopperEmailChange(
  db: Kysely<DatabaseSchema>,
  owner: ShopperSecurityOwner,
  input: {
    id: string;
    email: string;
    tokenHash: string;
    expectedPassword: string;
    delivery: ShopperEmailChangeDelivery;
  },
) {
  return shopperSecurityTransaction(db, owner, true, async (tx) => {
    const identity = (
      await sql<{ email: string; version: number }>`
      select u.email_normalized email,u.shopper_session_version version
      from iam.users u join iam.shopper_auth_accounts cred on cred.user_id=u.id
      where u.id=${owner.userId} and cred.password=${input.expectedPassword}`.execute(tx)
    ).rows[0];
    if (!identity)
      throw new CheckoutError('OWNER_CHANGED', 'Your credentials changed. Sign in again.');
    if (identity.email === input.email)
      throw new CheckoutError(
        'INVALID_REQUEST',
        'Enter an email address different from your current one.',
      );
    const unavailable =
      await sql`select 1 from iam.shopper_login_users where email_normalized=${input.email}`.execute(
        tx,
      );
    if (unavailable.rows.length)
      throw new CheckoutError(
        'STALE_REVISION',
        'This email cannot be used. Enter a different address.',
      );
    await sql`update iam.shopper_email_changes set closed_at=clock_timestamp()
      where organization_id=${owner.organizationId} and user_id=${owner.userId} and closed_at is null`.execute(
      tx,
    );
    const request = (
      await sql<EmailChange>`
      insert into iam.shopper_email_changes(id,organization_id,user_id,old_email,new_email,token_hash,session_version,expires_at)
      values(${input.id},${owner.organizationId},${owner.userId},${identity.email},${input.email},${input.tokenHash},${identity.version},
        clock_timestamp()+interval '15 minutes')
      returning id,old_email "oldEmail",new_email "newEmail",expires_at "expiresAt"`.execute(tx)
    ).rows[0]!;
    await enqueueShopperEmailChange(
      tx,
      owner,
      request,
      'SHOPPER_EMAIL_CHANGE_VERIFICATION',
      input.delivery,
    );
    await auditShopperSecurity(tx, owner, 'email_change_requested');
    return request;
  });
}

export function cancelShopperEmailChange(db: Kysely<DatabaseSchema>, owner: ShopperSecurityOwner) {
  return shopperSecurityTransaction(db, owner, true, async (tx) => {
    const result = await sql`update iam.shopper_email_changes set closed_at=clock_timestamp()
      where organization_id=${owner.organizationId} and user_id=${owner.userId} and closed_at is null
      returning id`.execute(tx);
    if (result.rows.length) await auditShopperSecurity(tx, owner, 'email_change_cancelled');
  });
}

export async function confirmShopperEmailChange(
  db: Kysely<DatabaseSchema>,
  owner: ShopperSecurityOwner,
  input: { id: string; tokenHash: string; delivery: ShopperEmailChangeDelivery },
) {
  try {
    return await shopperSecurityTransaction(db, owner, true, async (tx) => {
      const request = (
        await sql<EmailChange>`
        select change.id,change.old_email "oldEmail",change.new_email "newEmail",change.expires_at "expiresAt"
        from iam.shopper_email_changes change join iam.users u on u.id=change.user_id
        where change.id=${input.id} and change.token_hash=${input.tokenHash}
          and change.user_id=${owner.userId} and change.organization_id=${owner.organizationId}
          and change.closed_at is null and change.expires_at>clock_timestamp()
          and change.session_version=u.shopper_session_version and change.old_email=u.email_normalized
        for update of change`.execute(tx)
      ).rows[0];
      if (!request)
        throw new CheckoutError(
          'NOT_FOUND',
          'This email change has expired or is no longer available.',
        );

      await sql`update iam.users set email=${request.newEmail},email_normalized=${request.newEmail},
        shopper_verified_at=clock_timestamp(), shopper_session_version=shopper_session_version+1,
        version=version+1,updated_at=now() where id=${owner.userId} and auth_realm='SHOPPER'`.execute(
        tx,
      );
      await sql`delete from iam.shopper_auth_verifications where value=${owner.userId}`.execute(tx);
      await sql`update iam.shopper_email_changes set closed_at=now(),completed_at=now()
        where id=${request.id}`.execute(tx);
      await enqueueShopperEmailChange(
        tx,
        owner,
        request,
        'SHOPPER_EMAIL_CHANGED_NOTICE',
        input.delivery,
      );
      await auditShopperSecurity(tx, owner, 'email_changed');
      return request;
    });
  } catch (error) {
    const constraint = error as { code?: string; constraint?: string };
    if (constraint.code === '23505' && constraint.constraint === 'shopper_login_email_unique')
      throw new CheckoutError(
        'STALE_REVISION',
        'This email cannot be used. Enter a different address.',
      );
    throw error;
  }
}
