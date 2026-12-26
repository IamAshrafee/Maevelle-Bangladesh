'use client';
import { useId, useRef, useState } from 'react';
import { PromoCodeInput } from '@/components/ui/promo-code-input';
import { scrollToFirstInvalidField } from '@/lib/forms/mobile-form-utils';

export function QuoteCouponForm({
  initialCodes,
  disabled,
  loading,
  onEditing,
  onEvaluate,
}: {
  initialCodes: readonly string[];
  disabled: boolean;
  loading: boolean;
  onEditing(value: boolean): void;
  onEvaluate(codes: readonly string[]): Promise<unknown>;
}) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(() => initialCodes.join(', '));
  const [error, setError] = useState('');

  async function submitNormalized(normalized: string) {
    if (disabled) return;
    const codes = normalized
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);
    if (codes.length > 10 || codes.some((c) => !/^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$/.test(c))) {
      setError('Enter up to ten codes, using letters, numbers, hyphens or underscores.');
      requestAnimationFrame(() => scrollToFirstInvalidField([field.current]));
      return;
    }
    setError('');
    setValue(codes.join(', '));
    await onEvaluate(codes).catch(() => undefined);
  }

  return (
    <PromoCodeInput
      allowMultiple
      disabled={disabled}
      error={error || undefined}
      hint="Separate multiple codes with commas."
      id={id}
      label="Promo codes"
      loading={loading}
      loadingLabel="Applying"
      name="checkout-coupon-codes"
      onChange={(next) => {
        setValue(next);
        setError('');
        onEditing(next !== initialCodes.join(', '));
      }}
      onSubmit={(normalized) => {
        void submitNormalized(normalized);
      }}
      placeholder="Enter promo code"
      ref={field}
      statusMessage={
        value !== initialCodes.join(', ') ? 'Click Apply to update your total.' : undefined
      }
      value={value}
    />
  );
}
