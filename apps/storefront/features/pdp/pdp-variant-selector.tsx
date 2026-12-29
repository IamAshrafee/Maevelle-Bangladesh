'use client';

import { useId, useMemo } from 'react';
import { LayoutGroup, MotionCollapse, MotionIndicator } from '@/components/motion/storefront-motion';
import { cx } from '@/components/ui/classnames';
import { AlertCircleIcon, CheckIcon } from '@/components/ui/icons';

interface OptionValue {
  readonly id: string;
  readonly code: string;
  readonly label: string;
  readonly colorHex?: string;
  readonly isPrimary?: boolean;
}

interface ProductOption {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly isVisual: boolean;
  readonly values: readonly OptionValue[];
}

export type OptionValueState = 'available' | 'out-of-stock' | 'unavailable';

export interface PdpVariantSelectorProps {
  readonly disabled?: boolean;
  readonly options: readonly ProductOption[];
  readonly selected: Record<string, string>;
  readonly onChoose: (axisId: string, valueId: string) => void;
  readonly valuePossible: (axisId: string, valueId: string) => boolean;
  readonly valueState?: (axisId: string, valueId: string) => OptionValueState;
  readonly highlightedAxisId?: string | null;
  readonly highlightMessage?: string | null;
  readonly registerAxisRef?: (axisId: string, node: HTMLFieldSetElement | null) => void;
  readonly guideAxisId?: string | null;
  readonly onFittingGuide?: () => void;
  readonly className?: string;
}

export function PdpVariantSelector({
  options,
  disabled = false,
  selected,
  onChoose,
  valuePossible,
  valueState,
  highlightedAxisId = null,
  highlightMessage = null,
  registerAxisRef,
  guideAxisId = null,
  onFittingGuide,
  className = '',
}: PdpVariantSelectorProps) {
  const groupScopeId = useId();
  const sortedOptions = useMemo(() => {
    return [...options].toSorted((a, b) => {
      const aIsColor = a.values.some((v) => Boolean(v.colorHex)) || a.isVisual;
      const bIsColor = b.values.some((v) => Boolean(v.colorHex)) || b.isVisual;
      if (aIsColor && !bIsColor) return -1;
      if (!aIsColor && bIsColor) return 1;
      return 0;
    });
  }, [options]);

  if (sortedOptions.length === 0) return null;

  return (
    <section aria-label="Product options" className={cx('flex flex-col gap-5', className)}>
      {sortedOptions.map((axis) => {
        const isColor = axis.values.some((v) => Boolean(v.colorHex));
        const isSize = guideAxisId
          ? axis.id === guideAxisId
          : axis.code.toLowerCase().includes('size') || axis.name.toLowerCase().includes('size');
        const selectedValue = axis.values.find((v) => v.id === selected[axis.id]);
        const isHighlighted = highlightedAxisId === axis.id;
        const promptId = `${groupScopeId}-prompt-${axis.id}`;

        return (
          <fieldset
            key={axis.id}
            ref={(node) => registerAxisRef?.(axis.id, node)}
            aria-describedby={isHighlighted && highlightMessage ? promptId : undefined}
            className={cx(
              'm-0 flex scroll-mt-28 flex-col gap-2.5 rounded-2xl border p-0 transition-colors duration-200',
              isHighlighted
                ? '-mx-2.5 border-primary/50 bg-primary-subtle/25 px-2.5 py-2.5 ring-2 ring-primary/15'
                : 'border-transparent',
            )}
          >
            {/* Legend row */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <legend className="float-none p-0 text-label-md font-semibold text-on-surface">
                {axis.name}
                {selectedValue ? (
                  <>
                    <span className="font-normal text-foreground-subtle">{': '}</span>
                    <span className="font-semibold text-primary-container">
                      {selectedValue.label}
                    </span>
                  </>
                ) : (
                  <span className="ml-1.5 font-normal text-caption text-foreground-subtle">
                    Select
                  </span>
                )}
              </legend>
              {isSize && onFittingGuide ? (
                <button
                  type="button"
                  id="pdp-size-guide-trigger"
                  onClick={onFittingGuide}
                  className="inline-flex min-h-8 cursor-pointer select-none items-center gap-1 rounded-sm border-0 bg-transparent p-0 text-caption font-semibold text-primary-container underline underline-offset-2 press-chip hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  <svg
                    className="size-3.5 shrink-0"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.4 2.4 0 0 1 0-3.4l2.6-2.6a2.4 2.4 0 0 1 3.4 0l12.6 12.6z" />
                    <path d="m14.5 12.5 2-2" />
                    <path d="m11.5 9.5 2-2" />
                    <path d="m8.5 6.5 2-2" />
                  </svg>
                  <span>Size &amp; Fit Guide</span>
                </button>
              ) : null}
            </div>

            {/* Color swatches */}
            {isColor ? (
              <LayoutGroup id={`${groupScopeId}-swatch-${axis.id}`}>
                <div className="flex flex-wrap items-center gap-3">
                  {axis.values.map((value) => {
                    const active = selected[axis.id] === value.id;
                    const possible = valuePossible(axis.id, value.id);
                    const state = valueState ? valueState(axis.id, value.id) : possible ? 'available' : 'unavailable';
                    const isOutOfStock = state === 'out-of-stock';
                    const isUnavailable = !possible || state === 'unavailable';
                    const ariaLabel = isOutOfStock
                      ? `${value.label}, out of stock`
                      : isUnavailable
                        ? `${value.label}, unavailable`
                        : value.label;

                    return (
                      <button
                        key={value.id}
                        type="button"
                        data-option-axis={axis.id}
                        title={ariaLabel}
                        aria-label={ariaLabel}
                        aria-pressed={active}
                        disabled={disabled || isUnavailable}
                        onClick={() => onChoose(axis.id, value.id)}
                        className={cx(
                          'relative flex size-11 cursor-pointer select-none items-center justify-center rounded-full p-0.5 press-chip focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus',
                          active ? 'ring-0' : 'ring-1 ring-border-strong/60 hover:ring-primary/60',
                          (isUnavailable || isOutOfStock) && 'opacity-45',
                          isUnavailable && 'cursor-not-allowed',
                        )}
                      >
                        {active ? (
                          <MotionIndicator
                            layoutId={`swatch-ring-${axis.id}`}
                            className="rounded-full ring-2 ring-primary-container ring-offset-2 ring-offset-background"
                          />
                        ) : null}
                        <span
                          className="relative z-10 flex size-full items-center justify-center rounded-full border border-border-subtle/60"
                          style={{
                            backgroundColor:
                              value.colorHex ?? 'var(--color-surface-container-highest)',
                          }}
                        >
                          {active && !isOutOfStock ? (
                            <CheckIcon
                              aria-hidden="true"
                              size={15}
                              className="text-white drop-shadow"
                            />
                          ) : null}
                        </span>
                        {isUnavailable || isOutOfStock ? (
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 z-20 overflow-hidden rounded-full"
                          >
                            <span className="absolute top-1/2 left-0 w-full -rotate-45 border-t border-on-surface/70" />
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </LayoutGroup>
            ) : (
              /* Size / style / edition chips */
              <LayoutGroup id={`${groupScopeId}-chip-${axis.id}`}>
                <div className="flex flex-wrap gap-2">
                  {axis.values.map((value) => {
                    const active = selected[axis.id] === value.id;
                    const possible = valuePossible(axis.id, value.id);
                    const state = valueState ? valueState(axis.id, value.id) : possible ? 'available' : 'unavailable';
                    const isOutOfStock = state === 'out-of-stock';
                    const isUnavailable = !possible || state === 'unavailable';
                    const ariaLabel = isOutOfStock
                      ? `${value.label}, out of stock`
                      : isUnavailable
                        ? `${value.label}, unavailable`
                        : value.label;

                    return (
                      <button
                        key={value.id}
                        type="button"
                        data-option-axis={axis.id}
                        aria-label={ariaLabel}
                        aria-pressed={active}
                        disabled={disabled || isUnavailable}
                        onClick={() => onChoose(axis.id, value.id)}
                        className={cx(
                          'relative inline-flex min-h-11 min-w-14 cursor-pointer select-none items-center justify-center rounded-xl px-4 py-2 text-center text-label-md font-semibold tabular-nums transition-colors duration-150 press-chip focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                          active
                            ? 'text-primary-container'
                            : 'bg-surface-container-low text-on-surface ring-1 ring-border-subtle hover:bg-surface-container hover:ring-border',
                          (isUnavailable || isOutOfStock) && 'line-through opacity-50',
                          isUnavailable && 'cursor-not-allowed',
                        )}
                      >
                        {active ? (
                          <MotionIndicator
                            layoutId={`option-ring-${axis.id}`}
                            className="rounded-xl bg-primary-subtle/30 ring-2 ring-primary-container"
                          />
                        ) : null}
                        <span className="relative z-10">{value.label}</span>
                      </button>
                    );
                  })}
                </div>
              </LayoutGroup>
            )}

            {/* Calm inline prompt when user tapped Add to Bag before picking this option */}
            <MotionCollapse open={isHighlighted && Boolean(highlightMessage)}>
              <p
                id={promptId}
                role="alert"
                className="m-0 flex items-center gap-1.5 pt-0.5 text-caption font-medium text-primary"
              >
                <AlertCircleIcon aria-hidden="true" size={14} className="shrink-0" />
                <span>{highlightMessage}</span>
              </p>
            </MotionCollapse>
          </fieldset>
        );
      })}
    </section>
  );
}
