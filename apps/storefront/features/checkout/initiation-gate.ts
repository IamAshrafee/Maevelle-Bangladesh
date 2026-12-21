import type { CheckoutSourceDto } from '@maevelle/contracts';
import { StorefrontClientApiError } from '@/lib/api/client/http';

function sameSource(a: CheckoutSourceDto, b: CheckoutSourceDto): boolean {
  if (a.kind === 'CART' && b.kind === 'CART')
    return a.cartId === b.cartId && a.cartRevision === b.cartRevision;
  if (a.kind === 'BUY_NOW' && b.kind === 'BUY_NOW')
    return a.variantId === b.variantId && a.quantity === b.quantity;
  return false;
}

export function createInitiationGate<T>() {
  let current: { source: CheckoutSourceDto; result: Promise<T> } | undefined;
  return (source: CheckoutSourceDto, start: () => Promise<T>): Promise<T> => {
    if (current) {
      if (sameSource(current.source, source)) return current.result;
      return Promise.reject(
        new StorefrontClientApiError(
          409,
          source.kind === 'CART' ? 'SOURCE_CHANGED' : 'CHECKOUT_BUSY',
          'Another checkout is being prepared. Review your selection and try again.',
        ),
      );
    }
    const result = Promise.resolve()
      .then(start)
      .finally(() => {
        if (current?.result === result) current = undefined;
      });
    current = { source, result };
    return result;
  };
}
