'use server';

import { loadPublicProduct } from '@/lib/api/server/catalog';

export async function loadCartConfigurations(
  handle: string,
  currency?: string,
  expectedProductId?: string,
) {
  return configurations(handle, currency, expectedProductId);
}

export async function loadCartReplacementConfigurations(handle: string, currency: string) {
  return configurations(handle, currency, undefined, true);
}

async function configurations(
  handle: string,
  currency?: string,
  expectedProductId?: string,
  includeQuantity = false,
) {
  if (
    typeof handle !== 'string' ||
    handle.length > 200 ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(handle) ||
    (currency !== undefined && (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)))
  )
    return [];
  const product = await loadPublicProduct(handle, includeQuantity ? currency : undefined);
  if (!product || (expectedProductId !== undefined && product.id !== expectedProductId)) return [];
  return product.variants.flatMap((variant) => {
    const available =
      variant.cartQuantityLimit === undefined ? variant.available : variant.cartQuantityLimit > 0;
    if (!available || !variant.price || (currency && variant.price.currency !== currency))
      return [];
    const options = product.options.flatMap((axis) =>
      axis.values
        .filter((value) => variant.optionValueIds.includes(value.id))
        .map((value) => `${axis.name}: ${value.label}`),
    );
    return [
      {
        id: variant.id,
        label: options.join(' · ') || 'Standard selection',
        unitPrice: variant.price.amount,
        currency: variant.price.currency,
        cartQuantityLimit: variant.cartQuantityLimit,
      },
    ];
  });
}
