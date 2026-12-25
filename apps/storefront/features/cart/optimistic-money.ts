import type { CartView } from './types';

export interface OptimisticOverlayState {
  /** Monotonic overlay revision incremented on every local change for cache invalidation. */
  readonly revision: number;
  /** Target quantities keyed by lineId while debouncing or syncing to the server. */
  readonly lineQuantities: Readonly<Record<string, number>>;
  /** Line IDs hidden immediately on Frame 1 (pending Undo window or DELETE in flight). */
  readonly hiddenLineIds: readonly string[];
  /** Optimistic quantity deltas from in-flight Add-to-Bag calls before server response lands. */
  readonly addCountDelta: number;
  /** Line IDs currently executing an authoritative background sync (PATCH or DELETE). */
  readonly syncingLineIds: readonly string[];
  /** Number of pending debounced quantity updates or deferred Undo deletes not yet dispatched. */
  readonly queuedCount: number;
}

export const EMPTY_OPTIMISTIC_OVERLAY: OptimisticOverlayState = Object.freeze({
  revision: 0,
  lineQuantities: Object.freeze({}),
  hiddenLineIds: Object.freeze([]),
  addCountDelta: 0,
  syncingLineIds: Object.freeze([]),
  queuedCount: 0,
});

const SCALE = 10_000n;

/**
 * Parse a decimal money string (e.g. "1250", "1250.5", "1250.0000") into scaled BigInt micro-units
 * (4 decimal places) to guarantee zero floating-point drift during optimistic arithmetic.
 */
function parseMoneyScaled(value: string | null | undefined): bigint | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,4}))?$/.exec(trimmed);
  if (!match) return null;
  const sign = match[1] === '-' ? -1n : 1n;
  const whole = BigInt(match[2]!);
  const fraction = (match[3] ?? '').padEnd(4, '0');
  return sign * (whole * SCALE + BigInt(fraction));
}

function formatMoneyScaled(scaled: bigint, preserveFourDecimals: boolean): string {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const whole = abs / SCALE;
  const fraction = abs % SCALE;
  const prefix = negative ? '-' : '';
  if (preserveFourDecimals) {
    return `${prefix}${whole}.${String(fraction).padStart(4, '0')}`;
  }
  if (fraction === 0n) {
    return `${prefix}${whole}`;
  }
  return `${prefix}${whole}.${String(fraction).padStart(4, '0').replace(/0+$/, '')}`;
}

function usesFourDecimals(sample: string | null | undefined): boolean {
  return typeof sample === 'string' && /\.\d{4}$/.test(sample.trim());
}

/** Multiply a unit price string by a whole non-negative quantity using exact BigInt math. */
export function multiplyMoneyExact(unitPrice: string, quantity: number): string {
  const scaled = parseMoneyScaled(unitPrice);
  if (scaled === null) return unitPrice;
  const safeQty = BigInt(Math.max(0, Math.trunc(quantity)));
  return formatMoneyScaled(scaled * safeQty, usesFourDecimals(unitPrice));
}

/** Add two money strings using exact BigInt math. */
export function addMoneyExact(left: string, right: string): string {
  const a = parseMoneyScaled(left);
  const b = parseMoneyScaled(right);
  if (a === null || b === null) return left;
  return formatMoneyScaled(a + b, usesFourDecimals(left) || usesFourDecimals(right));
}

/** Subtract right from left, clamping at zero for merchandise net totals. */
export function subtractMoneyClampedExact(left: string, right: string): string {
  const a = parseMoneyScaled(left);
  const b = parseMoneyScaled(right);
  if (a === null || b === null) return left;
  const diff = a - b;
  return formatMoneyScaled(diff < 0n ? 0n : diff, usesFourDecimals(left) || usesFourDecimals(right));
}

export interface ProjectedCartResult {
  readonly view: CartView;
  /** True when the cart has active coupons and optimistic line edits await server discount recalculation. */
  readonly discountPending: boolean;
  /** True when any line quantity or visibility differs from the last confirmed server projection. */
  readonly isOptimistic: boolean;
}

/**
 * Pure projection layering optimistic quantity edits and pending removals on top of the
 * last server-confirmed CartView.
 *
 * Financial honesty invariant:
 * - Unit prices and coupon discounts are NEVER invented on the client.
 * - Line gross and merchandiseGross update immediately via exact BigInt multiplication.
 * - Existing server-verified discountTotal is held unchanged while `discountPending` flags
 *   that coupons await authoritative server recalculation.
 */
export function projectOptimisticCart(
  confirmed: CartView,
  overlay: OptimisticOverlayState,
): ProjectedCartResult {
  const hiddenSet = overlay.hiddenLineIds.length > 0 ? new Set(overlay.hiddenLineIds) : null;
  const hasQtyEdits = Object.keys(overlay.lineQuantities).length > 0;
  if (!hiddenSet && !hasQtyEdits) {
    return { view: confirmed, discountPending: false, isOptimistic: false };
  }

  let changed = false;
  const projectedLines: CartView['lines'][number][] = [];
  let grossScaled = 0n;
  let allGrossParsable = true;
  const keepFour = usesFourDecimals(confirmed.merchandiseGross);

  for (const line of confirmed.lines) {
    if (hiddenSet?.has(line.id)) {
      changed = true;
      continue;
    }

    const overrideQty = overlay.lineQuantities[line.id];
    const currentQty = Number(line.quantity);
    if (overrideQty !== undefined && overrideQty !== currentQty) {
      changed = true;
      const nextGross =
        line.unitPrice !== null ? multiplyMoneyExact(line.unitPrice, overrideQty) : line.gross;
      // Preserve existing server discount honestly on the line until server recomputes.
      const nextNet =
        line.unitPrice !== null
          ? subtractMoneyClampedExact(nextGross, line.discount)
          : line.net;
      projectedLines.push({
        ...line,
        quantity: String(overrideQty),
        gross: nextGross,
        net: nextNet,
      });
      const parsed = parseMoneyScaled(nextGross);
      if (parsed === null) allGrossParsable = false;
      else grossScaled += parsed;
    } else {
      projectedLines.push(line);
      const parsed = parseMoneyScaled(line.gross);
      if (parsed === null) allGrossParsable = false;
      else grossScaled += parsed;
    }
  }

  if (!changed) {
    return { view: confirmed, discountPending: false, isOptimistic: false };
  }

  const nextMerchandiseGross = allGrossParsable
    ? formatMoneyScaled(grossScaled, keepFour)
    : confirmed.merchandiseGross;
  const discountScaled = parseMoneyScaled(confirmed.discountTotal) ?? 0n;
  // If all lines were removed optimistically, net merchandise is honestly zero.
  const effectiveDiscountScaled =
    projectedLines.length === 0 ? 0n : discountScaled > grossScaled ? grossScaled : discountScaled;
  const nextMerchandiseNet = allGrossParsable
    ? formatMoneyScaled(grossScaled - effectiveDiscountScaled, keepFour)
    : confirmed.merchandiseNet;

  return {
    view: {
      ...confirmed,
      lines: projectedLines,
      merchandiseGross: nextMerchandiseGross,
      merchandiseNet: nextMerchandiseNet,
    },
    discountPending: confirmed.appliedCoupons.length > 0 && projectedLines.length > 0,
    isOptimistic: true,
  };
}
