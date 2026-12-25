'use client';

import { MotionCount } from '@/components/motion/storefront-motion';
import { cx } from '@/components/ui/classnames';
import { wholeQuantity } from '@/lib/format/money';

export type QuantityStepperSize = 'sm' | 'md' | 'lg' | 'touch';
export type QuantityStepperVariant = 'bordered' | 'pill';

export type QuantityStepperProps = {
  label?: string;
  className?: string;
  disabled?: boolean;
  max?: number;
  min?: number;
  onChange: (value: number) => void;
  size?: QuantityStepperSize;
  value: number;
  variant?: QuantityStepperVariant;
};

const sizeStyles: Record<
  QuantityStepperSize,
  {
    btn: string;
    container: string;
    text: string;
    val: string;
  }
> = {
  touch: {
    container: 'h-13 rounded-lg',
    btn: 'w-12 text-base',
    val: 'w-10 text-base',
    text: 'text-base',
  },
  sm: {
    container: 'h-7 rounded-lg',
    btn: 'w-7 text-xs',
    val: 'min-w-[2.5ch] w-7 text-xs',
    text: 'text-xs',
  },
  md: {
    container: 'h-9 rounded-lg',
    btn: 'w-9 text-sm',
    val: 'min-w-[2.5ch] w-9 text-sm',
    text: 'text-sm',
  },
  lg: {
    container: 'h-11 rounded-xl',
    btn: 'w-11 text-base',
    val: 'min-w-[2.5ch] w-11 text-base',
    text: 'text-base',
  },
};

export function QuantityStepper({
  className,
  label = 'Quantity',
  disabled = false,
  max = 99,
  min = 1,
  onChange,
  size = 'md',
  value,
  variant = 'bordered',
}: QuantityStepperProps) {
  const safeMin = Math.max(0, Math.trunc(min));
  const safeMax = Math.max(safeMin, Math.trunc(max));
  const safeValue = wholeQuantity(value, safeMin, safeMax);

  const handleDecrement = () => {
    if (safeValue > safeMin && !disabled) {
      onChange(safeValue - 1);
    }
  };

  const handleIncrement = () => {
    if (safeValue < safeMax && !disabled) {
      onChange(safeValue + 1);
    }
  };

  const currentSize = sizeStyles[size];

  return (
    <div
      role="group"
      aria-label={label}
      className={cx(
        'inline-flex items-center overflow-hidden transition-colors',
        currentSize.container,
        variant === 'bordered'
          ? 'border border-outline-variant/60 bg-surface-container-lowest'
          : 'rounded-full border border-transparent bg-surface-container-low',
        className,
      )}
    >
      <button
        aria-label="Decrease quantity"
        className={cx(
          'flex h-full items-center justify-center font-semibold text-on-surface-variant select-none press-chip',
          variant === 'pill' ? 'rounded-l-full' : size === 'lg' ? 'rounded-l-xl' : 'rounded-l-lg',
          'hover:bg-surface-container-low focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
          'disabled:cursor-not-allowed disabled:opacity-30',
          currentSize.btn,
        )}
        disabled={disabled || safeValue <= safeMin}
        onClick={handleDecrement}
        type="button"
      >
        -
      </button>

      <span
        aria-live="polite"
        className={cx(
          'flex items-center justify-center text-center font-label-md font-semibold text-on-surface tabular-nums select-none',
          currentSize.val,
        )}
      >
        <MotionCount value={safeValue} />
      </span>

      <button
        aria-label="Increase quantity"
        className={cx(
          'flex h-full items-center justify-center font-semibold text-on-surface-variant select-none press-chip',
          variant === 'pill' ? 'rounded-r-full' : size === 'lg' ? 'rounded-r-xl' : 'rounded-r-lg',
          'hover:bg-surface-container-low focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
          'disabled:cursor-not-allowed disabled:opacity-30',
          currentSize.btn,
        )}
        disabled={disabled || safeValue >= safeMax}
        onClick={handleIncrement}
        type="button"
      >
        +
      </button>
    </div>
  );
}
