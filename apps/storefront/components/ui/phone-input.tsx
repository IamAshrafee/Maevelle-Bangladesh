'use client';

import type { ComponentProps } from 'react';

import { cx } from '@/components/ui/classnames';
import { VerifiedIcon } from '@/components/ui/icons';

export type PhoneInputProps = Omit<ComponentProps<'input'>, 'type'> & {
  helperText?: string;
  isVerified?: boolean;
  label?: string;
  requiredBadge?: string;
};

export function PhoneInput({
  autoComplete = 'tel-national',
  className,
  defaultValue,
  disabled = false,
  enterKeyHint = 'next',
  helperText = 'RedX & SteadFast riders will confirm via this number.',
  id = 'phone-input',
  isVerified = false,
  label = 'Courier Contact Number',
  requiredBadge = 'OTP Delivery',
  value,
  ...props
}: PhoneInputProps) {
  return (
    <div className="space-y-1.5">
      {label && (
        <label
          className="flex items-center justify-between text-label-sm font-bold uppercase tracking-wider text-on-surface"
          htmlFor={id}
        >
          <span>{label}</span>
          {requiredBadge && (
            <span className="font-semibold text-primary">{requiredBadge}</span>
          )}
        </label>
      )}

      <div
        className={cx(
          'flex min-h-12 items-center rounded-xl border border-border bg-surface-container-lowest p-1 transition-[box-shadow,border-color] duration-150',
          'hover:border-border-strong focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15',
          disabled && 'cursor-not-allowed bg-surface-container-low opacity-65',
        )}
      >
        <div className="flex min-h-10 shrink-0 items-center gap-1 rounded-lg bg-surface-container-low px-2.5 py-1.5 font-headline-sm text-caption font-bold text-on-surface select-none">
          <span aria-hidden="true" className="text-[14px]">
            🇧🇩
          </span>
          <span>+880</span>
        </div>

        <input
          autoComplete={autoComplete}
          className={cx(
            'min-h-10 w-full min-w-0 bg-transparent px-3 text-base tracking-wide text-on-surface outline-hidden placeholder:text-on-surface-variant/55 tabular-nums',
            className,
          )}
          defaultValue={value === undefined ? defaultValue : undefined}
          disabled={disabled}
          enterKeyHint={enterKeyHint}
          id={id}
          inputMode="tel"
          placeholder="1712-345678"
          type="tel"
          value={value}
          {...props}
        />

        {isVerified && (
          <span
            aria-label="Verified phone number"
            className="flex pr-2 text-primary"
            title="Verified phone number"
          >
            <VerifiedIcon size={18} />
          </span>
        )}
      </div>

      {helperText && (
        <span className="block text-caption text-on-surface-variant">
          {helperText}
        </span>
      )}
    </div>
  );
}
