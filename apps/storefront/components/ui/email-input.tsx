'use client';

import {
  forwardRef,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';

import { Input, type InputProps } from '@/components/ui/input';
import { MailIcon } from '@/components/ui/icons';
import {
  isValidEmail,
  normalizeEmailInput,
  suggestEmailCorrection,
} from '@/lib/forms/mobile-form-utils';

export type EmailInputProps = Omit<InputProps, 'type' | 'inputMode'> & {
  /** Called with the trimmed email when the user changes input or accepts a typo fix. */
  onValueChange?: ((value: string) => void) | undefined;
  /** Displays the subtle MailIcon inside the left edge. Defaults to true. */
  showIcon?: boolean | undefined;
  /** Shows a calm domain typo hint (e.g. "Did you mean name@gmail.com?"). Defaults to true. */
  showTypoSuggestion?: boolean | undefined;
  /** Shows a quiet green check after blur once a valid email is entered. Defaults to true. */
  showValidState?: boolean | undefined;
};

export const EmailInput = forwardRef<HTMLInputElement, EmailInputProps>(function EmailInput(
  {
    autoCapitalize = 'none',
    autoComplete = 'email',
    autoCorrect = 'off',
    hasError,
    isValid: isValidProp,
    leftIcon,
    maxLength = 254,
    onBlur,
    onChange,
    onClear,
    onValueChange,
    placeholder = 'you@example.com',
    showIcon = true,
    showTypoSuggestion = true,
    showValidState = true,
    spellCheck = false,
    value,
    ...props
  },
  ref,
) {
  const innerRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => innerRef.current as HTMLInputElement);
  const [touched, setTouched] = useState(false);

  const stringValue = value === undefined || value === null ? '' : String(value);
  const trimmed = normalizeEmailInput(stringValue);
  const valid = Boolean(trimmed) && isValidEmail(trimmed);
  const suggestion = showTypoSuggestion && touched ? suggestEmailCorrection(trimmed) : null;

  const applySuggestion = (corrected: string) => {
    onValueChange?.(corrected);
    if (onChange && innerRef.current) {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )?.set;
      setter?.call(innerRef.current, corrected);
      innerRef.current.dispatchEvent(new Event('input', { bubbles: true }));
    }
    requestAnimationFrame(() => innerRef.current?.focus({ preventScroll: true }));
  };

  return (
    <div className="w-full">
      <Input
        {...props}
        autoCapitalize={autoCapitalize}
        autoComplete={autoComplete}
        autoCorrect={autoCorrect}
        hasError={hasError}
        inputMode="email"
        isValid={isValidProp ?? (showValidState && touched && valid && !suggestion)}
        leftIcon={leftIcon ?? (showIcon ? <MailIcon size={17} /> : undefined)}
        maxLength={maxLength}
        onBlur={(event) => {
          setTouched(true);
          const nextTrimmed = normalizeEmailInput(event.currentTarget.value);
          if (nextTrimmed !== event.currentTarget.value) {
            onValueChange?.(nextTrimmed);
          }
          onBlur?.(event);
        }}
        onChange={(event) => {
          onValueChange?.(event.target.value);
          onChange?.(event);
        }}
        onClear={
          onClear ??
          (onValueChange
            ? () => {
                setTouched(false);
                onValueChange('');
              }
            : undefined)
        }
        placeholder={placeholder}
        ref={innerRef}
        spellCheck={spellCheck}
        type="email"
        value={value}
      />

      <div className="field-error-collapse" data-open={Boolean(suggestion && !hasError)}>
        <div>
          {suggestion && !hasError ? (
            <p className="m-0 pt-1.5 text-caption text-on-surface-variant" role="status">
              Did you mean{' '}
              <button
                className="cursor-pointer font-semibold text-primary underline underline-offset-4 press-link hover:text-primary-hover"
                onClick={() => applySuggestion(suggestion)}
                type="button"
              >
                {suggestion}
              </button>
              ?
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
});
