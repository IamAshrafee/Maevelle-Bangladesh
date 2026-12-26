'use client';

import {
  forwardRef,
  type FormEvent,
  type ReactNode,
  useId,
  useImperativeHandle,
  useRef,
} from 'react';

import { Button } from '@/components/ui/button';
import { cx } from '@/components/ui/classnames';
import { AlertCircleIcon, TagIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { normalizePromoCodeInput } from '@/lib/forms/mobile-form-utils';

export type PromoCodeInputProps = {
  /** Allows comma-separated promo codes (e.g. Checkout quote review). */
  allowMultiple?: boolean;
  /** Optional ref forwarded to the Apply button (e.g. for anchored error bubbles). */
  applyButtonRef?: React.RefObject<HTMLButtonElement | null>;
  buttonLabel?: string;
  buttonVariant?: 'outline' | 'primary' | 'tonal';
  className?: string;
  disabled?: boolean;
  error?: ReactNode;
  hint?: ReactNode;
  id?: string;
  label?: string;
  loading?: boolean;
  loadingLabel?: string;
  maxLength?: number;
  name?: string;
  onChange: (value: string) => void;
  onSubmit: (normalizedValue: string, event: FormEvent<HTMLFormElement>) => void;
  placeholder?: string;
  showIcon?: boolean;
  statusMessage?: ReactNode;
  value: string;
};

export const PromoCodeInput = forwardRef<HTMLInputElement, PromoCodeInputProps>(
  function PromoCodeInput(
    {
      allowMultiple = false,
      applyButtonRef,
      buttonLabel = 'Apply',
      buttonVariant = 'outline',
      className,
      disabled = false,
      error,
      hint,
      id: providedId,
      label = 'Promo code',
      loading = false,
      loadingLabel = 'Applying…',
      maxLength,
      name = 'promoCode',
      onChange,
      onSubmit,
      placeholder = 'Enter promo code',
      showIcon = true,
      statusMessage,
      value,
    },
    ref,
  ) {
    const generatedId = useId();
    const id = providedId ?? generatedId;
    const hintId = `${id}-hint`;
    const errorId = `${id}-error`;
    const innerRef = useRef<HTMLInputElement>(null);
    useImperativeHandle(ref, () => innerRef.current as HTMLInputElement);

    const effectiveMaxLength = maxLength ?? (allowMultiple ? 700 : 64);
    const describedBy = [hint ? hintId : undefined, error ? errorId : undefined]
      .filter(Boolean)
      .join(' ');

    const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (disabled || loading) return;
      const normalized = normalizePromoCodeInput(value, { allowMultiple });
      if (normalized !== value) onChange(normalized);
      onSubmit(normalized, event);
    };

    return (
      <form
        aria-busy={loading || undefined}
        className={cx('space-y-2', className)}
        noValidate
        onSubmit={handleSubmit}
      >
        <label className="sr-only" htmlFor={id}>
          {label}
        </label>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            aria-describedby={describedBy || undefined}
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            className="tracking-wide uppercase placeholder:normal-case placeholder:tracking-normal"
            clearable
            clearLabel="Clear promo code"
            containerClassName="flex-1"
            disabled={disabled || loading}
            enterKeyHint="go"
            hasError={Boolean(error)}
            id={id}
            leftIcon={showIcon ? <TagIcon size={16} /> : undefined}
            maxLength={effectiveMaxLength}
            name={name}
            onBlur={() => {
              const normalized = normalizePromoCodeInput(value, { allowMultiple });
              if (normalized !== value) onChange(normalized);
            }}
            onChange={(event) => onChange(event.target.value)}
            onClear={() => onChange('')}
            placeholder={placeholder}
            ref={innerRef}
            shape="pill"
            sizeVariant="md"
            spellCheck={false}
            type="text"
            value={value}
          />

          <Button
            className="min-h-11 shrink-0 px-6"
            disabled={disabled || loading || !value.trim()}
            loading={loading}
            loadingLabel={loadingLabel}
            ref={applyButtonRef}
            shape="pill"
            type="submit"
            variant={buttonVariant}
          >
            {buttonLabel}
          </Button>
        </div>

        {hint && !error ? (
          <p className="m-0 px-1 text-caption text-on-surface-variant" id={hintId}>
            {hint}
          </p>
        ) : null}

        {statusMessage && !error ? (
          <p className="m-0 px-1 text-caption text-on-surface-variant" role="status">
            {statusMessage}
          </p>
        ) : null}

        <div className="field-error-collapse" data-open={Boolean(error)}>
          <div>
            {error ? (
              <p
                className="m-0 flex items-start gap-1.5 px-1 text-caption font-medium text-error"
                id={errorId}
                role="alert"
              >
                <AlertCircleIcon aria-hidden="true" className="mt-0.5 shrink-0" size={14} />
                <span>{error}</span>
              </p>
            ) : null}
          </div>
        </div>
      </form>
    );
  },
);
