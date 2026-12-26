import type { ComponentProps } from 'react';

import { cx } from '@/components/ui/classnames';
import { CheckIcon } from '@/components/ui/icons';
import { Spinner } from '@/components/ui/spinner';

export type ButtonVariant =
  | 'primary'
  | 'primary-cta'
  | 'secondary'
  | 'tonal'
  | 'express'
  | 'outline'
  | 'ghost'
  | 'danger'
  | 'destructive';

export type ButtonSize = 'sm' | 'md' | 'lg';
export type ButtonShape = 'rounded' | 'pill';

const secondaryVariantClass =
  'border-transparent bg-secondary-fixed text-on-secondary-fixed hover:bg-secondary-fixed-dim pressed:bg-secondary-fixed-dim font-bold shadow-xs';
const destructiveVariantClass =
  'border-transparent bg-error-container text-on-error-container hover:bg-error-container/80 pressed:bg-error-container/90 font-semibold';

const variants: Record<ButtonVariant, string> = {
  primary:
    'border-primary bg-primary text-white hover:border-primary-hover hover:bg-primary-hover pressed:border-primary-active pressed:bg-primary-active shadow-xs',
  'primary-cta':
    'border-primary-container bg-primary-container text-white hover:border-primary hover:bg-primary pressed:border-primary-active pressed:bg-primary-active shadow-sm',
  secondary: secondaryVariantClass,
  tonal:
    'border-transparent bg-surface-container-low text-primary hover:bg-surface-container pressed:bg-surface-container-high',
  express: secondaryVariantClass,
  outline:
    'border-border bg-surface-container-lowest text-on-surface hover:border-primary/70 hover:bg-primary-subtle/50 hover:text-primary pressed:bg-surface-container-low',
  ghost:
    'border-transparent bg-transparent text-on-surface hover:bg-surface-container-low hover:text-primary pressed:bg-surface-container',
  danger: destructiveVariantClass,
  destructive: destructiveVariantClass,
};

const sizes: Record<ButtonSize, string> = {
  sm: 'min-h-9 px-3.5 text-body-sm',
  md: 'min-h-12 px-5 text-label-md',
  lg: 'min-h-13 px-6 text-headline-sm',
};

const shapes: Record<ButtonShape, Record<ButtonSize, string>> = {
  rounded: {
    sm: 'rounded-xl',
    md: 'rounded-2xl',
    lg: 'rounded-2xl',
  },
  pill: {
    sm: 'rounded-full',
    md: 'rounded-full',
    lg: 'rounded-full',
  },
};

export type ButtonProps = ComponentProps<'button'> & {
  /** Brief calm success state rendered inside the locked button bounds (zero CLS). */
  confirmed?: boolean;
  confirmedLabel?: string;
  fullWidth?: boolean;
  loading?: boolean;
  loadingLabel?: string;
  /** Optional visible text shown beside the spinner while loading. */
  loadingText?: string;
  shape?: ButtonShape;
  size?: ButtonSize;
  variant?: ButtonVariant;
};

export function Button({
  children,
  className,
  confirmed = false,
  confirmedLabel = 'Done',
  disabled,
  fullWidth = false,
  loading = false,
  loadingLabel = 'Loading…',
  loadingText,
  shape = 'rounded',
  size = 'md',
  type = 'button',
  variant = 'primary',
  ...props
}: ButtonProps) {
  const showOverlay = loading || confirmed;

  return (
    <button
      aria-busy={loading || undefined}
      className={cx(
        'relative inline-flex shrink-0 touch-manipulation select-none items-center justify-center gap-2 border font-semibold no-underline press-cta',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-55',
        fullWidth && 'w-full',
        variants[variant],
        sizes[size],
        shapes[shape][size],
        className,
      )}
      disabled={disabled || loading}
      type={type}
      {...props}
    >
      {showOverlay ? (
        loading && loadingText ? (
          <span className="inline-flex items-center justify-center gap-2" role="status">
            <Spinner label={loadingLabel} size="sm" />
            <span className="truncate">{loadingText}</span>
          </span>
        ) : (
          <>
            <span
              aria-hidden="true"
              className="invisible inline-flex items-center justify-center gap-2"
            >
              {children}
            </span>
            {loading ? (
              <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <Spinner label={loadingLabel} size="sm" />
              </span>
            ) : (
              <span
                className="pointer-events-none absolute inset-0 flex items-center justify-center gap-1.5"
                role="status"
              >
                <CheckIcon aria-hidden="true" size={16} strokeWidth="2.5" />
                <span className="truncate">{confirmedLabel}</span>
              </span>
            )}
          </>
        )
      ) : (
        children
      )}
    </button>
  );
}
