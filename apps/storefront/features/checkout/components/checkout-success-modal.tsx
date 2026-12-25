'use client';

import { useRouter } from 'next/navigation';

import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { HeartIcon, VerifiedIcon } from '@/components/ui/icons';
import type { PlacedOrderSummary } from '../types';

export interface CheckoutSuccessModalProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly orderSummary: PlacedOrderSummary | null;
}

export function CheckoutSuccessModal({
  isOpen,
  onClose,
  orderSummary,
}: CheckoutSuccessModalProps) {
  const router = useRouter();

  return (
    <BottomSheet
      ariaLabel={orderSummary ? `Order placed for ${orderSummary.customerName}` : 'Order placed'}
      contentClassName="px-6 pt-4 pb-2"
      desktopVariant="center"
      footer={
        orderSummary ? (
          <div className="flex w-full flex-col gap-2">
            <Button
              className="w-full rounded-full"
              onClick={() => {
                onClose();
                router.push('/');
              }}
              variant="primary"
            >
              <span>Continue Shopping</span>
              <VerifiedIcon size={16} />
            </Button>

            <Button
              className="w-full rounded-full"
              onClick={() => {
                onClose();
                router.push('/orders');
              }}
              variant="tonal"
            >
              Track Order Status
            </Button>
          </div>
        ) : undefined
      }
      isOpen={isOpen && Boolean(orderSummary)}
      onClose={onClose}
      showCloseButton={false}
      size="sm"
    >
      {orderSummary ? (
        <div className="flex flex-col items-center text-center">
          {/* Heart Icon Circle */}
          <div className="mb-3 flex size-16 items-center justify-center rounded-full bg-secondary-fixed text-primary">
            <HeartIcon className="animate-pulse motion-reduce:animate-none" filled size={32} />
          </div>

          {/* Header */}
          <span className="font-sans text-[11px] font-bold uppercase tracking-widest text-secondary">
            Dhanyabad! Order Placed
          </span>
          <h3 className="mt-1 font-serif text-2xl font-semibold text-on-surface">
            Thank you, {orderSummary.customerName}
          </h3>
          <p className="mt-2 text-xs leading-relaxed text-on-surface-variant">
            Your Maevelle bespoke parcel{' '}
            <span className="font-mono font-bold text-primary">{orderSummary.orderId}</span> has
            been received. Our team will verify shortly via SMS.
          </p>

          {/* Order Details Breakdown Box */}
          <div className="my-4 flex w-full flex-col gap-1.5 rounded-xl border border-border-subtle bg-surface-container-low p-3.5 text-left text-xs text-on-surface-variant">
            <div className="flex justify-between gap-3">
              <span>Delivery Mode:</span>
              <span className="text-right font-semibold text-on-surface">
                {orderSummary.deliveryZoneLabel}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span>Payment Method:</span>
              <span className="text-right font-semibold text-on-surface">
                {orderSummary.paymentMethodLabel}
              </span>
            </div>
            {orderSummary.transactionId ? (
              <div className="flex items-center justify-between gap-3">
                <span>Transaction ID:</span>
                <span className="rounded bg-secondary-fixed/50 px-2 py-0.5 text-right font-mono text-[11px] font-bold text-primary">
                  {orderSummary.transactionId}
                </span>
              </div>
            ) : null}
            <div className="my-1 h-px w-full bg-border-subtle" />
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-semibold text-on-surface">Total BDT:</span>
              <span className="text-base font-bold tabular-nums text-primary">
                {orderSummary.totalFormatted}
              </span>
            </div>
          </div>
        </div>
      ) : null}
    </BottomSheet>
  );
}
