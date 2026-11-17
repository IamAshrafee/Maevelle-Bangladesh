'use client';

import React from 'react';
import { AlertTriangle, CheckCircle2, RotateCcw, Truck } from 'lucide-react';
import type { DeliveryDto } from '@maevelle/contracts';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Spinner } from '@/components/ui/spinner';

export type DeliveryConfirmActionType = 'dispatch' | 'delivered' | 'failed' | 'initiate-rto';

interface ConfirmDeliveryActionDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly action: DeliveryConfirmActionType | null;
  readonly delivery: DeliveryDto | null;
  readonly onConfirm: () => Promise<void>;
  readonly loading: boolean;
}

interface ActionConfig {
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  readonly variant: 'default' | 'destructive';
  readonly icon: React.ReactNode;
}

function getActionConfig(action: DeliveryConfirmActionType, deliveryNumber: string): ActionConfig {
  switch (action) {
    case 'delivered':
      return {
        title: 'Confirm Customer Delivery',
        description: `Are you sure you want to mark shipment ${deliveryNumber} as successfully delivered? This action is immutable, recognizes Cost of Goods Sold (COGS) in the financial ledger, and completes fulfillment.`,
        confirmLabel: 'Confirm Delivery',
        variant: 'default',
        icon: <CheckCircle2 className="size-5 text-success" />,
      };
    case 'failed':
      return {
        title: 'Mark Delivery as Failed',
        description: `Record that carrier delivery for ${deliveryNumber} could not be completed? This terminal status unlocks Return-to-Origin (RTO) reverse logistics and marks consignment as failed.`,
        confirmLabel: 'Mark as Failed',
        variant: 'destructive',
        icon: <AlertTriangle className="size-5 text-destructive" />,
      };
    case 'initiate-rto':
      return {
        title: 'Initiate Return-to-Origin (RTO)',
        description: `Initiate physical reverse transit for ${deliveryNumber} back to warehouse? Reverse parcel intake, grading, and inventory restocking will be tracked in Returns & RTO.`,
        confirmLabel: 'Initiate RTO',
        variant: 'destructive',
        icon: <RotateCcw className="size-5 text-destructive" />,
      };
    case 'dispatch':
    default:
      return {
        title: 'Record Carrier Handover',
        description: `Confirm physical parcel handover of ${deliveryNumber} to the courier rider? This transitions shipment to Handed Over and begins in-transit tracking.`,
        confirmLabel: 'Confirm Handover',
        variant: 'default',
        icon: <Truck className="size-5 text-primary" />,
      };
  }
}

export function ConfirmDeliveryActionDialog({
  open,
  onOpenChange,
  action,
  delivery,
  onConfirm,
  loading,
}: ConfirmDeliveryActionDialogProps) {
  if (!action || !delivery) return null;

  const config = getActionConfig(action, delivery.deliveryNumber);

  const handleAction = async (e: React.MouseEvent) => {
    e.preventDefault();
    if (loading) return;
    await onConfirm();
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent size="default">
        <AlertDialogHeader>
          <AlertDialogMedia>{config.icon}</AlertDialogMedia>
          <AlertDialogTitle>{config.title}</AlertDialogTitle>
          <AlertDialogDescription>{config.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={loading}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant={config.variant}
            onClick={handleAction}
            disabled={loading}
          >
            {loading ? <Spinner className="size-4 mr-1.5" /> : null}
            {config.confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
