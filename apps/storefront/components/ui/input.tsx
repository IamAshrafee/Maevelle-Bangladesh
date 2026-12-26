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
  formControlClassName,
  formControlErrorClassName,
  formControlGroupClassName,
  formControlGroupErrorClassName,
  formControlGroupValidClassName,
  formControlValidClassName,
} from '@/components/ui/form-control-styles';
import { CheckCircleIcon, CloseIcon, EyeIcon, EyeOffIcon } from '@/components/ui/icons';
import { Spinner } from '@/components/ui/spinner';

export type InputSizeVariant = 'sm' | 'md' | 'lg';
export type InputShape = 'rounded' | 'pill';

export type InputProps = Omit<ComponentPropsWithRef<'input'>, 'size'> & {
  clearable?: boolean | undefined;
  clearLabel?: string | undefined;
  containerClassName?: string | undefined;
  hasError?: boolean | undefined;
  isValid?: boolean | undefined;
  leftIcon?: ReactNode | undefined;
  loading?: boolean | undefined;
  maxCharacters?: number | undefined;
  onClear?: (() => void) | undefined;
  prefixAddon?: ReactNode | undefined;
  rightIcon?: ReactNode | undefined;
  shape?: InputShape | undefined;
  showCharacterCount?: boolean | undefined;
  showPasswordToggle?: boolean | undefined;
  sizeVariant?: InputSizeVariant | undefined;
  suffixAddon?: ReactNode | undefined;
};

const sizeClasses: Record<InputSizeVariant, string> = {
  sm: 'h-10 lg:h-9 px-3 text-base lg:text-xs pointer-coarse:h-11 pointer-coarse:text-base',
  md: 'h-11 px-3.5',
  lg: 'h-12 px-4 min-h-12',
};

const groupSizeClasses: Record<InputSizeVariant, string> = {
  sm: 'min-h-10 lg:min-h-9 pointer-coarse:min-h-11',
  md: 'min-h-11',
  lg: 'min-h-12',
};

const shapeClasses: Record<InputShape, string> = {
  rounded: 'rounded-2xl',
  pill: 'rounded-full',
};

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    className,
    clearable = false,
    clearLabel = 'Clear input',
    containerClassName,
    disabled,
    hasError,
    id: providedId,
    isValid = false,
    leftIcon,
    loading = false,
    maxCharacters,
    maxLength,
    onClear,
    prefixAddon,
    rightIcon,
    shape = 'rounded',
    showCharacterCount = false,
    showPasswordToggle = false,
    sizeVariant = 'md',
    suffixAddon,
    type = 'text',
    value,
    ...props
  },
  ref,
) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const counterId = `${id}-counter`;
  const innerRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => innerRef.current as HTMLInputElement);

  const [showPassword, setShowPassword] = useState(false);

  const isPassword = type === 'password';
  const effectiveType = isPassword && showPassword ? 'text' : type;
  const hasValue = value !== undefined && value !== null && String(value).length > 0;
  const effectiveMax = maxCharacters ?? maxLength;
  const currentLength = hasValue ? String(value).length : 0;
  const showCounter = showCharacterCount && effectiveMax !== undefined;
  const showClear = clearable && hasValue && !disabled;
  const showPwdBtn = isPassword && showPasswordToggle && !disabled;
  const showStatusCheck = isValid && !hasError && !loading && !rightIcon;
  const describedBy = [props['aria-describedby'], showCounter ? counterId : undefined]
    .filter(Boolean)
    .join(' ');

  const handleClear = () => {
    onClear?.();
    requestAnimationFrame(() => innerRef.current?.focus({ preventScroll: true }));
  };

  const hasAddons = Boolean(prefixAddon || suffixAddon);
  const hasSuffixControls = Boolean(showClear || showPwdBtn || loading || showStatusCheck || rightIcon);
  const isNearLimit = effectiveMax !== undefined && currentLength >= effectiveMax * 0.9;
  const isAtLimit = effectiveMax !== undefined && currentLength >= effectiveMax;

  const counterNode = showCounter ? (
    <div
      className={cx(
        'flex justify-end pr-1 pt-1 text-[11px] tabular-nums transition-colors duration-150',
        isAtLimit
          ? 'font-medium text-error'
          : isNearLimit
            ? 'text-warning'
            : 'text-on-surface-variant/70',
      )}
      id={counterId}
    >
      <span>{currentLength}</span>
      <span>/{effectiveMax}</span>
    </div>
  ) : null;

  const suffixControlsNode = hasSuffixControls ? (
    <div className="flex shrink-0 items-center gap-0.5 pr-1.5 text-on-surface-variant/70">
      {loading ? (
        <span aria-hidden="true" className="flex size-7 items-center justify-center text-primary">
          <Spinner label="Checking…" size="xs" variant="primary" />
        </span>
      ) : null}

      {showStatusCheck ? (
        <span
          aria-hidden="true"
          className="flex size-7 items-center justify-center text-success"
        >
          <CheckCircleIcon size={16} />
        </span>
      ) : null}

      {rightIcon ? (
        <span aria-hidden="true" className="flex size-7 items-center justify-center">
          {rightIcon}
        </span>
      ) : null}

      {showClear ? (
        <button
          aria-label={clearLabel}
          className="flex size-8 cursor-pointer items-center justify-center rounded-full text-on-surface-variant/70 transition-colors press-icon hover:bg-surface-container hover:text-on-surface focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus pointer-coarse:size-9"
          onClick={handleClear}
          type="button"
        >
          <CloseIcon size={14} />
        </button>
      ) : null}

      {showPwdBtn ? (
        <button
          aria-label={showPassword ? 'Hide password' : 'Show password'}
          aria-pressed={showPassword}
          className="flex size-8 cursor-pointer items-center justify-center rounded-full text-on-surface-variant/70 transition-colors press-icon hover:bg-surface-container hover:text-on-surface focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus pointer-coarse:size-9"
          onClick={() => setShowPassword((prev) => !prev)}
          type="button"
        >
          {showPassword ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
        </button>
      ) : null}
    </div>
  ) : null;

  // Grouped mode for prefix/suffix addons (e.g., currency, country code, inline action button).
  if (hasAddons) {
    const control = (
      <div
        className={cx(
          formControlGroupClassName,
          groupSizeClasses[sizeVariant],
          shapeClasses[shape],
          hasError && formControlGroupErrorClassName,
          isValid && !hasError && formControlGroupValidClassName,
          disabled && 'cursor-not-allowed bg-surface-container-low opacity-70',
          containerClassName,
        )}
      >
        {prefixAddon ? (
          <div className="flex shrink-0 items-center self-stretch border-r border-border-subtle pl-3.5 pr-3 text-body-sm font-medium text-on-surface-variant select-none">
            {prefixAddon}
          </div>
        ) : null}

        {leftIcon ? (
          <span
            aria-hidden="true"
            className={cx(
              'pointer-events-none flex shrink-0 items-center justify-center text-on-surface-variant/70',
              shape === 'pill' ? 'pl-4' : 'pl-3',
            )}
          >
            {leftIcon}
          </span>
        ) : null}

        <input
          {...props}
          aria-describedby={describedBy || undefined}
          aria-invalid={hasError ? true : props['aria-invalid']}
          className={cx(
            'min-h-0 min-w-0 flex-1 appearance-none rounded-none border-0 bg-transparent px-3 py-0 text-base leading-snug text-on-surface shadow-none ring-0 outline-none placeholder:text-on-surface-variant/50 focus:border-0 focus:ring-0 focus:outline-none focus-visible:outline-none lg:text-body-sm pointer-coarse:text-base disabled:cursor-not-allowed disabled:text-on-surface-variant/60',
            sizeVariant === 'sm' ? 'h-9 lg:h-8' : sizeVariant === 'lg' ? 'h-12' : 'h-11',
            Boolean(leftIcon) && 'pl-2.5',
            className,
          )}
          disabled={disabled}
          id={id}
          maxLength={effectiveMax}
          ref={innerRef}
          type={effectiveType}
          value={value}
        />

        {suffixControlsNode}

        {suffixAddon ? (
          <div className="flex shrink-0 items-center pr-1.5">{suffixAddon}</div>
        ) : null}
      </div>
    );

    return counterNode ? (
      <div className="w-full">
        {control}
        {counterNode}
      </div>
    ) : (
      control
    );
  }

  // Standard icon / suffix wrapper mode (keeps single-element <input> when pure).
  if (leftIcon || hasSuffixControls) {
    const suffixCount =
      (loading ? 1 : 0) +
      (showStatusCheck ? 1 : 0) +
      (rightIcon ? 1 : 0) +
      (showClear ? 1 : 0) +
      (showPwdBtn ? 1 : 0);
    const paddingRightClass =
      suffixCount >= 2 ? 'pr-20' : sizeVariant === 'sm' ? 'pr-10' : 'pr-12';

    const control = (
      <div className={cx('relative flex w-full items-center', containerClassName)}>
        {leftIcon ? (
          <span
            aria-hidden="true"
            className={cx(
              'pointer-events-none absolute flex items-center justify-center text-on-surface-variant/70',
              sizeVariant === 'sm' ? 'left-3 text-xs' : 'left-3.5',
            )}
          >
            {leftIcon}
          </span>
        ) : null}

        <input
          {...props}
          aria-describedby={describedBy || undefined}
          aria-invalid={hasError ? true : props['aria-invalid']}
          className={cx(
            formControlClassName,
            sizeClasses[sizeVariant],
            shapeClasses[shape],
            Boolean(leftIcon) && (sizeVariant === 'sm' ? 'pl-9' : 'pl-10'),
            hasSuffixControls && paddingRightClass,
            hasError && formControlErrorClassName,
            isValid && !hasError && formControlValidClassName,
            className,
          )}
          disabled={disabled}
          id={id}
          maxLength={effectiveMax}
          ref={innerRef}
          type={effectiveType}
          value={value}
        />

        {hasSuffixControls ? (
          <div className="absolute right-0 flex items-center">{suffixControlsNode}</div>
        ) : null}
      </div>
    );

    return counterNode ? (
      <div className="w-full">
        {control}
        {counterNode}
      </div>
    ) : (
      control
    );
  }

  const plainInput = (
    <input
      {...props}
      aria-describedby={describedBy || undefined}
      aria-invalid={hasError ? true : props['aria-invalid']}
      className={cx(
        formControlClassName,
        sizeClasses[sizeVariant],
        shapeClasses[shape],
        hasError && formControlErrorClassName,
        isValid && !hasError && formControlValidClassName,
        className,
      )}
      disabled={disabled}
      id={id}
      maxLength={effectiveMax}
      ref={innerRef}
      type={type}
      value={value}
    />
  );

  return counterNode ? (
    <div className="w-full">
      {plainInput}
      {counterNode}
    </div>
  ) : (
    plainInput
  );
});
