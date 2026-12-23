'use client';

import { checkoutDeliveryAreas, type CheckoutDeliveryInput } from '@maevelle/contracts';
import { CheckIcon } from '@/components/ui/icons';

function areaLabel(id: string): string {
  if (id === checkoutDeliveryAreas.dhaka.id) return 'Inside Dhaka City';
  if (id === checkoutDeliveryAreas.nationwide.id) return 'Outside Dhaka';
  return 'Saved delivery area';
}

export function CheckoutStepSummaryChip({
  delivery,
  onEditAccount,
  onEditDelivery,
  disabled = false,
}: {
  readonly delivery: CheckoutDeliveryInput;
  readonly onEditAccount: () => void;
  readonly onEditDelivery: () => void;
  readonly disabled?: boolean;
}) {
  return (
    <div className="divide-y divide-border-subtle rounded-2xl border border-border-subtle bg-surface-container-lowest">
      <div className="flex items-start justify-between gap-3 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-start gap-2.5">
          <span
            aria-hidden="true"
            className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary-fixed/60 text-primary"
          >
            <CheckIcon size={11} strokeWidth="3" />
          </span>
          <div className="min-w-0 text-body-sm">
            <span className="text-caption text-on-surface-variant">Contact</span>
            <p className="break-words font-medium text-on-surface">
              {delivery.recipientName} ·{' '}
              <span className="whitespace-nowrap tabular-nums text-on-surface-variant">
                {delivery.mobile}
              </span>
            </p>
            {delivery.email && (
              <p className="break-words text-caption text-on-surface-variant">
                Confirmation email: {delivery.email}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={onEditAccount}
          className="shrink-0 text-caption font-semibold text-primary underline-offset-4 hover:underline disabled:opacity-50"
        >
          Edit
        </button>
      </div>

      <div className="flex items-start justify-between gap-3 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-start gap-2.5">
          <span
            aria-hidden="true"
            className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary-fixed/60 text-primary"
          >
            <CheckIcon size={11} strokeWidth="3" />
          </span>
          <div className="min-w-0 text-body-sm">
            <span className="text-caption text-on-surface-variant">Delivering to</span>
            <p className="break-words font-medium text-on-surface">
              {delivery.addressLine1}
              {delivery.addressLine2 ? `, ${delivery.addressLine2}` : ''} ·{' '}
              <span className="text-on-surface-variant">{areaLabel(delivery.geographyNodeId)}</span>
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={onEditDelivery}
          className="shrink-0 text-caption font-semibold text-primary underline-offset-4 hover:underline disabled:opacity-50"
        >
          Edit
        </button>
      </div>
    </div>
  );
}
