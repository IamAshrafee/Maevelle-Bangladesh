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

const variants: Record<ButtonVariant, string> = {
  primary:
    'border-primary bg-primary text-white hover:border-primary-hover hover:bg-primary-hover pressed:border-primary-active pressed:bg-primary-active shadow-xs',
  'primary-cta':
    'border-primary-container bg-primary-container text-white hover:border-primary hover:bg-primary pressed:border-primary-active pressed:bg-primary-active shadow-sm',
  secondary:
    'border-transparent bg-secondary-fixed text-on-secondary-fixed hover:bg-secondary-fixed-dim pressed:bg-secondary-fixed-dim font-bold shadow-xs',
  tonal:
    'border-transparent bg-surface-container-low text-primary hover:bg-surface-container pressed:bg-surface-container-high',
  express:
    'border-transparent bg-secondary-fixed text-on-secondary-fixed hover:bg-secondary-fixed-dim pressed:bg-secondary-fixed-dim font-bold shadow-xs',
  outline:
    'border-border-strong bg-surface-container-lowest text-on-surface hover:border-primary hover:bg-primary-subtle hover:text-primary pressed:bg-surface-container-low',
  ghost:
    'border-transparent bg-transparent text-on-surface hover:bg-surface-container-low hover:text-primary pressed:bg-surface-container',
  danger:
    'border-transparent bg-error-container text-on-error-container hover:bg-error-container/80 pressed:bg-error-container/90 font-semibold',
  destructive:
    'border-transparent bg-error-container text-on-error-container hover:bg-error-container/80 pressed:bg-error-container/90 font-semibold',
};

const sizes: Record<ButtonSize, string> = {
  sm: 'min-h-9 px-3 text-body-sm rounded-lg',
  md: 'min-h-12 px-4 text-label-md rounded-xl',
  lg: 'min-h-13 px-4 text-headline-sm rounded-xl',
};

export type ButtonProps = ComponentProps<'button'> & {
  /** Brief calm success state rendered inside the locked button bounds (zero CLS). */
  confirmed?: boolean;
  confirmedLabel?: string;
  fullWidth?: boolean;
  loading?: boolean;
  loadingLabel?: string;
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
        className,
      )}
      disabled={disabled || loading}
      type={type}
      {...props}
    >
      {showOverlay ? (
        <>
          <span aria-hidden="true" className="invisible inline-flex items-center justify-center gap-2">
            {children}
          </span>
          {loading ? (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <Spinner label={loadingLabel} size="sm" />
            </span>
          ) : (
            <span
              className="pointer-events-none absolute inset-0 flex items-center justify-center gap-1.5 animate-in fade-in-0 zoom-in-95 duration-150 motion-reduce:animate-none"
              role="status"
            >
              <CheckIcon aria-hidden="true" size={16} strokeWidth="2.5" />
              <span className="truncate">{confirmedLabel}</span>
            </span>
          )}
        </>
      ) : (
        children
      )}
    </button>
  );
}
