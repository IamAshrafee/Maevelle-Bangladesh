'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Check, Copy, ExternalLink } from 'lucide-react';
import type { DeliveryDto } from '@maevelle/contracts';

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { formatDeliveryMoney } from '../delivery-formatters';

interface DeliveryCommercialCardProps {
  readonly delivery: DeliveryDto;
}

export function DeliveryCommercialCard({ delivery }: DeliveryCommercialCardProps) {
  const carrier =
    delivery.manualCarrierName ||
    (delivery.activeBooking?.providerCode === 'PATHAO'
      ? 'Pathao Courier'
      : delivery.activeBooking?.providerCode === 'STEADFAST'
        ? 'Steadfast Courier'
        : delivery.activeBooking?.providerCode) ||
    'Unassigned';

  const tracking =
    delivery.activeBooking?.externalConsignmentId ||
    delivery.trackingReference ||
    delivery.activeBooking?.trackingNumber ||
    null;

  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (!tracking) return;
    void navigator.clipboard.writeText(tracking);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <TooltipProvider>
      <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-border bg-muted/20 p-3 text-xs">
        <div>
          <span className="text-muted-foreground text-[11px] block">Commercial Order</span>
          <p className="font-semibold mt-0.5 font-mono">
            <Link
              href={`/orders/${delivery.orderId}`}
              className="text-primary hover:underline inline-flex items-center gap-1"
            >
              {delivery.orderNumber}
              <ExternalLink className="size-2.5 opacity-60" />
            </Link>
          </p>
        </div>

        <div>
          <span className="text-muted-foreground text-[11px] block">Fulfillment</span>
          <p className="font-semibold mt-0.5 font-mono">
            <Link
              href={`/fulfillments?selected=${delivery.fulfillmentId}`}
              className="text-primary hover:underline inline-flex items-center gap-1"
            >
              {delivery.fulfillmentNumber}
              <ExternalLink className="size-2.5 opacity-60" />
            </Link>
          </p>
        </div>

        <div>
          <span className="text-muted-foreground text-[11px] block">COD to Collect</span>
          <p className="font-bold text-foreground mt-0.5 tabular-nums font-mono">
            {delivery.cod.required
              ? formatDeliveryMoney(delivery.cod.expectedAmount, delivery.cod.currency)
              : '0 ৳ (Prepaid)'}
          </p>
        </div>

        <div>
          <span className="text-muted-foreground text-[11px] block">Carrier / Consignment</span>
          <div className="mt-0.5">
            <p className="font-semibold text-foreground truncate text-xs">{carrier}</p>
            {tracking ? (
              <div className="flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
                <span className="truncate max-w-28">{tracking}</span>
                <Tooltip>
                  <TooltipTrigger render={<span />}>
                    <button
                      type="button"
                      onClick={handleCopy}
                      className="p-0.5 rounded text-muted-foreground hover:text-foreground transition-colors"
                      aria-label="Copy consignment reference"
                    >
                      {copied ? (
                        <Check className="size-3 text-success stroke-[2.5]" />
                      ) : (
                        <Copy className="size-3" />
                      )}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="text-[11px]">
                    {copied ? 'Copied!' : `Copy: ${tracking}`}
                  </TooltipContent>
                </Tooltip>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
}
