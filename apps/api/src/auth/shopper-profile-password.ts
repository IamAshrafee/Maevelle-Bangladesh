import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { sql, type DatabaseClient } from '@maevelle/database';
import { CheckoutError } from '@maevelle/database/checkout';
import {
  auditShopperSecurity,
  shopperSecurityTransaction,
  type ShopperSecurityOwner,
} from '@maevelle/database/shopper';

export async function verifyShopperProfilePassword(
  database: DatabaseClient,
  owner: ShopperSecurityOwner,
  password: string,
) {
  const credential = await shopperSecurityTransaction(
    database.db,
    owner,
    false,
    async (tx) =>
      (
        await sql<{ password: string | null }>`select password from iam.shopper_auth_accounts
      where user_id=${owner.userId} and provider_id='credential'`.execute(tx)
      ).rows[0],
  );
  const hash = credential?.password;
  if (!hash || !(await verifyPassword({ hash, password })))
    throw new CheckoutError('INVALID_REQUEST', 'The current password is incorrect.');
  return hash;
}

export async function changeShopperProfilePassword(
  database: DatabaseClient,
  owner: ShopperSecurityOwner,
  input: { currentPassword: string; newPassword: string },
) {
  const oldHash = await verifyShopperProfilePassword(database, owner, input.currentPassword);
  if (input.currentPassword === input.newPassword)
    throw new CheckoutError(
      'INVALID_REQUEST',
      'Choose a password different from your current password.',
    );
  const replacement = await hashPassword(input.newPassword);
  return shopperSecurityTransaction(database.db, owner, true, async (tx) => {
    const changed =
      await sql`update iam.shopper_auth_accounts set password=${replacement},updated_at=now()
      where user_id=${owner.userId} and provider_id='credential' and password=${oldHash} returning id`.execute(
        tx,
      );
    if (!changed.rows.length)
      throw new CheckoutError('OWNER_CHANGED', 'Your credentials changed. Sign in again.');
    await sql`update iam.shopper_email_changes set closed_at=clock_timestamp()
      where organization_id=${owner.organizationId} and user_id=${owner.userId} and closed_at is null`.execute(
      tx,
    );
    await auditShopperSecurity(tx, owner, 'password_changed');
    return (
      await sql<{ email: string; version: number }>`select email,shopper_session_version version
      from iam.users where id=${owner.userId}`.execute(tx)
    ).rows[0]!;
  });
}
