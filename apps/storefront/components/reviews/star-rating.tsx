'use client';

import { useId, useState } from 'react';
import { cx } from '@/components/ui/classnames';

export interface StarRatingProps {
  readonly value: number;
  readonly max?: number;
  readonly size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  readonly interactive?: boolean;
  readonly onRate?: (rating: number) => void;
  readonly name?: string;
  readonly ariaLabel?: string;
  readonly showValueText?: boolean;
  readonly className?: string;
}

const RATING_LABELS: Record<number, string> = {
  1: 'Poor',
  2: 'Fair',
  3: 'Good',
  4: 'Very Good',
  5: 'Excellent',
};

const SIZE_MAP = {
  xs: { size: 12, stroke: 1.5, gapClass: 'gap-0.5' },
  sm: { size: 14, stroke: 1.6, gapClass: 'gap-0.5' },
  md: { size: 18, stroke: 1.75, gapClass: 'gap-1' },
  lg: { size: 22, stroke: 1.85, gapClass: 'gap-1' },
  xl: { size: 28, stroke: 1.85, gapClass: 'gap-1' },
};

export function StarRating({
  value,
  max = 5,
  size = 'md',
  interactive = false,
  onRate,
  name,
  ariaLabel,
  showValueText = false,
  className = '',
}: StarRatingProps) {
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const clipId = useId();
  const config = SIZE_MAP[size];
  const displayRating = interactive && hoverRating !== null ? hoverRating : value;
  const clampedValue = Math.max(0, Math.min(max, displayRating));

  const verbalLabel =
    interactive && displayRating > 0
      ? `${displayRating} - ${RATING_LABELS[displayRating] ?? 'Stars'}`
      : `${value.toFixed(1)} out of ${max} stars`;

  const handleKeyDown = (starNumber: number, event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!interactive || !onRate) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      event.preventDefault();
      onRate(Math.min(max, starNumber + 1));
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      event.preventDefault();
      onRate(Math.max(1, starNumber - 1));
    } else if (event.key === 'Home') {
      event.preventDefault();
      onRate(1);
    } else if (event.key === 'End') {
      event.preventDefault();
      onRate(max);
    }
  };

  return (
    <div
      aria-label={ariaLabel ?? verbalLabel}
      className={cx('inline-flex items-center gap-2', className)}
      role={interactive ? 'radiogroup' : 'img'}
    >
      <div className={cx('inline-flex items-center', interactive ? 'gap-0.5' : config.gapClass)}>
        {Array.from({ length: max }, (_, index) => {
          const starNumber = index + 1;
          const fillRatio = Math.max(0, Math.min(1, clampedValue - index));

          if (interactive) {
            const isActive = starNumber <= (hoverRating ?? value);
            return (
              <button
                aria-checked={value === starNumber}
                aria-label={`${starNumber} star${starNumber === 1 ? '' : 's'}: ${RATING_LABELS[starNumber] ?? ''}`}
                className={cx(
                  'inline-flex cursor-pointer touch-manipulation items-center justify-center rounded-full transition-colors duration-150 press-icon',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                  'hover:bg-warning-subtle/60',
                  size === 'xl' ? 'size-11' : size === 'lg' ? 'size-10 pointer-coarse:size-11' : 'size-9 pointer-coarse:size-10',
                )}
                key={starNumber}
                onBlur={() => setHoverRating(null)}
                onClick={() => onRate?.(starNumber)}
                onFocus={() => setHoverRating(starNumber)}
                onKeyDown={(event) => handleKeyDown(starNumber, event)}
                onMouseEnter={() => setHoverRating(starNumber)}
                onMouseLeave={() => setHoverRating(null)}
                role="radio"
                tabIndex={value === starNumber || (value <= 0 && starNumber === 1) ? 0 : -1}
                type="button"
              >
                <StarSvg
                  active={isActive}
                  fillPercent={fillRatio >= 1 ? 100 : 0}
                  size={config.size}
                  strokeWidth={config.stroke}
                />
              </button>
            );
          }

          const starFillPct = Math.round(fillRatio * 100);
          return (
            <span className="inline-flex shrink-0 leading-none" key={starNumber}>
              <StarSvg
                fillPercent={starFillPct}
                gradientId={`${clipId}-star-${starNumber}`}
                size={config.size}
                strokeWidth={config.stroke}
              />
            </span>
          );
        })}
      </div>

      {showValueText ? (
        <span
          className={cx(
            'min-w-[6ch] font-semibold tabular-nums text-on-surface',
            size === 'sm' ? 'text-caption' : size === 'lg' ? 'text-body-md' : 'text-body-sm',
          )}
        >
          {interactive && hoverRating !== null
            ? RATING_LABELS[hoverRating]
            : interactive && value > 0
              ? RATING_LABELS[value]
              : `${Number(value).toFixed(1)}`}
        </span>
      ) : null}

      {name ? <input name={name} type="hidden" value={value} /> : null}
    </div>
  );
}

function StarSvg({
  fillPercent,
  size,
  strokeWidth,
  active = false,
  gradientId,
}: {
  readonly fillPercent: number;
  readonly size: number;
  readonly strokeWidth: number;
  readonly active?: boolean;
  readonly gradientId?: string;
}) {
  const isFractional = fillPercent > 0 && fillPercent < 100;
  const isFull = fillPercent >= 100;
  const lit = isFull || active || fillPercent > 0;

  return (
    <svg
      aria-hidden="true"
      className={cx('block shrink-0 transition-transform duration-150', active && 'scale-105')}
      fill={
        isFractional && gradientId
          ? `url(#${gradientId})`
          : isFull || active
            ? '#d97706'
            : 'none'
      }
      height={size}
      stroke={lit ? '#b45309' : '#a8a29e'}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={strokeWidth}
      viewBox="0 0 24 24"
      width={size}
    >
      {isFractional && gradientId ? (
        <defs>
          <linearGradient id={gradientId} x1="0%" x2="100%" y1="0%" y2="0%">
            <stop offset={`${fillPercent}%`} stopColor="#d97706" />
            <stop offset={`${fillPercent}%`} stopColor="transparent" />
          </linearGradient>
        </defs>
      ) : null}
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}
