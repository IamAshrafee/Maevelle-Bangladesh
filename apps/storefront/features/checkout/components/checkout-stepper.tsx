'use client';

import {
  ProgressStepper,
  type ProgressStepItem,
} from '@/components/ui/progress-stepper';

export type CheckoutStepId = 'account' | 'delivery' | 'payment';

const checkoutSteps: readonly { readonly id: CheckoutStepId; readonly label: string }[] = [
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
  const activeIndex = checkoutSteps.findIndex((step) => step.id === activeStep);

  const items: ProgressStepItem[] = checkoutSteps.map((step, index) => {
    const isActive = step.id === activeStep;
    const isCompleted = completedSteps.has(step.id) && !isActive;
    const canJump = !disabled && (isCompleted || index < activeIndex);
    return {
      id: step.id,
      label: step.label,
      state: isActive ? 'current' : isCompleted ? 'done' : 'upcoming',
      interactive: canJump,
    };
  });

  return (
    <ProgressStepper
      ariaLabel="Checkout progress"
      disabled={disabled}
      onSelectStep={(stepId) => onSelectStep(stepId as CheckoutStepId)}
      steps={items}
      variant="bar"
    />
  );
}
