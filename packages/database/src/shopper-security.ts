import { sql, type Kysely, type Transaction } from 'kysely';
import type { ShopperProfile, ShopperProfileInput } from '@maevelle/contracts';
import type { DatabaseSchema } from './index.js';
import { checkoutTransaction } from './checkout/commands.js';
import { lockCheckoutAuthority } from './checkout/authority.js';
import { CheckoutError, type CheckoutAuthority } from './checkout/types.js';
import { contactText } from './customers/delivery-contact.js';
import { CustomerIdentityValidationError, normalizeCustomerPhone } from './customer-identities.js';
import { appendAuditEvent } from './platform.js';

type Tx = Transaction<DatabaseSchema>;
export type ShopperSecurityOwner = Extract<CheckoutAuthority, { kind: 'ACCOUNT' }>;

export function auditShopperSecurity(tx: Tx, owner: ShopperSecurityOwner, action: string) {
  return appendAuditEvent(tx, {
    organizationId: owner.organizationId,
    actorType: 'USER',
    actorId: owner.userId,
    action: `shopper.account.${action}`,
    targetType: 'shopper.account',
    targetId: owner.userId,
    metadata: { source: 'SHOPPER', customerId: owner.customerId },
  });
}

export function shopperSecurityTransaction<T>(
  db: Kysely<DatabaseSchema>,
  owner: ShopperSecurityOwner,
  write: boolean,
  run: (tx: Tx) => Promise<T>,
  exclusiveSession = false,
) {
  return checkoutTransaction(db, async (tx) => {
    await lockCheckoutAuthority(tx, owner, {
      accountRead: !write,
      userWrite: write,
      exclusiveSession,
    });
    return run(tx);
  });
}

type ProfileRow = Omit<ShopperProfile, 'emailChangeAvailable' | 'pendingEmailChange'> & {
  pendingEmail: string | null;
  pendingExpiry: Date | null;
};
async function readProfile(
  tx: Tx,
  owner: ShopperSecurityOwner,
  emailChangeAvailable: boolean,
): Promise<ShopperProfile> {
  const result = await sql<ProfileRow>`
    select u.name, u.email, a.version::text revision, a.shopper_contact_mobile "contactMobile",
      pending.new_email "pendingEmail", pending.expires_at "pendingExpiry"
    from customers.customer_accounts a join iam.users u on u.id=a.user_id
    left join iam.shopper_email_changes pending on pending.organization_id=a.organization_id
      and pending.user_id=u.id and pending.closed_at is null and pending.expires_at>clock_timestamp()
      and pending.session_version=u.shopper_session_version and pending.old_email=u.email_normalized
    where a.organization_id=${owner.organizationId} and a.id=${owner.accountId} and a.user_id=${owner.userId}`.execute(
    tx,
  );
  const row = result.rows[0]!;
  return {
    name: row.name,
    email: row.email,
    revision: row.revision,
    contactMobile: row.contactMobile,
    emailChangeAvailable,
    pendingEmailChange:
      row.pendingExpiry && row.pendingEmail
        ? { email: row.pendingEmail, expiresAt: row.pendingExpiry.toISOString() }
        : null,
  };
}

export function getShopperProfile(
  db: Kysely<DatabaseSchema>,
  owner: ShopperSecurityOwner,
  ready: boolean,
) {
  return shopperSecurityTransaction(db, owner, false, (tx) => readProfile(tx, owner, ready));
}

export async function updateShopperProfile(
  db: Kysely<DatabaseSchema>,
  owner: ShopperSecurityOwner,
  input: ShopperProfileInput,
  ready: boolean,
) {
  let name: string;
  let mobile: string | null;
  try {
    name = contactText(input.name, 120)!;
    const digits = contactText(input.contactMobile, 40, false)?.replace(/[০-৯]/g, (digit) =>
      String(digit.charCodeAt(0) - 0x09e6),
    );
    mobile = digits ? normalizeCustomerPhone(digits) : null;
    if (mobile && !/^[+]8801[3-9][0-9]{8}$/.test(mobile))
      throw new CustomerIdentityValidationError('Invalid Bangladesh mobile number.');
  } catch (error) {
    if (!(error instanceof CustomerIdentityValidationError)) throw error;
    throw new CheckoutError(
      'INVALID_REQUEST',
      'Enter a valid name and optional Bangladesh mobile number.',
    );
  }
  return shopperSecurityTransaction(db, owner, true, async (tx) => {
    const current = await readProfile(tx, owner, ready);
    if (current.revision !== input.revision)
      throw new CheckoutError(
        'STALE_REVISION',
        'Your profile changed. Review the latest values and try again.',
      );
    if (name === current.name && mobile === current.contactMobile) return current;
    await sql`update iam.users set name=${name}, version=version+1, updated_at=now()
      where id=${owner.userId} and auth_realm='SHOPPER'`.execute(tx);
    await sql`update customers.customer_accounts set shopper_contact_mobile=${mobile}, version=version+1, updated_at=now()
      where organization_id=${owner.organizationId} and id=${owner.accountId}`.execute(tx);
    await auditShopperSecurity(tx, owner, 'profile_updated');
    return readProfile(tx, owner, ready);
  });
}
