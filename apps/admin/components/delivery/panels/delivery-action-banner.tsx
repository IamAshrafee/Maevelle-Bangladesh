'use client';

import React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  HelpCircle,
  PackageCheck,
  RotateCcw,
  Route,
  Truck,
  XCircle,
} from 'lucide-react';
import type { DeliveryDto } from '@maevelle/contracts';

import { Button } from '@/components/ui/button';

interface DeliveryActionBannerProps {
  readonly delivery: DeliveryDto;
  readonly busy: boolean;
  readonly onOpenPathao: () => void;
  readonly onOpenManual: () => void;
  readonly onOpenReconcile: () => void;
  readonly onOpenCancelBooking: () => void;
  readonly onOpenAttempt: () => void;
  readonly onRequestAction: (action: 'dispatch' | 'delivered' | 'failed' | 'initiate-rto') => void;
}

export function DeliveryActionBanner({
  delivery,
  busy,
  onOpenPathao,
  onOpenManual,
  onOpenReconcile,
  onOpenCancelBooking,
  onOpenAttempt,
  onRequestAction,
}: DeliveryActionBannerProps) {
  // 1. Needs Booking
  if (delivery.operationalStatus === 'READY') {
    return (
      <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 space-y-2">
        <div>
          <p className="font-semibold text-primary flex items-center gap-1.5 text-xs">
            <Truck className="size-3.5" /> Courier Booking Required
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Choose between automated Pathao booking (with instant consignment & tracking) or record an offline carrier.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button size="sm" onClick={onOpenPathao} className="gap-1.5">
            <Truck className="size-3.5" /> Book with Pathao
          </Button>
          <Button size="sm" variant="outline" onClick={onOpenManual} className="gap-1.5">
            Record Manual Carrier
          </Button>
        </div>
      </div>
    );
  }

  // 2. Ambiguous booking outcome
  if (
    delivery.operationalStatus === 'BOOKING' &&
    delivery.activeBooking?.status === 'UNKNOWN_OUTCOME'
  ) {
    return (
      <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 space-y-2">
        <div className="flex items-start gap-2">
          <HelpCircle className="size-4 text-warning shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-warning text-xs">
              Provider Outcome Reconciling / Unknown
            </p>
            <p className="text-[11px] text-warning/80 mt-0.5">
              The courier server timed out or returned an ambiguous status. To prevent duplicate parcels, check your courier portal before taking action.
            </p>
          </div>
        </div>
        <Button size="sm" variant="secondary" onClick={onOpenReconcile} className="gap-1.5 w-fit">
          Reconcile Booking Outcome
        </Button>
      </div>
    );
  }

  // 3. Booked -> Awaiting Handover
  if (delivery.operationalStatus === 'BOOKED') {
    return (
      <div className="rounded-lg border border-info/20 bg-info/10 p-3 space-y-2">
        <div>
          <p className="font-semibold text-info flex items-center gap-1.5 text-xs">
            <PackageCheck className="size-3.5" /> Consignment Booked — Awaiting Handover
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Consignment #{' '}
            <strong className="font-mono text-foreground">
              {delivery.activeBooking?.externalConsignmentId || delivery.trackingReference || '—'}
            </strong>
            . Confirm physical handover once parcel is given to the pickup rider.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            size="sm"
            disabled={busy}
            onClick={() => onRequestAction('dispatch')}
            className="gap-1.5"
          >
            <Truck className="size-3.5" /> Record Handover to Carrier
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={onOpenCancelBooking}
            className="gap-1.5"
          >
            Cancel Booking
          </Button>
        </div>
      </div>
    );
  }

  // 4. In Transit / Active Delivery
  if (['HANDED_OVER', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'].includes(delivery.operationalStatus)) {
    return (
      <div className="rounded-lg border bg-muted/20 p-3 space-y-2">
        <p className="font-semibold text-foreground text-xs flex items-center gap-1.5">
          <Route className="size-3.5 text-primary" /> Delivery Progress Actions
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            size="sm"
            variant="default"
            disabled={busy}
            onClick={() => onRequestAction('delivered')}
            className="gap-1.5 bg-success hover:bg-success/90 text-success-foreground"
          >
            <CheckCircle2 className="size-3.5" /> Mark Delivered
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={onOpenAttempt}
            className="gap-1.5"
          >
            <Clock className="size-3.5" /> Log Attempt
          </Button>
          <Button
            size="sm"
            variant="destructive"
            disabled={busy}
            onClick={() => onRequestAction('failed')}
            className="gap-1.5"
          >
            <XCircle className="size-3.5" /> Mark Delivery Failed
          </Button>
        </div>
      </div>
    );
  }

  // 5. Failed -> Ready for RTO
  if (delivery.operationalStatus === 'FAILED') {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 space-y-2">
        <div className="flex items-start gap-2">
          <AlertTriangle className="size-4 text-destructive shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-destructive text-xs">
              Delivery Failed — Ready for RTO
            </p>
            <p className="text-[11px] text-destructive/80 mt-0.5">
              Initiate Return-to-Origin to track the physical reverse parcel back to the warehouse for inspection and restocking.
            </p>
          </div>
        </div>
        <Button
          size="sm"
          variant="destructive"
          disabled={busy}
          onClick={() => onRequestAction('initiate-rto')}
          className="gap-1.5"
        >
          <RotateCcw className="size-3.5" /> Initiate RTO (Return to Origin)
        </Button>
      </div>
    );
  }

  // 6. RTO In Progress
  if (['RTO_INITIATED', 'RETURNING', 'RETURNED_TO_ORIGIN'].includes(delivery.operationalStatus)) {
    return (
      <div className="rounded-lg border border-primary/20 bg-primary/10 p-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <RotateCcw className="size-4 text-primary shrink-0" />
          <div>
            <p className="font-semibold text-primary text-xs">
              RTO Reverse Logistics Active
            </p>
            <p className="text-[11px] text-muted-foreground">
              Reverse parcel is returning. Warehouse receipt and inspection are managed in Returns.
            </p>
          </div>
        </div>
        <Button
          render={<Link href={`/rto?search=${delivery.deliveryNumber}`} />}
          size="xs"
          variant="outline"
          className="shrink-0 gap-1"
        >
          Open RTO <ArrowRight className="size-3" />
        </Button>
      </div>
    );
  }

  return null;
}
