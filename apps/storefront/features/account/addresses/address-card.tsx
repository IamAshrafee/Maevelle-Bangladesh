import type { ReactNode } from 'react';
import { checkoutDeliveryAreas, type ShopperAddressDto } from '@maevelle/contracts';

export function addressHasDeliveryDetails(address: ShopperAddressDto) {
  return Boolean(address.mobile && address.geographyNodeId && address.countryCode === 'BD');
}

export function AddressCard({
  address,
  selected,
  children,
}: {
  address: ShopperAddressDto;
  selected?: boolean;
  children: ReactNode;
}) {
  const area = Object.values(checkoutDeliveryAreas).find(
    ({ id }) => id === address.geographyNodeId,
  );
  return (
    <article className="min-w-0 rounded-xl border border-border-subtle bg-surface-container-lowest p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="break-words font-semibold">{address.label || address.recipientName}</p>
        {address.isDefault && (
          <span className="rounded-full bg-primary-subtle px-3 py-1 text-xs font-semibold text-primary">
            Default
          </span>
        )}
      </div>
      {selected && (
        <p className="mt-2 text-xs font-semibold text-primary">Selected for this checkout</p>
      )}
      <p className="mt-2 break-words text-sm">
        {address.recipientName}
        {address.mobile ? ` · ${address.mobile}` : ''}
      </p>
      <p className="mt-1 break-words text-sm text-on-surface-variant">
        {[address.addressLine1, address.addressLine2, area?.label ?? address.geographyName]
          .filter(Boolean)
          .join(', ')}
      </p>
      {address.instructions && (
        <p className="mt-1 break-words text-sm text-on-surface-variant">{address.instructions}</p>
      )}
      {!addressHasDeliveryDetails(address) && (
        <p className="mt-2 text-sm text-error">
          Add a Bangladesh mobile number and delivery area before using this address at checkout.
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">{children}</div>
    </article>
  );
}
