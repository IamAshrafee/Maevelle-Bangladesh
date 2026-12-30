'use client';

import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  MapPin,
  ShieldAlert,
  Tag,
  UserRound,
  Warehouse,
} from 'lucide-react';

import { ADMIN_MOTION, motion } from '@/components/motion/motion-primitives';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  computeDiscountMinor,
  formatBdtFromMinor,
  type EditableDiscount,
} from './types';

interface OrderSummaryPanelProps {
  readonly currency: string;
  readonly customerLabel: string | null;
  readonly channelLabel: string;
  readonly locationName: string | null;
  readonly lineCount: number;
  readonly totalUnits: number;
  readonly subtotalMinor: bigint;
  readonly discounts: readonly EditableDiscount[];
  readonly totalDiscountMinor: bigint;
  readonly deliveryMinor: bigint;
  readonly deliverySourceLabel: string;
  readonly isPickup?: boolean;
  readonly grandTotalMinor: bigint;
  readonly advanceAmountLabel?: string | null;
  readonly blockers: readonly string[];
  readonly warnings: readonly string[];
  readonly busy: boolean;
  readonly isLoading: boolean;
  readonly onCancel: () => void;
}

export function OrderSummaryPanel({
  currency,
  customerLabel,
  channelLabel,
  locationName,
  lineCount,
  totalUnits,
  subtotalMinor,
  discounts,
  totalDiscountMinor,
  deliveryMinor,
  deliverySourceLabel,
  isPickup = false,
  grandTotalMinor,
  advanceAmountLabel,
  blockers,
  warnings,
  busy,
  isLoading,
  onCancel,
}: OrderSummaryPanelProps) {
  const activeDiscounts = discounts.filter(
    (discount) => computeDiscountMinor(subtotalMinor, discount) > 0n,
  );
  const canSubmit = blockers.length === 0 && !busy && !isLoading;

  return (
    <>
      <aside
        id="manual-order-summary"
        aria-label="Order summary"
        className="rounded-2xl border border-border bg-card shadow-2xs lg:sticky lg:top-20"
      >
        <div className="border-b border-border/70 px-5 py-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-foreground">Order Summary</h2>
            <Badge variant="outline" className="text-[11px]">
              {channelLabel}
            </Badge>
          </div>
        </div>

        <div className="space-y-4 p-5">
          {/* Compact Context Chips */}
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <UserRound className="size-3.5" aria-hidden="true" />
                Customer
              </span>
              <span
                className={cn(
                  'max-w-[190px] truncate font-medium',
                  customerLabel ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                {customerLabel || 'Not selected'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <Warehouse className="size-3.5" aria-hidden="true" />
                Location
              </span>
              <span
                className={cn(
                  'max-w-[190px] truncate font-medium',
                  locationName ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                {locationName || 'Not selected'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <MapPin className="size-3.5" aria-hidden="true" />
                Items
              </span>
              <span className="font-mono font-medium text-foreground tabular-nums">
                {lineCount} SKU{lineCount === 1 ? '' : 's'} · {totalUnits} unit
                {totalUnits === 1 ? '' : 's'}
              </span>
            </div>
          </div>

          {/* Money Breakdown (zero-flicker direct numeric updates) */}
          <div className="space-y-2 border-t border-border/70 pt-4 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Subtotal</span>
              <span className="min-w-[7ch] text-right font-mono font-medium text-foreground tabular-nums">
                {formatBdtFromMinor(subtotalMinor, currency)}
              </span>
            </div>

            {activeDiscounts.map((discount) => {
              const amountMinor = computeDiscountMinor(subtotalMinor, discount);
              return (
                <div
                  key={discount.key}
                  className="flex items-center justify-between gap-2 text-xs text-success"
                >
                  <span className="flex min-w-0 items-center gap-1">
                    <Tag className="size-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{discount.label.trim() || 'Manual discount'}</span>
                    {discount.type === 'PERCENTAGE' ? (
                      <span className="shrink-0 font-mono tabular-nums">({discount.value}%)</span>
                    ) : null}
                  </span>
                  <span className="min-w-[7ch] shrink-0 text-right font-mono font-medium tabular-nums">
                    −{formatBdtFromMinor(amountMinor, currency)}
                  </span>
                </div>
              );
            })}

            {activeDiscounts.length > 1 ? (
              <div className="flex items-center justify-between gap-2 border-t border-dashed border-border/70 pt-1.5 text-xs text-success">
                <span className="font-medium">Total discount</span>
                <span className="min-w-[7ch] text-right font-mono font-semibold tabular-nums">
                  −{formatBdtFromMinor(totalDiscountMinor, currency)}
                </span>
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">
                {isPickup ? (
                  'Pickup'
                ) : (
                  <>
                    Delivery <span className="text-[11px] opacity-80">({deliverySourceLabel})</span>
                  </>
                )}
              </span>
              <span className="min-w-[7ch] text-right font-mono font-medium text-foreground tabular-nums">
                {deliveryMinor === 0n ? 'Free' : formatBdtFromMinor(deliveryMinor, currency)}
              </span>
            </div>
          </div>

          {/* Grand Total */}
          <div className="flex items-baseline justify-between gap-2 border-t border-border pt-4">
            <span className="text-sm font-semibold text-foreground">Total Payable</span>
            <span className="min-w-[8ch] text-right font-mono text-2xl font-bold text-foreground tabular-nums">
              {formatBdtFromMinor(grandTotalMinor, currency)}
            </span>
          </div>

          {advanceAmountLabel ? (
            <div className="flex items-center justify-between rounded-lg border border-info/30 bg-info/10 px-3 py-2 text-xs text-foreground">
              <span>Advance payment recorded</span>
              <span className="font-mono font-semibold tabular-nums">{advanceAmountLabel}</span>
            </div>
          ) : null}

          {/* Blockers */}
          {blockers.length > 0 ? (
            <div className="space-y-1.5 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
              <div className="flex items-center gap-1.5 font-semibold">
                <ShieldAlert className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Action needed ({blockers.length})</span>
              </div>
              <ul className="list-disc space-y-1 pl-4">
                {blockers.map((blocker) => (
                  <li key={blocker}>{blocker}</li>
                ))}
              </ul>
            </div>
          ) : warnings.length > 0 ? (
            <div className="space-y-1.5 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-foreground">
              <div className="flex items-center gap-1.5 font-semibold text-warning">
                <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Heads up</span>
              </div>
              <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                {warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-success/30 bg-success/10 px-3 py-2 text-xs font-medium text-success">
              <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
              <span>Ready to create order</span>
            </div>
          )}

          {/* Primary Submit Actions */}
          <div className="space-y-2 pt-1">
            <Button
              type="submit"
              size="lg"
              disabled={!canSubmit}
              className="w-full gap-2 font-semibold"
            >
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              <span>
                {busy
                  ? 'Creating order…'
                  : `Create order · ${formatBdtFromMinor(grandTotalMinor, currency)}`}
              </span>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={onCancel}
              disabled={busy}
              className="w-full"
            >
              Cancel
            </Button>
          </div>
        </div>
      </aside>

      {/* Sticky mobile bottom summary bar */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={ADMIN_MOTION.panel}
        data-shell-chrome="true"
        className="fixed inset-x-3 bottom-20 z-30 flex items-center justify-between gap-3 rounded-2xl border border-border bg-card/90 px-4 py-3 shadow-lg backdrop-blur-md lg:hidden"
      >
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-muted-foreground tabular-nums">
            {totalUnits} unit{totalUnits === 1 ? '' : 's'}
            {blockers.length > 0 ? ` · ${blockers.length} needed` : ' · Ready'}
          </p>
          <p className="font-mono text-lg font-bold leading-tight text-foreground tabular-nums">
            {formatBdtFromMinor(grandTotalMinor, currency)}
          </p>
        </div>
        {canSubmit ? (
          <Button type="submit" size="sm" className="shrink-0 gap-1.5 font-semibold">
            {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
            Create order
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              document
                .getElementById('manual-order-summary')
                ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
            }
            className="shrink-0"
          >
            Review ({blockers.length})
          </Button>
        )}
      </motion.div>
    </>
  );
}
