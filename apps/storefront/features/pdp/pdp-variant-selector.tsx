'use client';

import { useId, useMemo } from 'react';
import { LayoutGroup, MotionIndicator } from '@/components/motion/storefront-motion';
import { CheckIcon } from '@/components/ui/icons';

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

export interface PdpVariantSelectorProps {
  readonly disabled?: boolean;
  readonly options: readonly ProductOption[];
  readonly selected: Record<string, string>;
  readonly onChoose: (axisId: string, valueId: string) => void;
  readonly valuePossible: (axisId: string, valueId: string) => boolean;
  readonly onFittingGuide?: () => void;
  readonly className?: string;
}

export function PdpVariantSelector({
  options,
  disabled = false,
  selected,
  onChoose,
  valuePossible,
  onFittingGuide,
  className = '',
}: PdpVariantSelectorProps) {
  const groupScopeId = useId();
  const sortedOptions = useMemo(() => {
    return [...options].sort((a, b) => {
      const aIsColor = a.values.some((v) => Boolean(v.colorHex)) || a.isVisual;
      const bIsColor = b.values.some((v) => Boolean(v.colorHex)) || b.isVisual;
      if (aIsColor && !bIsColor) return -1;
      if (!aIsColor && bIsColor) return 1;
      return 0;
    });
  }, [options]);

  if (sortedOptions.length === 0) return null;

  return (
    <section className={`flex flex-col gap-5 ${className}`}>
      {sortedOptions.map((axis) => {
        const isColor = axis.values.some((v) => v.colorHex);
        const isSize =
          axis.code.toLowerCase().includes('size') || axis.name.toLowerCase().includes('size');
        const selectedValue = axis.values.find((v) => v.id === selected[axis.id]);

        return (
          <fieldset key={axis.id} className="border-0 p-0 m-0 flex flex-col gap-2.5">
            {/* Legend row */}
            <div className="flex items-center justify-between">
              <legend className="text-[13px] font-semibold text-on-surface p-0 float-none">
                {axis.name}
                {isColor && selectedValue ? (
                  <>
                    {': '}
                    <span className="text-primary-container">{selectedValue.label}</span>
                  </>
                ) : null}
              </legend>
              {isSize && onFittingGuide ? (
                <button
                  type="button"
                  id="pdp-size-guide-trigger"
                  onClick={onFittingGuide}
                  className="inline-flex items-center gap-1 rounded-sm text-[12px] font-semibold text-primary-container hover:text-primary underline underline-offset-2 min-h-0 border-0 bg-transparent p-0 cursor-pointer press-chip select-none"
                >
                  <svg
                    className="w-3.5 h-3.5 shrink-0"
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
                <div className="flex items-center gap-3 flex-wrap">
                  {axis.values.map((value) => {
                    const active = selected[axis.id] === value.id;
                    const possible = valuePossible(axis.id, value.id);
                    return (
                      <button
                        key={value.id}
                        type="button"
                        title={value.label}
                        aria-label={value.label}
                        aria-pressed={active}
                        disabled={disabled || !possible}
                        onClick={() => onChoose(axis.id, value.id)}
                        className={[
                          'relative w-10 h-10 rounded-full p-0.5 flex items-center justify-center press-chip select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus',
                          active
                            ? 'ring-0'
                            : 'ring-2 ring-border hover:scale-105 motion-reduce:hover:scale-100',
                          !possible ? 'opacity-35 cursor-not-allowed' : 'cursor-pointer',
                        ].join(' ')}
                      >
                        {active ? (
                          <MotionIndicator
                            layoutId="swatch-active-ring"
                            className="rounded-full ring-2 ring-primary-container ring-offset-2 ring-offset-background"
                          />
                        ) : null}
                        <span
                          className="relative z-10 w-full h-full rounded-full flex items-center justify-center"
                          style={{ backgroundColor: value.colorHex ?? '#cccccc' }}
                        >
                          {active && <CheckIcon size={14} className="text-white drop-shadow" />}
                        </span>
                        {!possible && (
                          <span className="absolute inset-0 z-20 rounded-full overflow-hidden pointer-events-none">
                            <span className="absolute inset-0 border-t border-border-strong rotate-45 origin-center" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </LayoutGroup>
            ) : (
              /* Size/style chips */
              <LayoutGroup id={`${groupScopeId}-chip-${axis.id}`}>
                <div className="grid grid-cols-3 gap-2">
                  {axis.values.map((value) => {
                    const active = selected[axis.id] === value.id;
                    const possible = valuePossible(axis.id, value.id);
                    return (
                      <button
                        key={value.id}
                        type="button"
                        aria-pressed={active}
                        disabled={disabled || !possible}
                        onClick={() => onChoose(axis.id, value.id)}
                        className={[
                          'relative p-2.5 sm:p-3 min-h-[44px] rounded-xl flex items-center justify-center text-center press-chip select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                          'text-[12px] font-semibold transition-colors duration-150',
                          active
                            ? 'text-primary-container'
                            : 'bg-surface-container-low text-on-surface ring-1 ring-border-subtle hover:bg-surface-container',
                          !possible ? 'line-through opacity-40 cursor-not-allowed' : 'cursor-pointer',
                        ].join(' ')}
                      >
                        {active ? (
                          <MotionIndicator
                            layoutId="option-active-ring"
                            className="rounded-xl bg-surface-container-low ring-2 ring-primary-container"
                          />
                        ) : null}
                        <span className="relative z-10">{value.label}</span>
                      </button>
                    );
                  })}
                </div>
              </LayoutGroup>
            )}
          </fieldset>
        );
      })}
    </section>
  );
}
