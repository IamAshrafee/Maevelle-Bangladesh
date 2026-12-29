'use client';

import * as React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Percent,
  Plus,
  Tag,
  Trash2,
} from 'lucide-react';
import type { ManualOrderCouponValidationDto } from '@maevelle/contracts';

import { ADMIN_MOTION, AnimatePresence, motion } from '@/components/motion/motion-primitives';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { fetchApiData } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  computeDiscountMinor,
  DISCOUNT_PRESETS,
  formatBdtFromMinor,
  formatDecimal4Plain,
  isValidNonNegativeDecimal,
  parseDecimal4,
  sanitizeDecimalInput,
  type EditableDiscount,
  type ManualOrderDiscountType,
} from './types';

interface DiscountsSectionProps {
  readonly discounts: readonly EditableDiscount[];
  readonly subtotalMinor: bigint;
  readonly customerId?: string;
  readonly currency: string;
  readonly onAdd: (preset?: {
    label: string;
    type: ManualOrderDiscountType;
    value: string;
  }) => void;
  readonly onUpdate: (key: string, changes: Partial<Omit<EditableDiscount, 'key'>>) => void;
  readonly onRemove: (key: string) => void;
  readonly disabled?: boolean;
}

export function DiscountsSection({
  discounts,
  subtotalMinor,
  customerId,
  currency,
  onAdd,
  onUpdate,
  onRemove,
  disabled = false,
}: DiscountsSectionProps) {
  const [validatingKey, setValidatingKey] = React.useState<string | null>(null);

  const totalDiscountMinor = React.useMemo(
    () => discounts.reduce((sum, item) => sum + computeDiscountMinor(subtotalMinor, item), 0n),
    [discounts, subtotalMinor],
  );
  const exceedsSubtotal = subtotalMinor > 0n && totalDiscountMinor > subtotalMinor;

  async function handleValidateCoupon(discount: EditableDiscount) {
    const code = discount.couponCode.trim();
    if (!code) return;
    setValidatingKey(discount.key);
    try {
      const result = await fetchApiData<ManualOrderCouponValidationDto>(
        '/admin/orders/manual/validate-coupon',
        {
          method: 'POST',
          body: JSON.stringify({
            code,
            subtotal: formatDecimal4Plain(subtotalMinor),
            customerId: customerId || null,
          }),
        },
      );
      if (result.valid && result.benefitType && result.benefitValue) {
        onUpdate(discount.key, {
          label: result.promotionName || discount.label || code,
          type: result.benefitType,
          value: formatDecimal4Plain(parseDecimal4(result.benefitValue)),
          couponCode: result.code,
          couponStatus: 'valid',
          couponMessage: `Valid coupon applied (${result.promotionName ?? result.code})`,
        });
      } else {
        onUpdate(discount.key, {
          couponStatus: 'invalid',
          couponMessage: result.reason ?? 'Coupon is not valid for this order.',
        });
      }
    } catch (err) {
      onUpdate(discount.key, {
        couponStatus: 'invalid',
        couponMessage: err instanceof Error ? err.message : 'Could not validate coupon.',
      });
    } finally {
      setValidatingKey(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Quick-add Presets (click toggles off if already added with same label) */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs font-medium text-muted-foreground">Quick add:</span>
        {DISCOUNT_PRESETS.map((preset) => {
          const existing = discounts.find(
            (item) => item.label.trim().toLowerCase() === preset.label.toLowerCase(),
          );
          return (
            <button
              key={preset.label}
              type="button"
              disabled={disabled}
              onClick={() => {
                if (existing) onRemove(existing.key);
                else onAdd(preset);
              }}
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50',
                existing
                  ? 'border-primary bg-primary-subtle/60 text-primary'
                  : 'border-border bg-card text-foreground hover:border-primary/40 hover:bg-primary-subtle/40',
              )}
            >
              <Plus
                className={cn('size-3 transition-transform', existing ? 'rotate-45 text-primary' : 'text-primary')}
                aria-hidden="true"
              />
              <span>{preset.label}</span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {preset.type === 'PERCENTAGE' ? `${preset.value}%` : `৳${preset.value}`}
              </span>
            </button>
          );
        })}
      </div>

      {/* Discount List */}
      {discounts.length === 0 ? (
        <div className="flex flex-col items-start justify-between gap-3 rounded-xl border border-dashed border-border bg-muted/15 p-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5">
            <Tag className="size-4 text-muted-foreground" aria-hidden="true" />
            <p className="text-xs text-muted-foreground">
              No discounts added yet. Stack multiple labeled discounts (e.g. campaign + VIP +
              validated coupon).
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() => onAdd()}
            className="shrink-0 gap-1.5"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            Add discount
          </Button>
        </div>
      ) : (
        <div className="space-y-2.5">
          <AnimatePresence initial={false}>
            {discounts.map((discount, index) => {
              const valueTrimmed = discount.value.trim();
              const isValueValid = valueTrimmed === '' || isValidNonNegativeDecimal(valueTrimmed);
              const deductionMinor = computeDiscountMinor(subtotalMinor, discount);
              const invalidPercent =
                isValueValid &&
                discount.type === 'PERCENTAGE' &&
                parseDecimal4(discount.value) > 100n * 10_000n;
              const isValidating = validatingKey === discount.key;

              return (
                <motion.div
                  key={discount.key}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, height: 0, marginTop: 0, overflow: 'hidden' }}
                  transition={ADMIN_MOTION.fast}
                  className={cn(
                    'rounded-xl border bg-card p-3 transition-colors',
                    invalidPercent || !isValueValid || exceedsSubtotal
                      ? 'border-destructive/40'
                      : discount.couponStatus === 'valid'
                        ? 'border-success/40 bg-success/5'
                        : 'border-border',
                  )}
                >
                  <div className="grid gap-3 sm:grid-cols-12 sm:items-end">
                    {/* Label */}
                    <div className="space-y-1 sm:col-span-3">
                      <label
                        htmlFor={`discount-label-${discount.key}`}
                        className="block text-[11px] font-medium text-muted-foreground"
                      >
                        Discount label {index + 1}
                      </label>
                      <Input
                        id={`discount-label-${discount.key}`}
                        disabled={disabled}
                        value={discount.label}
                        maxLength={160}
                        onChange={(event) => onUpdate(discount.key, { label: event.target.value })}
                        placeholder="e.g. Eid Offer, VIP"
                        className="h-9 bg-card text-sm"
                      />
                    </div>

                    {/* Type Toggle (Fixed ৳ / Percent %) */}
                    <div className="space-y-1 sm:col-span-2">
                      <span className="block text-[11px] font-medium text-muted-foreground">
                        Type
                      </span>
                      <div
                        role="radiogroup"
                        aria-label={`Discount type ${index + 1}`}
                        className="grid h-9 grid-cols-2 rounded-lg border border-input bg-muted/40 p-0.5"
                      >
                        <button
                          type="button"
                          role="radio"
                          aria-checked={discount.type === 'FIXED_AMOUNT'}
                          disabled={disabled}
                          onClick={() => onUpdate(discount.key, { type: 'FIXED_AMOUNT' })}
                          className={cn(
                            'flex items-center justify-center rounded-md text-xs font-semibold transition-colors',
                            discount.type === 'FIXED_AMOUNT'
                              ? 'bg-card text-foreground shadow-2xs'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          ৳
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={discount.type === 'PERCENTAGE'}
                          disabled={disabled}
                          onClick={() => onUpdate(discount.key, { type: 'PERCENTAGE' })}
                          className={cn(
                            'flex items-center justify-center rounded-md text-xs font-semibold transition-colors',
                            discount.type === 'PERCENTAGE'
                              ? 'bg-card text-foreground shadow-2xs'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          <Percent className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {/* Value */}
                    <div className="space-y-1 sm:col-span-2">
                      <label
                        htmlFor={`discount-value-${discount.key}`}
                        className="block text-[11px] font-medium text-muted-foreground"
                      >
                        {discount.type === 'PERCENTAGE' ? 'Percent (%)' : `Amount (${currency})`}
                      </label>
                      <Input
                        id={`discount-value-${discount.key}`}
                        type="text"
                        inputMode="decimal"
                        disabled={disabled}
                        value={discount.value}
                        onChange={(event) =>
                          onUpdate(discount.key, {
                            value: sanitizeDecimalInput(event.target.value, 4),
                            couponStatus: 'idle',
                            couponMessage: undefined,
                          })
                        }
                        placeholder={discount.type === 'PERCENTAGE' ? '10' : '100'}
                        aria-invalid={invalidPercent || !isValueValid || undefined}
                        className="h-9 bg-card font-mono text-sm tabular-nums"
                      />
                    </div>

                    {/* Coupon Code + Real Validate Button */}
                    <div className="space-y-1 sm:col-span-3">
                      <label
                        htmlFor={`discount-code-${discount.key}`}
                        className="block text-[11px] font-medium text-muted-foreground"
                      >
                        Coupon code <span className="font-normal">(optional)</span>
                      </label>
                      <div className="flex items-center gap-1">
                        <Input
                          id={`discount-code-${discount.key}`}
                          disabled={disabled}
                          value={discount.couponCode}
                          maxLength={80}
                          onChange={(event) =>
                            onUpdate(discount.key, {
                              couponCode: event.target.value.toUpperCase(),
                              couponStatus: 'idle',
                              couponMessage: undefined,
                            })
                          }
                          placeholder="SAVE10"
                          className="h-9 bg-card font-mono text-xs uppercase"
                        />
                        {discount.couponCode.trim() ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={disabled || isValidating}
                            onClick={() => void handleValidateCoupon(discount)}
                            className="h-9 shrink-0 px-2.5 text-xs"
                          >
                            {isValidating ? (
                              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              'Check'
                            )}
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    {/* Deduction preview & Remove */}
                    <div className="flex items-center justify-between gap-2 sm:col-span-2 sm:justify-end">
                      <div className="text-left sm:text-right">
                        <span className="block text-[10px] text-muted-foreground">Deducts</span>
                        <span className="font-mono text-sm font-semibold text-success tabular-nums">
                          −{formatBdtFromMinor(deductionMinor, currency)}
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={disabled}
                        aria-label={`Remove discount ${index + 1}`}
                        onClick={() => onRemove(discount.key)}
                        className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>

                  {!isValueValid ? (
                    <p className="mt-1.5 text-[11px] font-medium text-destructive">
                      Enter a valid non-negative decimal amount.
                    </p>
                  ) : invalidPercent ? (
                    <p className="mt-1.5 text-[11px] font-medium text-destructive">
                      Percentage discount cannot exceed 100%.
                    </p>
                  ) : discount.couponMessage ? (
                    <p
                      className={cn(
                        'mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium',
                        discount.couponStatus === 'valid' ? 'text-success' : 'text-destructive',
                      )}
                    >
                      {discount.couponStatus === 'valid' ? (
                        <CheckCircle2 className="size-3 shrink-0" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
                      )}
                      {discount.couponMessage}
                    </p>
                  ) : null}
                </motion.div>
              );
            })}
          </AnimatePresence>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled || discounts.length >= 12}
              onClick={() => onAdd()}
              className="gap-1.5"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              Add another discount
            </Button>

            <div className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground">Total discounts:</span>
              <span
                className={cn(
                  'font-mono font-semibold tabular-nums',
                  exceedsSubtotal ? 'text-destructive' : 'text-success',
                )}
              >
                −{formatBdtFromMinor(totalDiscountMinor, currency)}
              </span>
            </div>
          </div>
        </div>
      )}

      {exceedsSubtotal ? (
        <div
          className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          role="alert"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            Total discounts exceed the merchandise subtotal (
            {formatBdtFromMinor(subtotalMinor, currency)}). Reduce one or more discounts before
            creating the order.
          </p>
        </div>
      ) : null}

      <p className="text-[11px] text-muted-foreground">
        Each percentage discount is calculated against the merchandise subtotal. Discounts are
        allocated proportionally to order lines for accurate partial refunds and cancellations.
      </p>
    </div>
  );
}
