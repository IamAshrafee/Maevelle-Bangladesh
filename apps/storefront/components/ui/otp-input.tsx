'use client';

import {
  type ClipboardEvent,
  forwardRef,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';

import { cx } from '@/components/ui/classnames';
import { AlertCircleIcon, CheckCircleIcon } from '@/components/ui/icons';
import { Spinner } from '@/components/ui/spinner';
import { normalizeDigitsToAscii } from '@/lib/forms/mobile-form-utils';

export type OtpLength = 4 | 6 | 8;

export type OtpInputHandle = {
  clear: () => void;
  focus: (index?: number) => void;
};

export type OtpInputProps = {
  ariaLabel?: string;
  autoFocus?: boolean;
  className?: string;
  defaultValue?: string;
  disabled?: boolean;
  error?: ReactNode;
  groupSeparator?: boolean;
  helperText?: ReactNode;
  id?: string;
  length?: OtpLength;
  /** Masks entered digits as calm dots (useful for PINs). */
  mask?: boolean;
  onChange?: (code: string) => void;
  /** Fires once each time the code transitions to full length. */
  onComplete?: (code: string) => void;
  onResend?: () => void;
  /** Seconds remaining before resend becomes clickable. */
  resendCooldownSeconds?: number;
  resendLabel?: string;
  resendPending?: boolean;
  /** Calm verified confirmation state (soft success border & check icon). */
  verified?: boolean;
  verifiedMessage?: ReactNode;
  /** Subtle in-flight verification state. */
  verifying?: boolean;
  value?: string;
};

function sanitizeOtp(raw: string, length: number): string {
  return normalizeDigitsToAscii(raw).replace(/[^\d]/g, '').slice(0, length);
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export const OtpInput = forwardRef<OtpInputHandle, OtpInputProps>(function OtpInput(
  {
    ariaLabel = 'Verification code',
    autoFocus = false,
    className,
    defaultValue = '',
    disabled = false,
    error,
    groupSeparator = true,
    helperText,
    id: providedId,
    length = 6,
    mask = false,
    onChange,
    onComplete,
    onResend,
    resendCooldownSeconds = 0,
    resendLabel = 'Resend code',
    resendPending = false,
    verified = false,
    verifiedMessage = 'Code verified',
    verifying = false,
    value,
  },
  ref,
) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const errorId = `${id}-error`;
  const helperId = `${id}-helper`;

  const isControlled = value !== undefined;
  const [uncontrolledCode, setUncontrolledCode] = useState(() => sanitizeOtp(defaultValue, length));
  const code = isControlled ? sanitizeOtp(value, length) : uncontrolledCode;

  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const [nudgeActive, setNudgeActive] = useState(false);

  const cellRefs = useRef<(HTMLInputElement | null)[]>([]);
  const lastCompletedRef = useRef<string | null>(null);
  const prevErrorRef = useRef<ReactNode>(undefined);

  const isLocked = disabled || verifying || verified;
  const splitIndex = groupSeparator ? Math.floor(length / 2) : -1;

  const focusCell = (index: number) => {
    const clamped = Math.max(0, Math.min(length - 1, index));
    cellRefs.current[clamped]?.focus();
    cellRefs.current[clamped]?.select();
  };

  const commitCode = (nextRaw: string) => {
    const nextCode = sanitizeOtp(nextRaw, length);
    if (!isControlled) {
      setUncontrolledCode(nextCode);
    }
    onChange?.(nextCode);

    if (nextCode.length === length) {
      if (lastCompletedRef.current !== nextCode) {
        lastCompletedRef.current = nextCode;
        onComplete?.(nextCode);
      }
    } else {
      lastCompletedRef.current = null;
    }
  };

  useImperativeHandle(ref, () => ({
    clear: () => {
      lastCompletedRef.current = null;
      commitCode('');
      requestAnimationFrame(() => focusCell(0));
    },
    focus: (index = 0) => {
      focusCell(index);
    },
  }));

  useEffect(() => {
    if (autoFocus && !isLocked) {
      focusCell(Math.min(code.length, length - 1));
    }
    // Run on mount only when autoFocus is requested.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Gentle one-shot nudge whenever a new error appears.
  useEffect(() => {
    const hasNewError = Boolean(error) && error !== prevErrorRef.current;
    prevErrorRef.current = error;
    if (!hasNewError) return;
    setNudgeActive(false);
    const frame = requestAnimationFrame(() => setNudgeActive(true));
    const timer = setTimeout(() => setNudgeActive(false), 280);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [error]);

  const setDigitAt = (index: number, raw: string) => {
    const incoming = sanitizeOtp(raw, length);
    const chars = Array.from({ length }, (_, idx) => code[idx] ?? '');

    if (!incoming) {
      chars[index] = '';
      commitCode(chars.join(''));
      return;
    }

    // Handle multi-character autofill or paste directed into a single input.
    if (incoming.length > 1) {
      const start = incoming.length >= length ? 0 : index;
      const merged = chars.slice();
      for (let i = 0; i < incoming.length && start + i < length; i++) {
        merged[start + i] = incoming[i]!;
      }
      const next = merged.join('');
      commitCode(next);
      focusCell(Math.min(start + incoming.length, length - 1));
      return;
    }

    chars[index] = incoming;
    const next = chars.join('').slice(0, length);
    commitCode(next);
    if (index < length - 1) {
      focusCell(index + 1);
    }
  };

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (isLocked) return;

    if (event.key === 'Backspace') {
      event.preventDefault();
      const chars = Array.from({ length }, (_, idx) => code[idx] ?? '');
      if (chars[index]) {
        chars[index] = '';
        commitCode(chars.join(''));
      } else if (index > 0) {
        chars[index - 1] = '';
        commitCode(chars.join(''));
        focusCell(index - 1);
      }
      return;
    }

    if (event.key === 'Delete') {
      event.preventDefault();
      const chars = Array.from({ length }, (_, idx) => code[idx] ?? '');
      chars[index] = '';
      commitCode(chars.join(''));
      return;
    }

    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      focusCell(index - 1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      focusCell(index + 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusCell(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusCell(length - 1);
    }
  };

  const handlePaste = (index: number, event: ClipboardEvent<HTMLInputElement>) => {
    if (isLocked) return;
    const pasted = event.clipboardData.getData('text');
    const digits = sanitizeOtp(pasted, length);
    if (!digits) return;
    event.preventDefault();
    setDigitAt(digits.length >= length ? 0 : index, digits);
  };

  const describedBy = [helperText ? helperId : undefined, error ? errorId : undefined]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={cx('grid gap-2.5', className)}>
      <div
        aria-label={ariaLabel}
        className={cx(
          'flex items-center justify-center gap-1.5 sm:gap-2.5',
          nudgeActive && 'ui-nudge',
        )}
        role="group"
      >
        {Array.from({ length }, (_, index) => {
          const digit = code[index] ?? '';
          const isFilled = Boolean(digit);
          const isFocused = focusedIndex === index;
          const showDashAfter = index === splitIndex - 1;

          return (
            <div className="contents" key={index}>
              <input
                aria-describedby={describedBy || undefined}
                aria-invalid={error ? true : undefined}
                aria-label={`Digit ${index + 1} of ${length}`}
                autoComplete={index === 0 ? 'one-time-code' : 'off'}
                className={cx(
                  'h-13 min-w-0 flex-1 max-w-12 rounded-2xl border bg-surface-container-lowest text-center font-mono text-xl font-semibold text-on-surface tabular-nums shadow-[0_1px_2px_rgb(30_27_25_/_2%)] outline-none sm:h-14 sm:max-w-[3.25rem]',
                  'transition-[background-color,border-color,box-shadow,color] duration-150',
                  'placeholder:text-on-surface-variant/30',
                  // Resting / Filled
                  !error &&
                    !verified &&
                    (isFilled
                      ? 'border-primary/45 bg-primary-fixed/12'
                      : 'border-border-subtle hover:border-border-strong/70'),
                  // Focus halo
                  !error &&
                    !verified &&
                    isFocused &&
                    'border-primary bg-surface-container-lowest ring-[3px] ring-primary/12',
                  // Error state
                  Boolean(error) &&
                    'border-error bg-error-container/12 focus:border-error focus:ring-[3px] focus:ring-error/12',
                  // Verified state
                  verified && 'border-success/60 bg-success-subtle/35 text-success-foreground',
                  // Verifying / disabled
                  (verifying || disabled) && 'cursor-not-allowed opacity-70',
                )}
                disabled={isLocked}
                enterKeyHint={index === length - 1 ? 'done' : 'next'}
                id={index === 0 ? id : `${id}-${index}`}
                inputMode="numeric"
                maxLength={length}
                onBlur={() => setFocusedIndex(null)}
                onChange={(event) => setDigitAt(index, event.target.value)}
                onFocus={(event) => {
                  setFocusedIndex(index);
                  event.currentTarget.select();
                }}
                onKeyDown={(event) => handleKeyDown(index, event)}
                onPaste={(event) => handlePaste(index, event)}
                placeholder="·"
                ref={(el) => {
                  cellRefs.current[index] = el;
                }}
                type={mask ? 'password' : 'text'}
                value={digit}
              />

              {showDashAfter ? (
                <span
                  aria-hidden="true"
                  className="h-0.5 w-2 shrink-0 rounded-full bg-border-strong/45 sm:w-3"
                />
              ) : null}
            </div>
          );
        })}
      </div>

      {/* Status, Error, Helper & Resend footer */}
      <div className="min-h-[1.25rem] space-y-1.5 text-center">
        {verifying ? (
          <p
            className="m-0 inline-flex items-center justify-center gap-1.5 text-caption font-medium text-on-surface-variant"
            role="status"
          >
            <Spinner label="Verifying code…" size="xs" variant="primary" />
            <span>Verifying code…</span>
          </p>
        ) : verified ? (
          <p
            className="m-0 inline-flex items-center justify-center gap-1.5 text-caption font-medium text-success-foreground"
            role="status"
          >
            <CheckCircleIcon aria-hidden="true" className="text-success" size={14} />
            <span>{verifiedMessage}</span>
          </p>
        ) : null}

        <div className="field-error-collapse" data-open={Boolean(error)}>
          <div>
            {error ? (
              <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1">
                <p
                  className="m-0 inline-flex items-center gap-1 text-caption font-medium text-error"
                  id={errorId}
                  role="alert"
                >
                  <AlertCircleIcon aria-hidden="true" className="shrink-0" size={14} />
                  <span>{error}</span>
                </p>
                {code.length > 0 && !isLocked ? (
                  <button
                    className="cursor-pointer text-caption font-semibold text-primary underline underline-offset-4 press-link hover:text-primary-hover"
                    onClick={() => {
                      lastCompletedRef.current = null;
                      commitCode('');
                      requestAnimationFrame(() => focusCell(0));
                    }}
                    type="button"
                  >
                    Clear code
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        {helperText && !error && !verifying && !verified ? (
          <p className="m-0 text-caption text-on-surface-variant" id={helperId}>
            {helperText}
          </p>
        ) : null}

        {onResend && !verified ? (
          <div className="pt-0.5 text-caption text-on-surface-variant">
            {resendCooldownSeconds > 0 ? (
              <span className="tabular-nums">
                Didn&apos;t receive it? Resend in {formatCountdown(resendCooldownSeconds)}
              </span>
            ) : (
              <button
                className="cursor-pointer font-semibold text-primary underline underline-offset-4 press-link hover:text-primary-hover disabled:cursor-not-allowed disabled:opacity-55"
                disabled={disabled || verifying || resendPending}
                onClick={onResend}
                type="button"
              >
                {resendPending ? 'Sending new code…' : resendLabel}
              </button>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
});
