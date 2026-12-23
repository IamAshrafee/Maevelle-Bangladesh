'use client';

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
  const activeIndex = steps.findIndex((step) => step.id === activeStep);
  const progressPercent = ((activeIndex + 1) / steps.length) * 100;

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
                className={`group flex w-full items-center gap-2.5 rounded-full px-2 py-1.5 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${
                  canJump ? 'cursor-pointer hover:bg-surface-container-low' : 'cursor-default'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums transition-colors duration-150 ${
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
                  className={`truncate text-body-sm transition-colors duration-150 ${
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

      {/* Smooth thin progress bar shared across mobile & desktop */}
      <div
        aria-hidden="true"
        className="h-1 w-full overflow-hidden rounded-full bg-surface-container"
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-300 ease-out"
          style={{ width: `${progressPercent}%` }}
        />
      </div>
    </nav>
  );
}
