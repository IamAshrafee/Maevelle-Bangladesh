import type { ShopperAddressDto, ShopperAddressInput } from '@maevelle/contracts';
import { addressInput, readAddressPage } from '@/features/checkout/delivery-api';
import { requestWithDeadline } from '@/lib/api/client/deadline';
import { StorefrontClientApiError } from '@/lib/api/client/http';

export { addressesPath } from '../account-routes';
const endpoint = '/api/storefront/v1/account/addresses';

export function listAddresses(partition: string, offset: number, signal: AbortSignal) {
  return readAddressPage(
    `${endpoint}?offset=${offset}`,
    { 'x-shopper-partition': partition },
    signal,
  );
}

export function readAddress(partition: string, id: string, signal: AbortSignal) {
  return requestWithDeadline<ShopperAddressDto>(`${endpoint}/${id}`, {
    cache: 'no-store',
    headers: { 'x-shopper-partition': partition },
    signal,
  });
}

export type AddressIntent = {
  method: 'POST' | 'PUT' | 'DELETE';
  path: string;
  body: string;
  key: string;
  success: string;
};

export function addressEditIntent(
  value: ShopperAddressInput,
  target?: { id: string; revision: string },
): AddressIntent {
  return {
    method: target ? 'PUT' : 'POST',
    path: target ? `${endpoint}/${target.id}` : endpoint,
    body: JSON.stringify({
      address: addressInput(value),
      ...(target && { revision: target.revision }),
    }),
    key: crypto.randomUUID(),
    success: target ? 'Address updated.' : 'Address saved.',
  };
}

export function addressActionIntent(
  target: { id: string; revision: string },
  action: 'remove' | 'default',
): AddressIntent {
  return {
    method: action === 'remove' ? 'DELETE' : 'PUT',
    path: `${endpoint}/${target.id}${action === 'default' ? '/default' : ''}`,
    body: JSON.stringify({ revision: target.revision }),
    key: crypto.randomUUID(),
    success: action === 'remove' ? 'Address removed.' : 'Default address updated.',
  };
}

export function writeAddress(partition: string, intent: AddressIntent, signal: AbortSignal) {
  return requestWithDeadline<{ id: string }>(intent.path, {
    method: intent.method,
    signal,
    cache: 'no-store',
    headers: {
      'content-type': 'application/json',
      'x-shopper-partition': partition,
      'idempotency-key': intent.key,
    },
    body: intent.body,
  });
}

export function isAddressSessionError(error: unknown) {
  return (
    error instanceof StorefrontClientApiError &&
    (error.status === 401 || error.code === 'OWNER_CHANGED')
  );
}
