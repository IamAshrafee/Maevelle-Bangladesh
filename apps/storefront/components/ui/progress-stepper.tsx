'use client';

import { type ReactNode, useId } from 'react';
import {
  LayoutGroup,
  MAEVELLE_INDICATOR_SPRING,
  MotionIndicator,
  m,
} from '@/components/motion/storefront-motion';
import { cx } from '@/components/ui/classnames';
import { AlertCircleIcon, CheckIcon } from '@/components/ui/icons';

export type ProgressStepState = 'done' | 'current' | 'upcoming' | 'alert' | 'error';

export type ProgressStepItem = {
  readonly description?: ReactNode;
  readonly id: string;
  readonly interactive?: boolean;
  readonly label: ReactNode;
  readonly meta?: ReactNode;
  readonly state: ProgressStepState;
};

export type ProgressStepperProps = {
  ariaLabel: string;
  className?: string;
  disabled?: boolean;
  onSelectStep?: (stepId: string) => void;
  /**
   * - `'bar'`: horizontal clickable step pills with shared GPU-composited `scaleX` bar (Checkout)
   * - `'timeline'`: responsive vertical (mobile) → horizontal connected nodes (Order milestones)
   */
  variant?: 'bar' | 'timeline';
  steps: readonly ProgressStepItem[];
};

export function ProgressStepper({
  ariaLabel,
  className,
  disabled = false,
  onSelectStep,
  steps,
  variant = 'bar',
}: ProgressStepperProps) {
  const groupId = useId();

  if (variant === 'timeline') {
    const showGridConnectors = steps.length >= 3 && steps.length <= 5;
    return (
      <ol
        aria-label={ariaLabel}
        className={cx(
          'grid gap-3 sm:gap-2',
          steps.length === 5
            ? 'sm:grid-cols-5'
            : steps.length === 4
              ? 'sm:grid-cols-4'
              : steps.length === 3
                ? 'sm:grid-cols-3'
                : 'sm:flex sm:items-start sm:gap-6',
          className,
        )}
      >
        {steps.map((step, index) => {
          const done = step.state === 'done';
          const current = step.state === 'current';
          const isAlert = step.state === 'alert';
          const isError = step.state === 'error';

          return (
            <li
              className={cx(
                'relative flex items-start gap-3',
                showGridConnectors && 'sm:flex-col sm:items-center sm:text-center',
              )}
              key={step.id}
            >
              {showGridConnectors && index > 0 ? (
                <span
                  aria-hidden="true"
                  className={cx(
                    'hidden h-0.5 w-[calc(100%-2rem)] sm:absolute sm:right-[calc(50%+1rem)] sm:top-3.5 sm:block',
                    done || current || isAlert ? 'bg-primary' : 'bg-border-subtle',
                  )}
                />
              ) : null}

              {showGridConnectors && index < steps.length - 1 ? (
                <span
                  aria-hidden="true"
                  className={cx(
                    'absolute left-3.5 top-7 h-[calc(100%+0.5rem)] w-px sm:hidden',
                    done ? 'bg-primary' : 'bg-border-subtle',
                  )}
                />
              ) : null}

              <span
                className={cx(
                  'relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full border transition-colors duration-150',
                  isError
                    ? 'border-error bg-error-container text-on-error-container'
                    : isAlert
                      ? 'border-warning bg-warning-subtle text-warning-foreground'
                      : done
                        ? 'border-primary bg-primary text-on-primary'
                        : current
                          ? 'border-primary bg-primary-subtle text-primary ring-2 ring-primary/18'
                          : 'border-border bg-surface-container-lowest text-on-surface-variant',
                )}
              >
                {isAlert || isError ? (
                  <AlertCircleIcon aria-hidden="true" size={14} />
                ) : done ? (
                  <CheckIcon aria-hidden="true" size={13} strokeWidth="2.5" />
                ) : (
                  <span
                    className={cx(
                      'size-2 rounded-full',
                      current ? 'bg-primary' : 'bg-border-strong/50',
                    )}
                  />
                )}
              </span>

              <div className="min-w-0">
                <p
                  className={cx(
                    'm-0 text-caption sm:text-body-sm',
                    done || current || isError || isAlert
                      ? 'font-semibold text-on-surface'
                      : 'font-medium text-on-surface-variant',
                  )}
                >
                  {step.label}
                </p>
                {step.meta ? (
                  <p className="m-0 text-caption tabular-nums text-on-surface-variant">
                    {step.meta}
                  </p>
                ) : null}
                {step.description ? (
                  <p className="m-0 mt-0.5 text-caption text-on-surface-variant/85">
                    {step.description}
                  </p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    );
  }

  const activeIndex = Math.max(
    0,
    steps.findIndex((step) => step.state === 'current'),
  );
  const progressFraction = steps.length > 0 ? (activeIndex + 1) / steps.length : 0;
  const progressPercent = Math.round(progressFraction * 100);
  const activeStep = steps[activeIndex];

  return (
    <nav aria-label={ariaLabel} className={cx('space-y-3', className)}>
      {/* Mobile concise progress label */}
      <div className="flex items-center justify-between text-caption sm:hidden">
        <span className="font-semibold text-on-surface">
          Step {activeIndex + 1} of {steps.length} · {activeStep?.label}
        </span>
        <span className="tabular-nums text-on-surface-variant">{progressPercent}%</span>
      </div>

      {/* Desktop horizontal step pills */}
      <LayoutGroup id={`${groupId}-progress-steps`}>
        <ol
          className="hidden gap-2 sm:grid"
          style={{ gridTemplateColumns: `repeat(${Math.max(1, steps.length)}, minmax(0, 1fr))` }}
        >
          {steps.map((step, index) => {
            const isActive = step.state === 'current';
            const isCompleted = step.state === 'done';
            const canJump = Boolean(
              !disabled && onSelectStep && (step.interactive ?? isCompleted),
            );

            return (
              <li className="min-w-0" key={step.id}>
                <button
                  aria-current={isActive ? 'step' : undefined}
                  className={cx(
                    'group relative flex w-full items-center gap-2.5 rounded-full px-2 py-1.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                    canJump ? 'cursor-pointer hover:bg-surface-container-low' : 'cursor-default',
                  )}
                  disabled={!canJump}
                  onClick={() => canJump && onSelectStep?.(step.id)}
                  type="button"
                >
                  {isActive ? (
                    <MotionIndicator
                      className="rounded-full bg-surface-container-low/85"
                      layoutId={`${groupId}-active-pill`}
                    />
                  ) : null}
                  <span
                    aria-hidden="true"
                    className={cx(
                      'relative z-10 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums transition-colors duration-150',
                      isActive
                        ? 'bg-primary text-white'
                        : isCompleted
                          ? 'bg-primary-fixed text-primary'
                          : 'bg-surface-container text-on-surface-variant',
                    )}
                  >
                    {isCompleted ? (
                      <CheckIcon className="checkout-check-pop" size={12} strokeWidth="2.75" />
                    ) : (
                      index + 1
                    )}
                  </span>
                  <span
                    className={cx(
                      'relative z-10 truncate text-body-sm transition-colors duration-150',
                      isActive
                        ? 'font-semibold text-on-surface'
                        : isCompleted
                          ? 'font-medium text-on-surface group-hover:text-primary'
                          : 'text-on-surface-variant',
                    )}
                  >
                    {step.label}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </LayoutGroup>

      {/* GPU-composited progress track */}
      <div
        aria-hidden="true"
        className="h-1 w-full overflow-hidden rounded-full bg-surface-container"
      >
        <m.div
          animate={{ scaleX: progressFraction }}
          className="h-full w-full origin-left rounded-full bg-primary"
          initial={false}
          transition={MAEVELLE_INDICATOR_SPRING}
        />
      </div>
    </nav>
  );
}
