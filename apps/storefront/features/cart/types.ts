import type {
  AccountCartViewDto,
  CartMergeCommitRequestDto,
  GuestCartViewDto,
  WishlistCartTransferRequestDto,
} from '@maevelle/contracts';
import {
  EMPTY_OPTIMISTIC_OVERLAY,
  projectOptimisticCart,
  type OptimisticOverlayState,
  type ProjectedCartResult,
} from './optimistic-money';

export type { OptimisticOverlayState, ProjectedCartResult };

export type CartView = GuestCartViewDto | AccountCartViewDto;

export type WishlistTransfer = Omit<WishlistCartTransferRequestDto, 'version' | 'ownerContext'>;

export type CartCommand =
  | { kind: 'merge'; request: CartMergeCommitRequestDto }
  | { kind: 'wishlist-transfer'; request: WishlistTransfer }
  | { kind: 'clear' }
  | { kind: 'add'; variantId: string; quantity: string }
  | { kind: 'set'; lineId: string; quantity: string }
  | { kind: 'replace'; lineId: string; targetVariantId: string; quantity: string }
  | { kind: 'remove'; lineId: string }
  | { kind: 'apply-coupon'; couponCode: string }
  | { kind: 'remove-coupon'; couponCode: string };
export interface CartIntent {
  readonly key: string;
  readonly command: CartCommand;
  readonly ownerContext: string;
  readonly version: number;
  readonly createdAt: number;
}
export type CartMode =
  'idle' | 'loading' | 'empty' | 'ready' | 'ambiguous' | 'unavailable' | 'expired' | 'error';
export type CartSync =
  'idle' | 'refreshing' | 'initializing' | 'pending' | 'uncertain' | 'conflict' | 'resetting';
export interface CartIssue {
  readonly code: string;
  readonly message: string;
  readonly recovery: 'refresh' | 'same-intent' | 'review' | 'select' | 'sign-in' | 'wait';
  readonly retryAt: number;
}
export interface CartSnapshot {
  readonly mode: CartMode;
  readonly sync: CartSync;
  readonly confirmed: CartView | null;
  readonly owner: 'guest' | 'account' | 'checking';
  readonly pending: CartIntent | null;
  readonly contexts: readonly string[];
  readonly issue: CartIssue | null;
  readonly notice: string | null;
  readonly epoch: number;
  readonly recoveryPersisted: boolean;
  readonly optimistic?: OptimisticOverlayState | undefined;
}
export const EMPTY_CART_SNAPSHOT: CartSnapshot = Object.freeze({
  mode: 'idle',
  owner: 'checking',
  sync: 'idle',
  confirmed: null,
  pending: null,
  contexts: [],
  issue: null,
  notice: null,
  epoch: 0,
  recoveryPersisted: true,
  optimistic: EMPTY_OPTIMISTIC_OVERLAY,
});

const projectionCache = new WeakMap<
  CartView,
  { overlay: OptimisticOverlayState; result: ProjectedCartResult }
>();

/**
 * Memoized optimistic CartView projection safe to call inside `useSyncExternalStore` selectors.
 * Keeps `state.confirmed` strictly authoritative for version checks and transactional commands.
 */
export function getProjectedCart(state: CartSnapshot): ProjectedCartResult | null {
  if (!state.confirmed) return null;
  const overlay = state.optimistic ?? EMPTY_OPTIMISTIC_OVERLAY;
  const cached = projectionCache.get(state.confirmed);
  if (cached && cached.overlay === overlay) return cached.result;
  const result = projectOptimisticCart(state.confirmed, overlay);
  projectionCache.set(state.confirmed, { overlay, result });
  return result;
}

export function displayCart(state: CartSnapshot): CartView | null {
  return getProjectedCart(state)?.view ?? null;
}

export function cartDiscountPending(state: CartSnapshot): boolean {
  return getProjectedCart(state)?.discountPending ?? false;
}

export function cartHasOptimisticPending(state: CartSnapshot): boolean {
  const overlay = state.optimistic;
  if (!overlay) return false;
  return (
    overlay.queuedCount > 0 ||
    overlay.syncingLineIds.length > 0 ||
    overlay.hiddenLineIds.length > 0 ||
    overlay.addCountDelta > 0 ||
    Object.keys(overlay.lineQuantities).length > 0
  );
}

/**
 * True when an ordinary optimistic quantity/removal edit is safe to keep interactive
 * (we only lock controls during owner transitions, resets, initial loads, or uncertain recovery).
 */
export function cartSessionLocked(state: CartSnapshot): boolean {
  if (['idle', 'loading'].includes(state.mode)) return true;
  if (['initializing', 'resetting', 'uncertain'].includes(state.sync)) return true;
  if (state.pending && !cartHasOptimisticPending(state)) return true;
  return false;
}

export function confirmedCartCount(state: CartSnapshot): number | null {
  const overlay = state.optimistic ?? EMPTY_OPTIMISTIC_OVERLAY;
  const addDelta = overlay.addCountDelta;
  const view = displayCart(state);
  if (view) {
    return view.lines.reduce((sum, line) => sum + Number(line.quantity), 0) + addDelta;
  }
  if (state.mode === 'empty') return addDelta;
  return addDelta > 0 ? addDelta : null;
}
export function cartIsBusy(state: CartSnapshot): boolean {
  return (
    Boolean(state.pending) ||
    ['idle', 'loading'].includes(state.mode) ||
    ['pending', 'initializing', 'refreshing', 'resetting'].includes(state.sync)
  );
}
