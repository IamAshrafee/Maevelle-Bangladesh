import type { ReactNode } from 'react';
import { checkoutDeliveryAreas, type ShopperAddressDto } from '@maevelle/contracts';
import { Badge } from '@/components/ui/badge';
import { HomeIcon, MapPinIcon } from '@/components/ui/icons';

export function addressHasDeliveryDetails(address: ShopperAddressDto) {
  return Boolean(address.mobile && address.geographyNodeId && address.countryCode === 'BD');
}

function isHomeLabel(label: string | null | undefined): boolean {
  return Boolean(label && /\bhome\b|বাসা/i.test(label));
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
  const Icon = isHomeLabel(address.label) ? HomeIcon : MapPinIcon;
  return (
    <article className="min-w-0 rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-on-surface-variant"
          >
            <Icon size={16} />
          </span>
          <p className="min-w-0 break-words text-body-md font-semibold text-on-surface">
            {address.label || address.recipientName}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {address.recipientKind === 'RECIPIENT' && (
            <Badge variant="neutral">Gift recipient</Badge>
          )}
          {address.isDefault && <Badge variant="brand">Default</Badge>}
          {selected && <Badge variant="success">Selected</Badge>}
        </div>
      </div>
      <p className="mt-2.5 break-words text-body-sm font-medium text-on-surface">
        {address.recipientName}
        {address.mobile ? (
          <span className="font-normal tabular-nums text-on-surface-variant">
            {' '}
            · {address.mobile}
          </span>
        ) : null}
      </p>
      <p className="mt-1 break-words text-body-sm text-on-surface-variant">
        {[address.addressLine1, address.addressLine2, area?.label ?? address.geographyName]
          .filter(Boolean)
          .join(', ')}
      </p>
      {address.instructions && (
        <p className="mt-1 break-words text-caption text-on-surface-variant">
          {address.instructions}
        </p>
      )}
      {!addressHasDeliveryDetails(address) && (
        <p className="mt-2 text-caption font-medium text-error">
          Add a Bangladesh mobile number and delivery area before using this address at checkout.
        </p>
      )}
      <div className="mt-3.5 flex flex-wrap gap-2 border-t border-border-subtle pt-3">{children}</div>
    </article>
  );
}
