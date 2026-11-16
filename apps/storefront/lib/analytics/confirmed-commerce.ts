import type { CheckoutDraftDto } from '@maevelle/contracts';
import type { CartIntent, CartView } from '@/features/cart/types';
import { trackAddToCart, trackAddToWishlist, trackBeginCheckout } from './dispatcher';

export function measureCartAddition(intent: CartIntent, view: CartView): void {
  const command = intent.command;
  const variantId =
    command.kind === 'add'
      ? command.variantId
      : command.kind === 'wishlist-transfer'
        ? command.request.variantId
        : null;
  const outcome = view.outcome;
  if (
    !variantId ||
    !outcome ||
    outcome.replayed ||
    Number(outcome.committedVersion) !== view.version
  )
    return;
  const change = outcome.changes.find((entry) => entry.variantId === variantId);
  const line = view.lines.find(
    (entry) => entry.id === change?.lineId && entry.variantId === variantId,
  );
  if (!change || !line) return;
  const quantity = Number(change.quantity) - Number(change.previousQuantity);
  if (!Number.isSafeInteger(quantity) || quantity < 1) return;

  trackAddToCart(
    {
      skuId: line.variantId,
      itemName: line.productTitle,
      currency: view.currency,
      ...(line.unitPrice !== null && line.availability === 'AVAILABLE'
        ? { price: line.unitPrice }
        : {}),
    },
    quantity,
    outcome.receiptId,
  );
}

export function measureCheckoutInitiation(draft: CheckoutDraftDto): void {
  if (draft.status !== 'ACTIVE' || draft.sourceReviewRequired || draft.currency !== 'BDT') return;
  const items = draft.lines.map((line) => ({
    skuId: line.variantId,
    quantity: Number(line.quantity),
  }));
  if (items.some(({ quantity }) => !Number.isSafeInteger(quantity) || quantity < 1)) return;
  trackBeginCheckout(items, draft.id);
}

export function measureWishlistAddition(variantId: string | null | undefined, title: string): void {
  if (!variantId) return;
  try {
    // Wishlist presentation prices can be absent or stale; save confirms identity only.
    trackAddToWishlist({ skuId: variantId, itemName: title });
  } catch {
    // Optional measurement never changes a confirmed save.
  }
}
