'use client';

import { useId } from 'react';

import { cx } from '@/components/ui/classnames';

export type RangeSliderProps = {
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
  formatValue?: (value: number) => string;
  id?: string;
  label?: string;
  max: number;
  min: number;
  onChange: (value: number) => void;
  step?: number;
  value: number;
};

export function RangeSlider({
  ariaLabel,
  className,
  disabled = false,
  formatValue = (val) => String(val),
  id: providedId,
  label,
  max,
  min,
  onChange,
  step = 1,
  value,
}: RangeSliderProps) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const clamped = Math.min(max, Math.max(min, value));
  const percent = max > min ? ((clamped - min) / (max - min)) * 100 : 0;

  return (
    <div className={cx('w-full space-y-2', disabled && 'opacity-55', className)}>
      {label ? (
        <div className="flex items-center justify-between gap-2 text-caption">
          <label className="font-medium text-on-surface" htmlFor={id}>
            {label}
          </label>
          <span className="font-semibold tabular-nums text-primary">{formatValue(clamped)}</span>
        </div>
      ) : null}

      <div className="relative flex h-8 items-center">
        <div
          aria-hidden="true"
          className="pointer-events-none h-1.5 w-full overflow-hidden rounded-full bg-surface-container-highest"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-75"
            style={{ width: `${percent}%` }}
          />
        </div>

        <input
          aria-label={ariaLabel ?? label}
          className={cx(
            'absolute inset-0 h-full min-h-0 w-full cursor-pointer appearance-none rounded-none border-0 bg-transparent p-0 shadow-none ring-0 outline-none focus:border-0 focus:ring-0 focus:outline-none focus-visible:outline-none disabled:cursor-not-allowed',
            '[&::-webkit-slider-thumb]:size-5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-primary [&::-webkit-slider-thumb]:bg-surface-container-lowest [&::-webkit-slider-thumb]:shadow-sm [&::-webkit-slider-thumb]:transition-transform [&::-webkit-slider-thumb]:duration-150',
            '[&::-webkit-slider-thumb]:hover:scale-110 [&::-webkit-slider-thumb]:active:scale-95',
            '[&::-moz-range-thumb]:size-5 [&::-moz-range-thumb]:appearance-none [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-primary [&::-moz-range-thumb]:bg-surface-container-lowest [&::-moz-range-thumb]:shadow-sm',
            'focus-visible:[&::-webkit-slider-thumb]:ring-4 focus-visible:[&::-webkit-slider-thumb]:ring-primary/20',
          )}
          disabled={disabled}
          id={id}
          max={max}
          min={min}
          onChange={(event) => onChange(Number(event.target.value))}
          step={step}
          type="range"
          value={clamped}
        />
      </div>

      <div className="flex items-center justify-between text-[11px] tabular-nums text-on-surface-variant">
        <span>{formatValue(min)}</span>
        <span>{formatValue(max)}</span>
      </div>
    </div>
  );
}
