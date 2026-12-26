'use client';

import { forwardRef, useState } from 'react';

import { cx } from '@/components/ui/classnames';
import { CheckIcon, LockIcon } from '@/components/ui/icons';
import { Input, type InputProps } from '@/components/ui/input';
import { evaluatePasswordStrength } from '@/lib/forms/mobile-form-utils';

export type PasswordInputProps = Omit<InputProps, 'type' | 'showPasswordToggle'> & {
  /** Optional value of the original password field to display a calm match hint. */
  matchValue?: string | undefined;
  /** Minimum character count used for strength & requirement feedback. Defaults to 12. */
  minLengthRule?: number | undefined;
  /** Shows a subtle Caps Lock notice while typing. Defaults to true. */
  showCapsLockHint?: boolean | undefined;
  /** Shows the subtle LockIcon on the left side. Defaults to false for clean minimalism. */
  showLockIcon?: boolean | undefined;
  /** Shows a calm inline requirement checklist (minimum length + variety). */
  showRequirements?: boolean | undefined;
  /** Shows a calm 4-segment strength indicator bar. */
  showStrength?: boolean | undefined;
};

const strengthBarColor: Record<1 | 2 | 3 | 4, string> = {
  1: 'bg-error',
  2: 'bg-warning',
  3: 'bg-primary',
  4: 'bg-success',
};

const strengthTextColor: Record<1 | 2 | 3 | 4, string> = {
  1: 'text-error',
  2: 'text-warning-foreground',
  3: 'text-primary',
  4: 'text-success-foreground',
};

export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(
  function PasswordInput(
    {
      autoComplete = 'current-password',
      hasError,
      leftIcon,
      matchValue,
      minLengthRule = 12,
      onBlur,
      onKeyDown,
      onKeyUp,
      showCapsLockHint = true,
      showLockIcon = false,
      showRequirements = false,
      showStrength = false,
      value,
      ...props
    },
    ref,
  ) {
    const [capsLockOn, setCapsLockOn] = useState(false);

    const password = value === undefined || value === null ? '' : String(value);
    const hasValue = password.length > 0;
    const strength = evaluatePasswordStrength(password, minLengthRule);
    const isComparing = matchValue !== undefined && hasValue;
    const matches = isComparing && password === matchValue;

    const updateCapsLock = (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (showCapsLockHint && typeof event.getModifierState === 'function') {
        setCapsLockOn(event.getModifierState('CapsLock'));
      }
    };

    const showMeta =
      (showCapsLockHint && capsLockOn) ||
      (showStrength && hasValue) ||
      showRequirements ||
      isComparing;

    return (
      <div className="w-full space-y-2">
        <Input
          {...props}
          autoComplete={autoComplete}
          hasError={hasError || (isComparing && !matches)}
          isValid={isComparing && matches && !hasError}
          leftIcon={leftIcon ?? (showLockIcon ? <LockIcon size={17} /> : undefined)}
          onBlur={(event) => {
            setCapsLockOn(false);
            onBlur?.(event);
          }}
          onKeyDown={(event) => {
            updateCapsLock(event);
            onKeyDown?.(event);
          }}
          onKeyUp={(event) => {
            updateCapsLock(event);
            onKeyUp?.(event);
          }}
          ref={ref}
          showPasswordToggle
          type="password"
          value={value}
        />

        {showMeta ? (
          <div className="space-y-1.5 px-0.5">
            {showCapsLockHint && capsLockOn ? (
              <p className="m-0 text-caption font-medium text-warning-foreground" role="status">
                Caps Lock is on
              </p>
            ) : null}

            {showStrength && hasValue ? (
              <div className="space-y-1" aria-live="polite">
                <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
                  {([1, 2, 3, 4] as const).map((segment) => (
                    <span
                      className={cx(
                        'h-1 rounded-full transition-colors duration-200',
                        strength.score >= segment
                          ? strengthBarColor[strength.score as 1 | 2 | 3 | 4]
                          : 'bg-surface-container-highest',
                      )}
                      key={segment}
                    />
                  ))}
                </div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-on-surface-variant">Password strength</span>
                  <span
                    className={cx(
                      'font-semibold',
                      strength.score > 0
                        ? strengthTextColor[strength.score as 1 | 2 | 3 | 4]
                        : 'text-on-surface-variant',
                    )}
                  >
                    {strength.label}
                  </span>
                </div>
              </div>
            ) : null}

            {showRequirements ? (
              <ul className="m-0 flex flex-wrap gap-x-4 gap-y-1 p-0 list-none text-[11px]">
                <li
                  className={cx(
                    'inline-flex items-center gap-1 transition-colors duration-150',
                    strength.checks.minLength
                      ? 'font-medium text-success-foreground'
                      : 'text-on-surface-variant/80',
                  )}
                >
                  <CheckIcon
                    aria-hidden="true"
                    className={strength.checks.minLength ? 'text-success' : 'opacity-35'}
                    size={12}
                    strokeWidth="2.5"
                  />
                  <span>{minLengthRule}+ characters</span>
                </li>
                <li
                  className={cx(
                    'inline-flex items-center gap-1 transition-colors duration-150',
                    strength.checks.hasUpper && strength.checks.hasLower
                      ? 'font-medium text-success-foreground'
                      : 'text-on-surface-variant/80',
                  )}
                >
                  <CheckIcon
                    aria-hidden="true"
                    className={
                      strength.checks.hasUpper && strength.checks.hasLower
                        ? 'text-success'
                        : 'opacity-35'
                    }
                    size={12}
                    strokeWidth="2.5"
                  />
                  <span>Upper &amp; lowercase</span>
                </li>
                <li
                  className={cx(
                    'inline-flex items-center gap-1 transition-colors duration-150',
                    strength.checks.hasNumber
                      ? 'font-medium text-success-foreground'
                      : 'text-on-surface-variant/80',
                  )}
                >
                  <CheckIcon
                    aria-hidden="true"
                    className={strength.checks.hasNumber ? 'text-success' : 'opacity-35'}
                    size={12}
                    strokeWidth="2.5"
                  />
                  <span>Number</span>
                </li>
              </ul>
            ) : null}

            {isComparing ? (
              <p
                className={cx(
                  'm-0 text-caption font-medium',
                  matches ? 'text-success-foreground' : 'text-error',
                )}
                role="status"
              >
                {matches ? 'Passwords match' : "Passwords don't match yet"}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  },
);
