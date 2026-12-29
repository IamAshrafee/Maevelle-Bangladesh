'use server';

import { loadPublicProduct } from '@/lib/api/server/catalog';

export interface PdpVariantStockSnapshot {
  readonly available: boolean;
  readonly cartQuantityLimit: number;
}

/**
 * Fetches live per-variant sellable quantities for PDP without disabling
 * force-cache on the SSR product shell or flashing skeletons on first frame.
 */
export async function loadPdpVariantStock(
  handle: string,
  currency: string,
): Promise<Readonly<Record<string, PdpVariantStockSnapshot>> | null> {
  if (
    typeof handle !== 'string' ||
    handle.length === 0 ||
    handle.length > 200 ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(handle) ||
    typeof currency !== 'string' ||
    !/^[A-Z]{3}$/.test(currency)
  ) {
    return null;
  }

  try {
    const product = await loadPublicProduct(handle, currency);
    if (!product) return null;
    const stock: Record<string, PdpVariantStockSnapshot> = {};
    for (const variant of product.variants) {
      const limit = variant.cartQuantityLimit;
      stock[variant.id] = {
        available: typeof limit === 'number' ? limit > 0 : variant.available,
        cartQuantityLimit: typeof limit === 'number' ? Math.max(0, Math.trunc(limit)) : 0,
      };
    }
    return stock;
  } catch {
    // Keep SSR availability visible if the live stock refresh fails transiently.
    return null;
  }
}
