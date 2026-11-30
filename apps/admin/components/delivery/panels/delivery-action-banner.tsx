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
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

interface DeliveryActionBannerProps {
  readonly delivery: DeliveryDto;
  readonly busy: boolean;
  readonly onOpenBooking?: (() => void) | undefined;
  readonly onOpenPathao?: (() => void) | undefined;
  readonly onOpenManual: () => void;
  readonly onOpenReconcile: () => void;
  readonly onOpenCancelBooking: () => void;
  readonly onOpenAttempt: () => void;
  readonly onRequestAction: (action: 'dispatch' | 'delivered' | 'failed' | 'initiate-rto') => void;
}

export function DeliveryActionBanner({
  delivery,
  busy,
  onOpenBooking,
  onOpenPathao,
  onOpenManual,
  onOpenReconcile,
  onOpenCancelBooking,
  onOpenAttempt,
  onRequestAction,
}: DeliveryActionBannerProps) {
  const handleOpenBooking = onOpenBooking ?? onOpenPathao;

  return (
    <TooltipProvider>
      {/* 1. Needs Courier Booking */}
      {delivery.operationalStatus === 'READY' ? (
        <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 space-y-2">
          <div>
            <p className="font-semibold text-primary flex items-center gap-1.5 text-xs">
              <Truck className="size-3.5" /> Courier Booking Required
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
              Assign an integrated courier (Pathao / Steadfast) or record an offline fleet rider to
              generate consignment tracking.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button size="sm" onClick={handleOpenBooking} className="gap-1.5 text-xs">
              <Truck className="size-3.5" /> Book with Courier
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={onOpenManual}
              className="gap-1.5 text-xs bg-card"
            >
              Record Manual Rider
            </Button>
          </div>
        </div>
      ) : null}

      {/* 2. Ambiguous booking outcome */}
      {delivery.operationalStatus === 'BOOKING' &&
      delivery.activeBooking?.status === 'UNKNOWN_OUTCOME' ? (
        <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 space-y-2">
          <div className="flex items-start gap-2">
            <HelpCircle className="size-4 text-warning shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-warning text-xs">
                Courier Outcome Unknown / Needs Verification
              </p>
              <p className="text-[11px] text-warning/90 mt-0.5 leading-snug">
                The courier API timed out or responded ambiguously. Check your courier merchant
                portal before retrying to prevent duplicate consignment fees.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={onOpenReconcile}
            className="gap-1.5 w-fit text-xs"
          >
            Reconcile Booking Outcome
          </Button>
        </div>
      ) : null}

      {/* 3. Booked -> Awaiting Handover to Rider */}
      {delivery.operationalStatus === 'BOOKED' ? (
        <div className="rounded-lg border border-info/20 bg-info/10 p-3 space-y-2">
          <div>
            <p className="font-semibold text-info flex items-center gap-1.5 text-xs">
              <PackageCheck className="size-3.5" /> Consignment Booked — Awaiting Handover
            </p>
            <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
              Consignment ID:{' '}
              <strong className="font-mono text-foreground font-semibold">
                {delivery.activeBooking?.externalConsignmentId ||
                  delivery.trackingReference ||
                  'Assigned'}
              </strong>
              . Hand parcel over to the pickup rider and confirm below.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Tooltip>
              <TooltipTrigger render={<span />}>
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => onRequestAction('dispatch')}
                  className="gap-1.5 text-xs"
                >
                  <Truck className="size-3.5" /> Confirm Rider Handover
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="text-xs">
                Marks shipment as Handed Over and begins customer-visible in-transit tracking
              </TooltipContent>
            </Tooltip>

            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={onOpenCancelBooking}
              className="gap-1.5 text-xs bg-card"
            >
              Cancel Booking
            </Button>
          </div>
        </div>
      ) : null}

      {/* 4. Active In-Transit / Delivery Progress */}
      {['HANDED_OVER', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'].includes(delivery.operationalStatus) ? (
        <div className="rounded-lg border border-border bg-card p-3 space-y-2 shadow-2xs">
          <p className="font-semibold text-foreground text-xs flex items-center gap-1.5">
            <Route className="size-3.5 text-primary" /> Delivery Progress Actions
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Tooltip>
              <TooltipTrigger render={<span />}>
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => onRequestAction('delivered')}
                  className="gap-1.5 bg-success hover:bg-success/90 text-success-foreground text-xs"
                >
                  <CheckCircle2 className="size-3.5" /> Mark Delivered
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="text-xs">
                Customer received the package. Recognizes COGS in accounting ledger.
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger render={<span />}>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={onOpenAttempt}
                  className="gap-1.5 text-xs"
                >
                  <Clock className="size-3.5" /> Log Attempt
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="text-xs">
                Log customer unavailable, phone unreachable, or reschedule request
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger render={<span />}>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => onRequestAction('failed')}
                  className="gap-1.5 text-xs"
                >
                  <XCircle className="size-3.5" /> Mark Failed
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="text-xs">
                Terminal delivery failure. Unlocks Return-to-Origin (RTO) workflow.
              </TooltipContent>
            </Tooltip>
          </div>
        </div>
      ) : null}

      {/* 5. Failed -> Ready for RTO */}
      {delivery.operationalStatus === 'FAILED' ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 space-y-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="size-4 text-destructive shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-destructive text-xs">
                Delivery Failed — Ready for Return to Origin
              </p>
              <p className="text-[11px] text-destructive/90 mt-0.5 leading-snug">
                The parcel could not be delivered. Initiate RTO to track the reverse package back to
                the warehouse for intake, inspection, and restocking.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="destructive"
            disabled={busy}
            onClick={() => onRequestAction('initiate-rto')}
            className="gap-1.5 text-xs"
          >
            <RotateCcw className="size-3.5" /> Initiate RTO (Return to Origin)
          </Button>
        </div>
      ) : null}

      {/* 6. RTO In Progress */}
      {['RTO_INITIATED', 'RETURNING', 'RETURNED_TO_ORIGIN'].includes(delivery.operationalStatus) ? (
        <div className="rounded-lg border border-primary/20 bg-primary/10 p-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <RotateCcw className="size-4 text-primary shrink-0" />
            <div className="min-w-0">
              <p className="font-semibold text-primary text-xs">RTO Reverse Logistics Active</p>
              <p className="text-[11px] text-muted-foreground truncate">
                Reverse parcel is returning. Warehouse receipt and grading are managed in Returns.
              </p>
            </div>
          </div>
          <Button
            render={<Link href={`/rto?search=${encodeURIComponent(delivery.deliveryNumber)}`} />}
            size="xs"
            variant="outline"
            className="shrink-0 gap-1 bg-card text-xs"
          >
            Open RTO <ArrowRight className="size-3" />
          </Button>
        </div>
      ) : null}
    </TooltipProvider>
  );
}
