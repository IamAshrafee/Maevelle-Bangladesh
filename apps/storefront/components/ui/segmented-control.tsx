'use client';

import { type KeyboardEvent, type ReactNode, useId, useRef } from 'react';
import {
  LayoutGroup,
  MAEVELLE_INDICATOR_SPRING,
  MotionIndicator,
} from '@/components/motion/storefront-motion';
import { cx } from '@/components/ui/classnames';

export type SegmentedControlOption<T extends string = string> = {
  readonly badge?: ReactNode;
  readonly disabled?: boolean;
  readonly icon?: ReactNode;
  readonly label: ReactNode;
  readonly value: T;
};

export type SegmentedControlSize = 'sm' | 'md' | 'lg';

export type SegmentedControlProps<T extends string = string> = {
  ariaLabel: string;
  className?: string;
  disabled?: boolean;
  fullWidth?: boolean;
  onChange: (value: T) => void;
  options: readonly SegmentedControlOption<T>[];
  /** Semantic role: `'tablist'` (default) for view switchers, `'radiogroup'` for value selectors. */
  role?: 'tablist' | 'radiogroup';
  size?: SegmentedControlSize;
  value: T;
};

const sizeClasses: Record<SegmentedControlSize, string> = {
  sm: 'min-h-9 px-3 text-caption',
  md: 'min-h-10 px-4 text-body-sm',
  lg: 'min-h-11 px-5 text-body-sm',
};

export function SegmentedControl<T extends string = string>({
  ariaLabel,
  className,
  disabled = false,
  fullWidth = true,
  onChange,
  options,
  role = 'tablist',
  size = 'md',
  value,
}: SegmentedControlProps<T>) {
  const groupId = useId();
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const itemRole = role === 'tablist' ? 'tab' : 'radio';

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLButtonElement>) => {
    const enabledIndices = options
      .map((opt, idx) => (!opt.disabled && !disabled ? idx : -1))
      .filter((idx) => idx >= 0);
    if (enabledIndices.length <= 1) return;

    const currentPos = enabledIndices.indexOf(index);
    let nextIndex: number | undefined;

    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = enabledIndices[(currentPos + 1) % enabledIndices.length];
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex =
        enabledIndices[(currentPos - 1 + enabledIndices.length) % enabledIndices.length];
    } else if (event.key === 'Home') {
      nextIndex = enabledIndices[0];
    } else if (event.key === 'End') {
      nextIndex = enabledIndices[enabledIndices.length - 1];
    }

    if (nextIndex !== undefined) {
      event.preventDefault();
      const targetOption = options[nextIndex];
      if (targetOption) {
        onChange(targetOption.value);
        buttonRefs.current[nextIndex]?.focus();
      }
    }
  };

  return (
    <LayoutGroup id={`${groupId}-segmented`}>
      <div
        aria-label={ariaLabel}
        className={cx(
          'rounded-full border border-border-subtle/80 bg-surface-container-low p-1',
          fullWidth ? 'grid w-full' : 'inline-flex flex-wrap items-center gap-0.5',
          disabled && 'opacity-60',
          className,
        )}
        role={role}
        style={
          fullWidth
            ? { gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))` }
            : undefined
        }
      >
        {options.map((option, index) => {
          const isActive = option.value === value;
          const isItemDisabled = disabled || Boolean(option.disabled);

          return (
            <button
              aria-checked={itemRole === 'radio' ? isActive : undefined}
              aria-selected={itemRole === 'tab' ? isActive : undefined}
              className={cx(
                'relative inline-flex cursor-pointer touch-manipulation select-none items-center justify-center gap-1.5 rounded-full font-semibold whitespace-nowrap transition-colors duration-150 press-chip',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                'disabled:cursor-not-allowed disabled:opacity-45',
                sizeClasses[size],
                isActive
                  ? 'text-on-surface'
                  : 'text-on-surface-variant hover:text-on-surface',
              )}
              disabled={isItemDisabled}
              key={option.value}
              onClick={() => {
                if (!isItemDisabled && !isActive) {
                  onChange(option.value);
                }
              }}
              onKeyDown={(event) => handleKeyDown(index, event)}
              ref={(el) => {
                buttonRefs.current[index] = el;
              }}
              role={itemRole}
              tabIndex={isActive ? 0 : -1}
              type="button"
            >
              {isActive ? (
                <MotionIndicator
                  className="rounded-full bg-surface-container-lowest shadow-[0_1px_3px_rgb(30_27_25_/_8%)]"
                  layoutId={`${groupId}-active-pill`}
                  transition={MAEVELLE_INDICATOR_SPRING}
                />
              ) : null}
              <span className="relative z-10 inline-flex items-center gap-1.5 truncate">
                {option.icon ? (
                  <span aria-hidden="true" className="inline-flex shrink-0 items-center">
                    {option.icon}
                  </span>
                ) : null}
                <span>{option.label}</span>
                {option.badge !== undefined ? (
                  <span
                    className={cx(
                      'inline-flex min-w-[1.25rem] items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums',
                      isActive
                        ? 'bg-primary-fixed/80 text-primary'
                        : 'bg-surface-container-highest text-on-surface-variant',
                    )}
                  >
                    {option.badge}
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
    </LayoutGroup>
  );
}
