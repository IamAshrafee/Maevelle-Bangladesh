'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { checkoutDeliveryAreas, type ShopperAddressDto } from '@maevelle/contracts';
import { accountReadCache } from '@/features/account/account-read-cache';
import { listAddresses } from '@/features/account/addresses/account-address-api';
import { getCheckoutDeliveryRates } from '@/features/checkout/delivery-api';
import { findUsableDefaultSavedAddress } from '@/features/checkout/signed-in-checkout';
import { useShopperAuthority } from '@/lib/auth/use-shopper-authority';
import { formatMoney } from '@/lib/format/money';

type EstimateArea = 'dhaka' | 'nationwide';

function resolveEstimateArea(address: ShopperAddressDto | null): {
  key: EstimateArea;
  areaLabel: string;
} | null {
  if (!address?.geographyNodeId) return null;
  if (address.geographyNodeId === checkoutDeliveryAreas.dhaka.id) {
    return { key: 'dhaka', areaLabel: 'Inside Dhaka City' };
  }
  if (address.geographyNodeId === checkoutDeliveryAreas.nationwide.id) {
    return { key: 'nationwide', areaLabel: 'Outside Dhaka' };
  }
  return null;
}

function readCachedDefaultAddress(partition: string | null): ShopperAddressDto | null | undefined {
  if (!partition) return null;
  const cached = accountReadCache().read<Awaited<ReturnType<typeof listAddresses>>>(
    partition,
    'addresses',
  );
  if (!cached) return undefined;
  return findUsableDefaultSavedAddress(cached.items);
}

export function CartDeliveryEstimate() {
  const { scope } = useShopperAuthority();
  const partition = scope.status === 'account' ? scope.partition : null;
  // Subscribe to accountReadCache so address edits/invalidations refresh reactively (#3).
  const cacheVersion = useSyncExternalStore(
    (onChange) => accountReadCache().subscribe(onChange),
    () => accountReadCache().getVersion(),
    () => 0,
  );
  const [fetched, setFetched] = useState<{
    partition: string;
    version: number;
    address: ShopperAddressDto | null;
  } | null>(null);

  const cachedDefault = readCachedDefaultAddress(partition);

  useEffect(() => {
    if (!partition) {
      setFetched(null);
      return;
    }
    if (cachedDefault !== undefined) return;

    const cache = accountReadCache();
    cache.authorize(partition);
    const controller = new AbortController();
    const ticket = cache.ticket();
    void listAddresses(partition, 0, controller.signal)
      .then((page) => {
        if (controller.signal.aborted) return;
        cache.write(partition, 'addresses', page, ticket);
        setFetched({
          partition,
          version: cache.getVersion(),
          address: findUsableDefaultSavedAddress(page.items),
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setFetched({ partition, version: cache.getVersion(), address: null });
        }
      });

    return () => controller.abort();
  }, [cacheVersion, cachedDefault, partition]);

  const defaultAddress =
    !partition
      ? null
      : cachedDefault !== undefined
        ? cachedDefault
        : fetched?.partition === partition && fetched.version === cacheVersion
          ? fetched.address
          : null;
  const matchedArea = resolveEstimateArea(defaultAddress);

  const ratesQuery = useQuery({
    queryKey: ['storefront', 'public', 'checkout-delivery-rates'],
    enabled: Boolean(partition && matchedArea),
    queryFn: ({ signal }) => getCheckoutDeliveryRates(signal),
    staleTime: 30_000,
    gcTime: 60_000,
  });

  if (!partition || !defaultAddress || !matchedArea || !ratesQuery.data) return null;

  const rate = ratesQuery.data[matchedArea.key];
  if (!rate) return null;

  const addressName = defaultAddress.label?.trim();
  const contextLabel = addressName
    ? `${addressName} · ${matchedArea.areaLabel}`
    : matchedArea.areaLabel;

  return (
    <div className="flex items-baseline justify-between gap-3 rounded-xl bg-surface-container-lowest/80 px-3 py-2 text-caption">
      <div className="min-w-0">
        <p className="truncate font-medium text-on-surface">
          Est. delivery ({contextLabel})
        </p>
        <p className="text-on-surface-variant">Based on your default address</p>
      </div>
      <span className="min-w-[6ch] shrink-0 text-end text-body-sm font-semibold tabular-nums text-on-surface">
        {formatMoney(rate.amount, rate.currency)}
      </span>
    </div>
  );
}
