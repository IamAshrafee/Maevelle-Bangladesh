import { sql, type Kysely } from 'kysely';
import {
  checkoutDeliveryAreas,
  type ShopperAddressDto,
  type ShopperAddressInput,
} from '@maevelle/contracts';
import type { DatabaseSchema } from '../index.js';
import {
  addCustomerAddress,
  updateCustomerAddress,
  removeCustomerAddress,
  setDefaultCustomerAddress,
} from '../customers.js';
import { CustomerIdentityValidationError } from '../customer-identities.js';
import { contactText, normalizeDeliveryContact } from './delivery-contact.js';
import { CheckoutError, type CheckoutAuthority } from '../checkout/types.js';
import { lockCheckoutAuthority } from '../checkout/authority.js';
import { checkoutTransaction, receipt, finish } from '../checkout/commands.js';

export type AccountAuthority = Extract<CheckoutAuthority, { kind: 'ACCOUNT' }>;
export function requireAddressAccount(owner: CheckoutAuthority): asserts owner is AccountAuthority {
  if (owner.kind !== 'ACCOUNT')
    throw new CheckoutError('SESSION_EXPIRED', 'Sign in to access saved addresses.');
}
export async function ownedShopperAddress(
  tx: Kysely<DatabaseSchema>,
  owner: AccountAuthority,
  id: string,
): Promise<ShopperAddressDto> {
  const result =
    await sql<ShopperAddressDto>`select id,version::text revision,recipient_name as "recipientName",
    phone mobile,country_code as "countryCode",geography_node_id as "geographyNodeId",address_line_1 as "addressLine1",
    address_line_2 as "addressLine2",delivery_instructions instructions,label,is_default as "isDefault",
    recipient_kind as "recipientKind",
    (select canonical_name from geography.nodes n where n.id=geography_node_id) as "geographyName"
    from customers.customer_addresses where organization_id=${owner.organizationId} and customer_id=${owner.customerId}
      and id=${id} and status='ACTIVE' for share`.execute(tx);
  if (!result.rows[0]) throw new CheckoutError('NOT_FOUND', 'Saved address was not found.');
  return result.rows[0];
}
export async function listShopperAddresses(
  db: Kysely<DatabaseSchema>,
  owner: CheckoutAuthority,
  offset = 0,
) {
  requireAddressAccount(owner);
  return checkoutTransaction(db, async (tx) => {
    await lockCheckoutAuthority(tx, owner, { accountRead: true });
    const rows =
      await sql<ShopperAddressDto>`select id,version::text revision,recipient_name as "recipientName",phone mobile,
      country_code as "countryCode",geography_node_id as "geographyNodeId",address_line_1 as "addressLine1",
      address_line_2 as "addressLine2",delivery_instructions instructions,label,is_default as "isDefault",
      recipient_kind as "recipientKind",
      (select canonical_name from geography.nodes n where n.id=geography_node_id) as "geographyName"
      from customers.customer_addresses where organization_id=${owner.organizationId} and customer_id=${owner.customerId}
        and status='ACTIVE' order by is_default desc, recipient_kind asc, id limit 21 offset ${offset}`.execute(tx);
    return {
      items: rows.rows.slice(0, 20),
      nextOffset: rows.rows.length > 20 ? offset + 20 : null,
    };
  });
}
async function requireBangladeshAddressArea(tx: Kysely<DatabaseSchema>, id: string) {
  const fixedArea = Object.values(checkoutDeliveryAreas).some((area) => area.id === id);
  const result = await sql`
    with recursive ancestry as (
      select n.id, n.parent_id, n.status, n.node_type, n.country_code, 0 depth, array[n.id] path
      from geography.nodes n where n.id=${id}
      union all
      select n.id, n.parent_id, n.status, n.node_type, n.country_code, a.depth+1, a.path||n.id
      from geography.nodes n join ancestry a on a.parent_id=n.id
      where a.depth<32 and not n.id=any(a.path)
    )
    select 1 from ancestry where depth=0 and status='ACTIVE'
      and (${fixedArea} and node_type='OTHER' or (
        node_type in ('DISTRICT','UPAZILA','THANA','CITY_CORPORATION','MUNICIPALITY','UNION','WARD','LOCALITY','VILLAGE')
        and exists(select 1 from ancestry where node_type='COUNTRY' and country_code='BD' and parent_id is null)
        and not exists(select 1 from ancestry where status<>'ACTIVE')
      ))`.execute(tx);
  if (!result.rows.length)
    throw new CheckoutError('UNSUPPORTED_AREA', 'Select an active Bangladesh delivery area.');
}

export async function getShopperAddress(
  db: Kysely<DatabaseSchema>,
  owner: CheckoutAuthority,
  id: string,
) {
  requireAddressAccount(owner);
  return checkoutTransaction(db, async (tx) => {
    await lockCheckoutAuthority(tx, owner, { accountRead: true });
    return ownedShopperAddress(tx, owner, id);
  });
}

/** Explicit address-book command; never invoked implicitly from a Checkout edit. */
export async function mutateShopperAddress(
  db: Kysely<DatabaseSchema>,
  owner: CheckoutAuthority,
  command:
    | { kind: 'CREATE'; address: ShopperAddressInput }
    | { kind: 'UPDATE'; id: string; revision: string; address: ShopperAddressInput }
    | { kind: 'REMOVE'; id: string; revision: string }
    | { kind: 'DEFAULT'; id: string; revision: string },
  key: string,
) {
  requireAddressAccount(owner);
  return checkoutTransaction(db, async (tx) => {
    // Match Customers writers: Customer exclusive before account/address locks, never upgrade a shared lock.
    await lockCheckoutAuthority(tx, owner, { customerWrite: true });
    const record = await receipt(tx, owner, key, `address.${command.kind}`, command);
    if (record.draftId) return { id: record.draftId };
    if (command.kind !== 'CREATE') {
      const address = await ownedShopperAddress(tx, owner, command.id);
      if (address.revision !== command.revision)
        throw new CheckoutError('STALE_REVISION', 'Saved address changed. Reload your addresses.');
    }
    const base = {
      organizationId: owner.organizationId,
      customerId: owner.customerId,
      actorId: owner.userId,
      addressSource: 'SHOPPER' as const,
    };
    let id: string;
    if (command.kind === 'REMOVE') {
      id = command.id;
      await removeCustomerAddress(tx, { ...base, addressId: id });
    } else if (command.kind === 'DEFAULT') {
      id = command.id;
      await setDefaultCustomerAddress(tx, { ...base, addressId: id });
    } else {
      let contact;
      let label;
      try {
        contact = normalizeDeliveryContact(command.address);
        label = contactText(command.address.label, 60, false);
      } catch (error) {
        if (error instanceof CustomerIdentityValidationError)
          throw new CheckoutError(
            'INVALID_CONTACT',
            'Check the recipient, mobile and address fields.',
          );
        throw error;
      }
      await requireBangladeshAddressArea(tx, contact.geographyNodeId);
      const recipientKind: 'PERSONAL' | 'RECIPIENT' =
        command.address.recipientKind === 'RECIPIENT' ? 'RECIPIENT' : 'PERSONAL';
      if (recipientKind === 'RECIPIENT' && command.address.isDefault === true) {
        throw new CheckoutError(
          'INVALID_CONTACT',
          'Gift recipient addresses cannot be set as your default personal address.',
        );
      }
      const fields = {
        ...base,
        ...contact,
        phone: contact.mobile,
        label,
        recipientKind,
        ...(recipientKind === 'RECIPIENT'
          ? { isDefault: false }
          : command.address.isDefault === undefined
            ? {}
            : { isDefault: command.address.isDefault }),
        addressLine2: contact.addressLine2 ?? null,
      };
      if (command.kind === 'CREATE') {
        const count = await sql<{
          count: number;
          personal_count: number;
        }>`select count(*)::integer count,
            count(*) filter (where recipient_kind = 'PERSONAL')::integer personal_count
          from customers.customer_addresses
          where organization_id=${owner.organizationId} and customer_id=${owner.customerId} and status='ACTIVE'`.execute(
          tx,
        );
        if (count.rows[0]!.count >= 50)
          throw new CheckoutError('ADDRESS_LIMIT', 'Remove an unused saved address first.');
        id = (
          await addCustomerAddress(tx, {
            ...fields,
            isDefault:
              recipientKind === 'PERSONAL' &&
              (count.rows[0]!.personal_count === 0 || fields.isDefault === true),
            label: label ?? '',
            addressLine2: fields.addressLine2 ?? '',
          })
        ).id;
      } else {
        id = command.id;
        await updateCustomerAddress(tx, { ...fields, addressId: id });
      }
    }
    await finish(tx, record.id, id, 'customers.address');
    return { id };
  });
}
