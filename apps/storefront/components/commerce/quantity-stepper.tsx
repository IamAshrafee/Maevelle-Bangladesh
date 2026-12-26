'use client';

import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import { MotionCount } from '@/components/motion/storefront-motion';
import { cx } from '@/components/ui/classnames';
import { AlertCircleIcon, MinusIcon, PlusIcon, TrashIcon } from '@/components/ui/icons';
import { Spinner } from '@/components/ui/spinner';
import { wholeQuantity } from '@/lib/format/money';
import { normalizeDigitsToAscii } from '@/lib/forms/mobile-form-utils';

export type QuantityStepperSize = 'sm' | 'md' | 'lg' | 'touch';
export type QuantityStepperVariant = 'bordered' | 'pill';

export type QuantityStepperProps = {
  /** Shows a subtle Trash icon when value === 1 and min === 0, letting shoppers remove cleanly. */
  allowRemoveAtMin?: boolean;
  className?: string;
  disabled?: boolean;
  /** Lets shoppers tap the number to type a quantity directly (supports Bangla digits). */
  editable?: boolean;
  /** Explicit inline validation or stock error displayed calmly beneath the stepper. */
  error?: ReactNode;
  /** Subtle helper caption displayed beneath the stepper when there is no active error. */
  helperText?: ReactNode;
  /** Hold down -/+ to step repeatedly (pauses gently at boundaries). Defaults to true. */
  holdToRepeat?: boolean;
  label?: string;
  max?: number;
  /** Custom message shown when user attempts to increment past `max`. */
  maxMessage?: string;
  min?: number;
  /** Custom message shown when user attempts to decrement past `min`. */
  minMessage?: string;
  onChange: (value: number) => void;
  /** Optional explicit callback when the Trash button is tapped at quantity 1. */
  onRemove?: () => void;
  /** Subtle in-flight state without shifting layout or flashing skeletons. */
  pending?: boolean;
  /** Displays a gentle nudge and status hint when user taps a disabled boundary button. */
  showLimitFeedback?: boolean;
  size?: QuantityStepperSize;
  step?: number;
  /** Optional calm stock cue (e.g. "3 left" or "Only 2 left"). */
  stockHint?: ReactNode;
  value: number;
  variant?: QuantityStepperVariant;
};

const sizeStyles: Record<
  QuantityStepperSize,
  {
    btn: string;
    container: string;
    icon: number;
    radiusBordered: string;
    val: string;
  }
> = {
  sm: {
    container: 'h-8',
    radiusBordered: 'rounded-xl',
    btn: 'w-8',
    val: 'min-w-[2.75ch] px-1 text-xs',
    icon: 13,
  },
  md: {
    container: 'h-10',
    radiusBordered: 'rounded-2xl',
    btn: 'w-10',
    val: 'min-w-[3ch] px-1 text-sm',
    icon: 15,
  },
  lg: {
    container: 'h-11',
    radiusBordered: 'rounded-2xl',
    btn: 'w-11',
    val: 'min-w-[3.25ch] px-1.5 text-base',
    icon: 16,
  },
  touch: {
    container: 'h-13',
    radiusBordered: 'rounded-2xl',
    btn: 'w-12',
    val: 'min-w-[3.5ch] px-2 text-base',
    icon: 17,
  },
};

const HOLD_DELAY_MS = 380;
const HOLD_INTERVAL_MS = 95;

export function QuantityStepper({
  allowRemoveAtMin = false,
  className,
  disabled = false,
  editable = false,
  error,
  helperText,
  holdToRepeat = true,
  label = 'Quantity',
  max = 99,
  maxMessage,
  min = 1,
  minMessage,
  onChange,
  onRemove,
  pending = false,
  showLimitFeedback = false,
  size = 'md',
  step = 1,
  stockHint,
  value,
  variant = 'pill',
}: QuantityStepperProps) {
  const feedbackId = useId();
  const safeMin = Math.max(0, Math.trunc(min));
  const safeMax = Math.max(safeMin, Math.trunc(max));
  const safeStep = Math.max(1, Math.trunc(step));
  const safeValue = wholeQuantity(value, safeMin, safeMax);

  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(String(safeValue));
  const [limitNote, setLimitNote] = useState<string | null>(null);
  const [nudgeActive, setNudgeActive] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const holdDelayRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const limitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nudgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestValueRef = useRef(safeValue);
  latestValueRef.current = safeValue;

  const isLocked = disabled || pending;
  const showTrash = allowRemoveAtMin && safeMin === 0 && safeValue === 1;
  const atMin = safeValue <= safeMin;
  const atMax = safeValue >= safeMax;

  const clearHoldTimers = () => {
    if (holdDelayRef.current !== null) {
      clearTimeout(holdDelayRef.current);
      holdDelayRef.current = null;
    }
    if (holdIntervalRef.current !== null) {
      clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearHoldTimers();
      if (limitTimerRef.current !== null) clearTimeout(limitTimerRef.current);
      if (nudgeTimerRef.current !== null) clearTimeout(nudgeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isEditing]);

  useEffect(() => {
    if (!isEditing) {
      setDraft(String(safeValue));
    }
  }, [safeValue, isEditing]);

  const triggerLimitFeedback = (direction: 'min' | 'max') => {
    if (!showLimitFeedback) return;
    const message =
      direction === 'max'
        ? (maxMessage ?? `Maximum ${safeMax} available`)
        : (minMessage ?? `Minimum quantity is ${safeMin}`);
    setLimitNote(message);
    setNudgeActive(false);
    requestAnimationFrame(() => setNudgeActive(true));
    if (nudgeTimerRef.current !== null) clearTimeout(nudgeTimerRef.current);
    nudgeTimerRef.current = setTimeout(() => setNudgeActive(false), 280);
    if (limitTimerRef.current !== null) clearTimeout(limitTimerRef.current);
    limitTimerRef.current = setTimeout(() => setLimitNote(null), 2600);
  };

  const applyStep = (direction: -1 | 1, multiplier = 1) => {
    if (isLocked) return;
    const current = latestValueRef.current;
    const delta = safeStep * multiplier * direction;
    const next = wholeQuantity(current + delta, safeMin, safeMax);

    if (next === current) {
      triggerLimitFeedback(direction === 1 ? 'max' : 'min');
      clearHoldTimers();
      return;
    }

    if (limitNote) setLimitNote(null);
    latestValueRef.current = next;
    onChange(next);
  };

  const handleDecrement = () => {
    if (isLocked) return;
    if (showTrash && onRemove) {
      onRemove();
      return;
    }
    applyStep(-1);
  };

  const handleIncrement = () => {
    if (isLocked) return;
    applyStep(1);
  };

  const startHold = (direction: -1 | 1) => {
    if (!holdToRepeat || isLocked || (direction === -1 && showTrash)) return;
    clearHoldTimers();
    holdDelayRef.current = setTimeout(() => {
      holdIntervalRef.current = setInterval(() => {
        const current = latestValueRef.current;
        if ((direction === -1 && current <= safeMin) || (direction === 1 && current >= safeMax)) {
          clearHoldTimers();
          return;
        }
        applyStep(direction);
      }, HOLD_INTERVAL_MS);
    }, HOLD_DELAY_MS);
  };

  const commitDraft = () => {
    setIsEditing(false);
    const cleaned = normalizeDigitsToAscii(draft).replace(/[^\d]/g, '');
    if (!cleaned) {
      setDraft(String(safeValue));
      return;
    }
    const parsed = Number.parseInt(cleaned, 10);
    if (!Number.isFinite(parsed)) {
      setDraft(String(safeValue));
      return;
    }
    const clamped = wholeQuantity(parsed, safeMin, safeMax);
    if (parsed > safeMax) triggerLimitFeedback('max');
    else if (parsed < safeMin) triggerLimitFeedback('min');
    setDraft(String(clamped));
    if (clamped !== safeValue) {
      onChange(clamped);
    }
  };

  const handleSpinKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (isLocked || isEditing) return;
    const multiplier = event.shiftKey ? 5 : 1;
    if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
      event.preventDefault();
      applyStep(1, multiplier);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
      event.preventDefault();
      applyStep(-1, multiplier);
    } else if (event.key === 'Home') {
      event.preventDefault();
      if (safeValue !== safeMin) onChange(safeMin);
    } else if (event.key === 'End') {
      event.preventDefault();
      if (safeValue !== safeMax) onChange(safeMax);
    } else if ((event.key === 'Enter' || event.key === ' ') && editable) {
      event.preventDefault();
      setDraft(String(safeValue));
      setIsEditing(true);
    }
  };

  const currentSize = sizeStyles[size];
  const radiusClass = variant === 'pill' ? 'rounded-full' : currentSize.radiusBordered;
  const activeFeedback = error ?? limitNote;
  const showMetaRow = Boolean(activeFeedback || helperText || stockHint);
  const valueWidthClass = safeMax >= 100 ? 'min-w-[3.75ch]' : currentSize.val;

  return (
    <div className={cx('inline-flex flex-col gap-1', className)}>
      <div
        aria-busy={pending || undefined}
        aria-label={label}
        className={cx(
          'relative inline-flex items-center overflow-hidden transition-[background-color,border-color,box-shadow,opacity] duration-150',
          currentSize.container,
          radiusClass,
          variant === 'bordered'
            ? 'border border-border bg-surface-container-lowest shadow-[0_1px_2px_rgb(30_27_25_/_2%)]'
            : 'border border-border-subtle/80 bg-surface-container-low/90',
          Boolean(error) && 'border-error',
          pending && 'opacity-75',
          disabled && !pending && 'opacity-55',
          nudgeActive && 'ui-nudge',
        )}
        role="group"
      >
        {/* Decrease / Remove button */}
        <button
          aria-disabled={isLocked || (atMin && !showLimitFeedback) || undefined}
          aria-label={showTrash ? `Remove ${label.toLowerCase()}` : 'Decrease quantity'}
          className={cx(
            'flex h-full shrink-0 touch-manipulation select-none items-center justify-center transition-colors duration-150 press-chip',
            variant === 'pill' ? 'rounded-l-full' : 'rounded-l-2xl',
            showTrash
              ? 'text-on-surface-variant hover:bg-error-container/50 hover:text-error'
              : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface',
            'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
            'disabled:cursor-not-allowed disabled:opacity-30',
            atMin && !isLocked && 'opacity-30',
            currentSize.btn,
          )}
          disabled={isLocked || (atMin && !showLimitFeedback)}
          onClick={handleDecrement}
          onPointerCancel={clearHoldTimers}
          onPointerDown={() => {
            if (!atMin) startHold(-1);
          }}
          onPointerLeave={clearHoldTimers}
          onPointerUp={clearHoldTimers}
          type="button"
        >
          {showTrash ? (
            <TrashIcon aria-hidden="true" size={currentSize.icon} />
          ) : (
            <MinusIcon aria-hidden="true" size={currentSize.icon} />
          )}
        </button>

        {/* Value readout / optional direct numeric editor */}
        <div
          className={cx(
            'relative flex h-full items-center justify-center',
            variant === 'bordered' && 'border-x border-border-subtle/70',
            valueWidthClass,
          )}
        >
          {editable && isEditing && !isLocked ? (
            <input
              aria-label={`${label} value`}
              className="h-full min-h-0 w-full min-w-[2.5ch] appearance-none rounded-none border-0 bg-transparent p-0 text-center font-label-md font-semibold text-on-surface shadow-none ring-0 tabular-nums outline-none focus:border-0 focus:ring-0 focus:outline-none focus-visible:bg-surface-container-lowest focus-visible:outline-none"
              enterKeyHint="done"
              inputMode="numeric"
              onBlur={commitDraft}
              onChange={(event) => {
                const ascii = normalizeDigitsToAscii(event.target.value).replace(/[^\d]/g, '');
                setDraft(ascii.slice(0, Math.max(2, String(safeMax).length)));
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  commitDraft();
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  setDraft(String(safeValue));
                  setIsEditing(false);
                }
              }}
              ref={inputRef}
              type="text"
              value={draft}
            />
          ) : (
            <span
              aria-describedby={activeFeedback ? feedbackId : undefined}
              aria-disabled={isLocked || undefined}
              aria-live="polite"
              aria-valuemax={safeMax}
              aria-valuemin={safeMin}
              aria-valuenow={safeValue}
              className={cx(
                'flex h-full w-full select-none items-center justify-center text-center font-label-md font-semibold text-on-surface tabular-nums outline-none',
                'focus-visible:bg-surface-container-lowest focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus',
                editable && !isLocked && 'cursor-text hover:text-primary',
              )}
              onClick={() => {
                if (editable && !isLocked) {
                  setDraft(String(safeValue));
                  setIsEditing(true);
                }
              }}
              onKeyDown={handleSpinKeyDown}
              role="spinbutton"
              tabIndex={isLocked ? -1 : 0}
              title={editable && !isLocked ? 'Tap to type quantity' : undefined}
            >
              <span className={pending ? 'opacity-40' : undefined}>
                <MotionCount value={safeValue} />
              </span>
              {pending ? (
                <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <Spinner label="Updating quantity…" size="xs" variant="primary" />
                </span>
              ) : null}
            </span>
          )}
        </div>

        {/* Increase button */}
        <button
          aria-disabled={isLocked || (atMax && !showLimitFeedback) || undefined}
          aria-label="Increase quantity"
          className={cx(
            'flex h-full shrink-0 touch-manipulation select-none items-center justify-center text-on-surface-variant transition-colors duration-150 press-chip',
            variant === 'pill' ? 'rounded-r-full' : 'rounded-r-2xl',
            'hover:bg-surface-container hover:text-on-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
            'disabled:cursor-not-allowed disabled:opacity-30',
            atMax && !isLocked && 'opacity-30',
            currentSize.btn,
          )}
          disabled={isLocked || (atMax && !showLimitFeedback)}
          onClick={handleIncrement}
          onPointerCancel={clearHoldTimers}
          onPointerDown={() => {
            if (!atMax) startHold(1);
          }}
          onPointerLeave={clearHoldTimers}
          onPointerUp={clearHoldTimers}
          type="button"
        >
          <PlusIcon aria-hidden="true" size={currentSize.icon} />
        </button>
      </div>

      {/* Calm inline feedback row (errors, limit notes, stock cues) */}
      {showMetaRow ? (
        <div className="min-w-0">
          <div className="field-error-collapse" data-open={Boolean(activeFeedback)}>
            <div>
              {activeFeedback ? (
                <p
                  className={cx(
                    'm-0 flex items-center gap-1 text-[11px] font-medium leading-tight',
                    error ? 'text-error' : 'text-warning-foreground',
                  )}
                  id={feedbackId}
                  role={error ? 'alert' : 'status'}
                >
                  <AlertCircleIcon aria-hidden="true" className="shrink-0" size={12} />
                  <span>{activeFeedback}</span>
                </p>
              ) : null}
            </div>
          </div>
          {!activeFeedback && (stockHint || helperText) ? (
            <p className="m-0 text-[11px] leading-tight text-on-surface-variant">
              {stockHint ? (
                <span className="font-medium text-warning-foreground">{stockHint}</span>
              ) : (
                helperText
              )}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
