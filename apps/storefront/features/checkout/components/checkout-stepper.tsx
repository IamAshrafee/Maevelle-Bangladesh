'use client';

import { useId } from 'react';
import {
  LayoutGroup,
  MAEVELLE_INDICATOR_SPRING,
  MotionIndicator,
  m,
} from '@/components/motion/storefront-motion';
import { CheckIcon } from '@/components/ui/icons';

export type CheckoutStepId = 'account' | 'delivery' | 'payment';

const steps: readonly { readonly id: CheckoutStepId; readonly label: string }[] = [
  { id: 'account', label: 'Account' },
  { id: 'delivery', label: 'Delivery' },
  { id: 'payment', label: 'Payment' },
];

export function CheckoutStepper({
  activeStep,
  completedSteps,
  onSelectStep,
  disabled = false,
}: {
  readonly activeStep: CheckoutStepId;
  readonly completedSteps: ReadonlySet<CheckoutStepId>;
  readonly onSelectStep: (step: CheckoutStepId) => void;
  readonly disabled?: boolean;
}) {
  const stepperGroupId = useId();
  const activeIndex = steps.findIndex((step) => step.id === activeStep);
  const progressFraction = (activeIndex + 1) / steps.length;
  const progressPercent = progressFraction * 100;

  return (
    <nav aria-label="Checkout progress" className="space-y-3">
      {/* Mobile concise label + thin progress bar */}
      <div className="flex items-center justify-between text-caption sm:hidden">
        <span className="font-semibold text-on-surface">
          Step {activeIndex + 1} of {steps.length} · {steps[activeIndex]?.label}
        </span>
        <span className="tabular-nums text-on-surface-variant">
          {Math.round(progressPercent)}%
        </span>
      </div>

      {/* Desktop horizontal step track */}
      <LayoutGroup id={`${stepperGroupId}-checkout-steps`}>
        <ol className="hidden grid-cols-3 gap-2 sm:grid">
          {steps.map((step, index) => {
            const isActive = step.id === activeStep;
            const isCompleted = completedSteps.has(step.id) && !isActive;
            const canJump = !disabled && (isCompleted || index < activeIndex);

            return (
              <li key={step.id} className="min-w-0">
                <button
                  type="button"
                  disabled={!canJump}
                  aria-current={isActive ? 'step' : undefined}
                  onClick={() => canJump && onSelectStep(step.id)}
                  className={`group relative flex w-full items-center gap-2.5 rounded-full px-2 py-1.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${
                    canJump ? 'cursor-pointer hover:bg-surface-container-low' : 'cursor-default'
                  }`}
                >
                  {isActive ? (
                    <MotionIndicator
                      layoutId="checkout-step-active-pill"
                      className="rounded-full bg-surface-container-low/80"
                    />
                  ) : null}
                  <span
                    aria-hidden="true"
                    className={`relative z-10 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums transition-colors duration-150 ${
                      isActive
                        ? 'bg-primary text-white'
                        : isCompleted
                          ? 'bg-primary-fixed text-primary'
                          : 'bg-surface-container text-on-surface-variant'
                    }`}
                  >
                    {isCompleted ? (
                      <CheckIcon size={12} strokeWidth="2.75" className="checkout-check-pop" />
                    ) : (
                      index + 1
                    )}
                  </span>
                  <span
                    className={`relative z-10 truncate text-body-sm transition-colors duration-150 ${
                      isActive
                        ? 'font-semibold text-on-surface'
                        : isCompleted
                          ? 'font-medium text-on-surface group-hover:text-primary'
                          : 'text-on-surface-variant'
                    }`}
                  >
                    {step.label}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </LayoutGroup>

      {/* GPU-composited scaleX progress bar shared across mobile & desktop */}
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
