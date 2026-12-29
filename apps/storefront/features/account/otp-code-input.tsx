'use client';

import { useRef, type ClipboardEvent } from 'react';
import { cx } from '@/components/ui/classnames';
import { normalizeDigitsToAscii } from '@/lib/forms/mobile-form-utils';

export function normalizeOtpInput(raw: string, length = 6): string {
  return normalizeDigitsToAscii(raw).replace(/\D/g, '').slice(0, length);
}

export interface OtpCodeInputProps {
  readonly id?: string | undefined;
  readonly value: string;
  readonly onChange: (next: string) => void;
  readonly length?: number | undefined;
  readonly disabled?: boolean | undefined;
  readonly hasError?: boolean | undefined;
  readonly autoFocus?: boolean | undefined;
  readonly ariaLabel?: string | undefined;
}

/**
 * Single native numeric input styled as crisp spaced OTP cells so SMS/email
 * autofill (`one-time-code`), paste, Bangla digits, and mobile keyboards work flawlessly.
 */
export function OtpCodeInput({
  id = 'shopper-otp-code',
  value,
  onChange,
  length = 6,
  disabled = false,
  hasError = false,
  autoFocus = false,
  ariaLabel = '6-digit verification code',
}: OtpCodeInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const digits = normalizeOtpInput(value, length);

  const handlePaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData('text');
    const normalized = normalizeOtpInput(pasted, length);
    if (normalized) {
      event.preventDefault();
      onChange(normalized);
    }
  };

  return (
    <div
      className="relative w-full"
      onClick={() => {
        if (!disabled) inputRef.current?.focus();
      }}
    >
      <input
        aria-invalid={hasError || undefined}
        aria-label={ariaLabel}
        autoComplete="one-time-code"
        autoFocus={autoFocus}
        className="peer absolute inset-0 z-10 h-full w-full cursor-text opacity-0"
        disabled={disabled}
        enterKeyHint="done"
        id={id}
        inputMode="numeric"
        maxLength={length}
        onChange={(event) => onChange(normalizeOtpInput(event.target.value, length))}
        onPaste={handlePaste}
        pattern={`[0-9]{${length}}`}
        type="text"
        value={digits}
      />
      <div
        aria-hidden="true"
        className="grid grid-cols-6 gap-2 sm:gap-2.5"
      >
        {Array.from({ length }, (_, index) => {
          const char = digits[index] ?? '';
          const isActive = !disabled && index === Math.min(digits.length, length - 1);
          return (
            <div
              key={index}
              className={cx(
                'flex h-12 sm:h-13 items-center justify-center rounded-xl border bg-surface-container-lowest font-mono text-xl font-semibold tabular-nums text-on-surface transition-colors duration-150',
                hasError
                  ? 'border-danger ring-1 ring-danger/25'
                  : char
                    ? 'border-primary/60 bg-primary-subtle/20'
                    : 'border-border-strong',
                isActive && !hasError && 'peer-focus-visible:border-primary peer-focus-visible:ring-2 peer-focus-visible:ring-primary/25',
                disabled && 'opacity-55',
              )}
            >
              {char || <span className="text-on-surface-variant/30">·</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
