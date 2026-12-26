'use client';

import { CopyButton } from '@/components/ui/copy-button';

export function CopyOrderButton({ orderNumber }: { readonly orderNumber: string }) {
  return (
    <CopyButton
      ariaLabel={`Copy order number ${orderNumber}`}
      copiedLabel={
        <>
          <span className="font-mono tabular-nums" translate="no">
            Order {orderNumber}
          </span>
          <span className="text-success">· Copied</span>
        </>
      }
      label={
        <span className="font-mono tabular-nums" translate="no">
          Order {orderNumber}
        </span>
      }
      shape="pill"
      size="sm"
      toastMessage="Order number copied"
      value={orderNumber}
      variant="tonal"
    />
  );
}
