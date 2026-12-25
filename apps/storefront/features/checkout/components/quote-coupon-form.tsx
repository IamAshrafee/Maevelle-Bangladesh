'use client';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { normalizePromoCodeInput, scrollToFirstInvalidField } from '@/lib/forms/mobile-form-utils';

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
  const id = useId(),
    field = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(() => initialCodes.join(', ')),
    [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (disabled) return;
    const normalized = normalizePromoCodeInput(value, { allowMultiple: true });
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
    await onEvaluate(codes);
  }
  return (
    <form className="space-y-2.5" onSubmit={(e) => void submit(e).catch(() => undefined)} noValidate>
      <label className="sr-only" htmlFor={id}>
        Promo codes
      </label>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Input
          ref={field}
          id={id}
          name="checkout-coupon-codes"
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          enterKeyHint="go"
          spellCheck={false}
          maxLength={700}
          placeholder="Enter promo code"
          className="flex-1 rounded-full"
          value={value}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`}
          onChange={(event) => {
            const next = event.target.value;
            setValue(next);
            setError('');
            onEditing(next !== initialCodes.join(', '));
          }}
          onBlur={() => {
            const normalized = normalizePromoCodeInput(value, { allowMultiple: true });
            if (normalized !== value) setValue(normalized);
          }}
        />
        <Button
          className="min-h-11 shrink-0 rounded-full px-5"
          type="submit"
          variant="outline"
          disabled={disabled}
          loading={loading}
          loadingLabel="Applying"
        >
          Apply
        </Button>
      </div>
      <p id={`${id}-hint`} className="text-caption text-on-surface-variant">
        Separate multiple codes with commas.
      </p>
      {value !== initialCodes.join(', ') && (
        <p role="status" className="text-caption text-on-surface-variant">
          Click Apply to update your total.
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-caption font-medium text-error">
          {error}
        </p>
      )}
    </form>
  );
}
