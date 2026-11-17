'use client';

import React from 'react';
import Link from 'next/link';
import { ExternalLink } from 'lucide-react';
import type { DeliveryDto } from '@maevelle/contracts';

import { formatDeliveryMoney } from '../delivery-formatters';

interface DeliveryCommercialCardProps {
  readonly delivery: DeliveryDto;
}

export function DeliveryCommercialCard({ delivery }: DeliveryCommercialCardProps) {
  const carrier =
    delivery.manualCarrierName || delivery.activeBooking?.providerCode || 'Unassigned';

  return (
    <div className="grid grid-cols-2 gap-2 rounded-lg border bg-muted/20 p-3 text-xs">
      <div>
        <span className="text-muted-foreground text-[11px]">Commercial Order:</span>
        <p className="font-semibold mt-0.5 font-mono">
          <Link
            href={`/orders/${delivery.orderId}`}
            className="text-primary hover:underline inline-flex items-center gap-1"
          >
            {delivery.orderNumber}
            <ExternalLink className="size-3" />
          </Link>
        </p>
      </div>
      <div>
        <span className="text-muted-foreground text-[11px]">Fulfillment:</span>
        <p className="font-semibold mt-0.5 font-mono">
          <Link
            href={`/fulfillments?selected=${delivery.fulfillmentId}`}
            className="text-primary hover:underline inline-flex items-center gap-1"
          >
            {delivery.fulfillmentNumber}
            <ExternalLink className="size-3" />
          </Link>
        </p>
      </div>
      <div>
        <span className="text-muted-foreground text-[11px]">COD to Collect:</span>
        <p className="font-bold text-foreground mt-0.5 tabular-nums font-mono">
          {delivery.cod.required
            ? formatDeliveryMoney(delivery.cod.expectedAmount, delivery.cod.currency)
            : '0 ৳ (Prepaid)'}
        </p>
      </div>
      <div>
        <span className="text-muted-foreground text-[11px]">Carrier / Consignment:</span>
        <p className="font-semibold text-foreground mt-0.5 truncate">
          {carrier}
        </p>
      </div>
    </div>
  );
}
