'use client';

import {
  type ComponentPropsWithRef,
  forwardRef,
  type ReactNode,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';

import { cx } from '@/components/ui/classnames';
import {
  formControlGroupClassName,
  formControlGroupErrorClassName,
  formControlGroupValidClassName,
} from '@/components/ui/form-control-styles';
import {
  AlertCircleIcon,
  CheckCircleIcon,
  CloseIcon,
  VerifiedIcon,
} from '@/components/ui/icons';
import {
  type BdOperator,
  bdNationalToLocal,
  canonicalizeBdMobileE164,
  detectBdOperator,
  extractBdNationalDigits,
  formatBdNationalMobile,
  isValidBdMobile,
} from '@/lib/forms/mobile-form-utils';

export type PhoneInputValueFormat = 'local' | 'e164' | 'national';
export type PhoneInputDisplayFormat = 'grouped' | 'plain';

export type PhoneChangeMeta = {
  readonly e164: string;
  readonly isValid: boolean;
  readonly local: string;
  readonly national: string;
  readonly operator: BdOperator | null;
};

export type PhoneInputProps = Omit<
  ComponentPropsWithRef<'input'>,
  'type' | 'size' | 'onChange'
> & {
  clearable?: boolean | undefined;
  displayFormat?: PhoneInputDisplayFormat | undefined;
  /** Optional inline error when rendered standalone outside `<Field>`. */
  error?: ReactNode | undefined;
  hasError?: boolean | undefined;
  helperText?: ReactNode | undefined;
  isVerified?: boolean | undefined;
  /** Optional standalone label; omit when wrapped inside `<Field>`. */
  label?: ReactNode | undefined;
  onChange?: ComponentPropsWithRef<'input'>['onChange'] | undefined;
  onClear?: (() => void) | undefined;
  /** Rich callback emitting normalized value + validity/operator metadata. */
  onValueChange?: ((formatted: string, meta: PhoneChangeMeta) => void) | undefined;
  requiredBadge?: ReactNode | undefined;
  shape?: 'rounded' | 'pill' | undefined;
  /** Shows a subtle muted carrier tag (GP / Robi / BL / Airtel / TT) once prefix is known. */
  showOperatorHint?: boolean | undefined;
  /** Displays a calm green checkmark once a valid 11-digit BD mobile is entered. */
  showValidState?: boolean | undefined;
  sizeVariant?: 'sm' | 'md' | 'lg' | undefined;
  /** Emitted format for `onValueChange`. Defaults to `'local'` (`01712345678`). */
  valueFormat?: PhoneInputValueFormat | undefined;
};

const sizeMap = {
  sm: 'min-h-10 lg:min-h-9 pointer-coarse:min-h-11',
  md: 'min-h-11',
  lg: 'min-h-12',
} as const;

const inputHeightMap = {
  sm: 'h-9 lg:h-8 pointer-coarse:h-10',
  md: 'h-11',
  lg: 'h-12',
} as const;

function toDisplayString(raw: string | number | readonly string[] | undefined, displayFormat: PhoneInputDisplayFormat): string {
  const str = raw === undefined || raw === null ? '' : String(raw);
  if (!str) return '';
  const digits = extractBdNationalDigits(str);
  if (!digits) return str.replace(/^\+?880\s*/, '');
  return displayFormat === 'grouped' ? formatBdNationalMobile(digits) : digits;
}

function buildMeta(rawDigits: string): PhoneChangeMeta {
  const national = extractBdNationalDigits(rawDigits);
  const local = bdNationalToLocal(national);
  const e164 = local ? canonicalizeBdMobileE164(local) : '';
  const valid = Boolean(local) && isValidBdMobile(local);
  const operator = detectBdOperator(national);
  return { national, local, e164, isValid: valid, operator: operator?.name ?? null };
}

export const PhoneInput = forwardRef<HTMLInputElement, PhoneInputProps>(function PhoneInput(
  {
    autoComplete = 'tel-national',
    className,
    clearable = false,
    defaultValue,
    disabled = false,
    displayFormat = 'grouped',
    enterKeyHint = 'next',
    error,
    hasError,
    helperText,
    id: providedId,
    isVerified = false,
    label,
    onBlur,
    onChange,
    onClear,
    onValueChange,
    placeholder = '1712-345678',
    readOnly,
    requiredBadge,
    shape = 'rounded',
    showOperatorHint = true,
    showValidState = true,
    sizeVariant = 'md',
    value,
    valueFormat = 'local',
    ...props
  },
  ref,
) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const helperId = `${id}-helper`;
  const errorId = `${id}-error`;
  const innerRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => innerRef.current as HTMLInputElement);

  const isControlled = value !== undefined;
  const [uncontrolledDisplay, setUncontrolledDisplay] = useState(() =>
    toDisplayString(defaultValue, displayFormat),
  );

  const displayValue = isControlled
    ? toDisplayString(value, displayFormat)
    : uncontrolledDisplay;

  const meta = buildMeta(displayValue);
  const operatorInfo = detectBdOperator(displayValue);
  const effectiveHasError = Boolean(hasError || error);
  const showVerifiedIcon = isVerified && !effectiveHasError;
  const showValidIcon = showValidState && !isVerified && meta.isValid && !effectiveHasError;
  const showClear = clearable && Boolean(displayValue) && !disabled && !readOnly;

  const describedBy = [
    props['aria-describedby'],
    helperText ? helperId : undefined,
    error ? errorId : undefined,
  ]
    .filter(Boolean)
    .join(' ');

  const emitChange = (rawInput: string, event?: React.ChangeEvent<HTMLInputElement>) => {
    const nextDigits = extractBdNationalDigits(rawInput);
    const nextDisplay =
      displayFormat === 'grouped' ? formatBdNationalMobile(nextDigits) : nextDigits;
    const nextMeta = buildMeta(nextDigits);
    const emitted =
      valueFormat === 'e164'
        ? nextMeta.e164
        : valueFormat === 'national'
          ? nextMeta.national
          : nextMeta.local;

    if (!isControlled) {
      setUncontrolledDisplay(nextDisplay);
    }

    onValueChange?.(emitted, nextMeta);

    if (onChange && event) {
      onChange(event);
    }
  };

  const handleClear = () => {
    if (!isControlled) setUncontrolledDisplay('');
    onValueChange?.('', buildMeta(''));
    if (onClear) {
      onClear();
    } else if (onChange && innerRef.current) {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )?.set;
      setter?.call(innerRef.current, '');
      innerRef.current.dispatchEvent(new Event('input', { bubbles: true }));
    }
    requestAnimationFrame(() => innerRef.current?.focus({ preventScroll: true }));
  };

  const controlGroup = (
    <div
      className={cx(
        formControlGroupClassName,
        sizeMap[sizeVariant],
        shape === 'pill' ? 'rounded-full' : 'rounded-2xl',
        effectiveHasError && formControlGroupErrorClassName,
        (showVerifiedIcon || showValidIcon) && formControlGroupValidClassName,
        disabled && 'cursor-not-allowed bg-surface-container-low opacity-70',
      )}
    >
      {/* Calm unified Bangladesh prefix */}
      <div
        aria-hidden="true"
        className="flex shrink-0 items-center gap-1.5 self-stretch border-r border-border-subtle pl-3.5 pr-3 text-body-sm font-semibold text-on-surface select-none"
      >
        <span className="text-[15px] leading-none">🇧🇩</span>
        <span className="font-mono text-[13px] tracking-tight tabular-nums text-on-surface-variant">
          +880
        </span>
      </div>

      <input
        {...props}
        aria-describedby={describedBy || undefined}
        aria-invalid={effectiveHasError ? true : props['aria-invalid']}
        autoComplete={autoComplete}
        className={cx(
          'min-h-0 w-full min-w-0 flex-1 appearance-none rounded-none border-0 bg-transparent px-3 py-0 text-base tracking-wide text-on-surface shadow-none ring-0 outline-none placeholder:text-on-surface-variant/45 focus:border-0 focus:ring-0 focus:outline-none focus-visible:outline-none tabular-nums lg:text-body-sm pointer-coarse:text-base disabled:cursor-not-allowed disabled:text-on-surface-variant/60',
          inputHeightMap[sizeVariant],
          className,
        )}
        disabled={disabled}
        enterKeyHint={enterKeyHint}
        id={id}
        inputMode="tel"
        maxLength={24}
        onBlur={(event) => {
          const nextDigits = extractBdNationalDigits(event.currentTarget.value);
          const nextDisplay =
            displayFormat === 'grouped' ? formatBdNationalMobile(nextDigits) : nextDigits;
          if (!isControlled && nextDisplay !== uncontrolledDisplay) {
            setUncontrolledDisplay(nextDisplay);
          }
          onBlur?.(event);
        }}
        onChange={(event) => emitChange(event.target.value, event)}
        placeholder={placeholder}
        readOnly={readOnly}
        ref={innerRef}
        type="tel"
        value={displayValue}
      />

      {/* Quiet right feedback slot */}
      {(showOperatorHint && operatorInfo) || showClear || showVerifiedIcon || showValidIcon ? (
        <div className="flex shrink-0 items-center gap-1 pr-2">
          {showOperatorHint && operatorInfo ? (
            <span
              className="rounded-full bg-surface-container-low px-2 py-0.5 text-[10px] font-semibold tracking-wide text-on-surface-variant select-none"
              title={`Bangladesh prefix: ${operatorInfo.name}`}
            >
              {operatorInfo.shortLabel}
            </span>
          ) : null}

          {showClear ? (
            <button
              aria-label="Clear mobile number"
              className="flex size-8 cursor-pointer items-center justify-center rounded-full text-on-surface-variant/70 transition-colors press-icon hover:bg-surface-container hover:text-on-surface focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus pointer-coarse:size-9"
              onClick={handleClear}
              type="button"
            >
              <CloseIcon size={14} />
            </button>
          ) : null}

          {showVerifiedIcon ? (
            <span
              aria-label="Verified phone number"
              className="flex items-center pr-0.5 text-primary"
              title="Verified phone number"
            >
              <VerifiedIcon size={18} />
            </span>
          ) : showValidIcon ? (
            <span
              aria-hidden="true"
              className="flex items-center pr-0.5 text-success"
              title="Valid Bangladesh mobile number"
            >
              <CheckCircleIcon size={16} />
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  // Pure control mode when composed inside `<Field>` (no double labels or wrappers).
  if (!label && !helperText && !error) {
    return controlGroup;
  }

  return (
    <div className="grid gap-1.5">
      {label ? (
        <div className="flex items-center justify-between gap-2">
          <label className="text-body-sm font-medium text-on-surface" htmlFor={id}>
            {label}
          </label>
          {requiredBadge ? (
            <span className="text-caption font-medium text-primary">{requiredBadge}</span>
          ) : null}
        </div>
      ) : null}

      {controlGroup}

      {helperText && !error ? (
        <p className="m-0 text-caption leading-normal text-on-surface-variant" id={helperId}>
          {helperText}
        </p>
      ) : null}

      <div className="field-error-collapse" data-open={Boolean(error)}>
        <div>
          {error ? (
            <p
              className="m-0 flex items-start gap-1.5 pt-0.5 text-caption font-medium text-error"
              id={errorId}
              role="alert"
            >
              <AlertCircleIcon aria-hidden="true" className="mt-0.5 shrink-0" size={14} />
              <span>{error}</span>
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
});
