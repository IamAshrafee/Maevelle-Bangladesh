'use client';

import {
  ArrowLeftRight,
  CheckCircle2,
  ClipboardCopy,
  Gift,
  Hand,
  PackagePlus,
  PauseCircle,
  Phone,
  PhoneCall,
  PlayCircle,
  Printer,
  Store,
  XCircle,
} from 'lucide-react';

import type { OrderWorkspaceDto } from '@maevelle/contracts';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from '@/components/ui/toast';

import { ConfirmOrderDialog } from '../confirm-order-dialog';
import { CompleteOrderDialog } from '../complete-order-dialog';

import { buildOrderSummaryText, buildTelHref, orderDisplayRef } from './order-formatters';

interface OrderMobileActionBarProps {
  readonly order: OrderWorkspaceDto;
  readonly onRefresh: () => void;
  readonly onConfirmed: (feedback?: {
    orderMessage: string;
    smsEffect: string;
    tone: 'success' | 'warning' | 'info';
  }) => void;
  readonly onStaleConflict?: (() => void) | undefined;
  readonly onMarkPickupReady: () => void;
  readonly onOpenHandover: () => void;
  readonly onOpenFulfillment: () => void;
  readonly onOpenVerify: () => void;
  readonly onOpenGiftSheet: () => void;
  readonly onOpenPickupEdit: () => void;
  readonly onOpenConvertMethod: () => void;
  readonly onOpenComplete: () => void;
  readonly onOpenHold: () => void;
  readonly onOpenCancel: () => void;
  readonly onResume: () => void;
  readonly onPrintInvoice: () => void;
  readonly onPrintGiftSlip: () => void;
}

export function OrderMobileActionBar({
  order,
  onRefresh,
  onConfirmed,
  onStaleConflict,
  onMarkPickupReady,
  onOpenHandover,
  onOpenFulfillment,
  onOpenVerify,
  onOpenGiftSheet,
  onOpenPickupEdit,
  onOpenConvertMethod,
  onOpenComplete,
  onOpenHold,
  onOpenCancel,
  onResume,
  onPrintInvoice,
  onPrintGiftSlip,
}: OrderMobileActionBarProps) {
  const isPickup = order.deliveryMethod === 'CUSTOMER_PICKUP';
  const telHref = buildTelHref(order.customer.phone, order.customer.piiMasked);
  const { capabilities, permissions } = order;

  const renderPrimary = () => {
    const ref = orderDisplayRef(order);
    if (permissions.canManageOrders && capabilities.canConfirm) {
      return (
        <ConfirmOrderDialog
          orderId={order.id}
          orderNumber={ref}
          currentVersion={order.version}
          overallRiskLevel={order.risk?.overallRiskLevel}
          recommendation={order.risk?.recommendation}
          deliveryMethod={order.deliveryMethod}
          triggerClassName="min-h-11 flex-1"
          onConfirmed={(feedback) => onConfirmed(feedback)}
          onStaleConflict={onStaleConflict}
          onOpenVerification={onOpenVerify}
        />
      );
    }
    if (permissions.canManageOrders && capabilities.canResume) {
      return (
        <Button type="button" className="min-h-11 flex-1" onClick={onResume}>
          <PlayCircle className="mr-1.5 size-4" aria-hidden="true" />
          Resume Order
        </Button>
      );
    }
    if (isPickup && capabilities.canMarkPickupReady && permissions.canManageFulfillment) {
      return (
        <Button type="button" className="min-h-11 flex-1" onClick={onMarkPickupReady}>
          <PackagePlus className="mr-1.5 size-4" aria-hidden="true" />
          Mark Ready
        </Button>
      );
    }
    if (
      isPickup &&
      capabilities.canHandOverPickup &&
      (permissions.canDispatchDelivery || permissions.canDispatchFulfillment)
    ) {
      return (
        <Button type="button" className="min-h-11 flex-1" onClick={onOpenHandover}>
          <Hand className="mr-1.5 size-4" aria-hidden="true" />
          Hand Over
        </Button>
      );
    }
    if (
      !isPickup &&
      capabilities.canCreateFulfillment &&
      permissions.canManageFulfillment
    ) {
      return (
        <Button type="button" className="min-h-11 flex-1" onClick={onOpenFulfillment}>
          <PackagePlus className="mr-1.5 size-4" aria-hidden="true" />
          Create Fulfillment
        </Button>
      );
    }
    if (permissions.canManageOrders && capabilities.canComplete && order.deliveryStatus === 'DELIVERED') {
      return (
        <CompleteOrderDialog
          orderId={order.id}
          orderNumber={ref}
          onCompleted={onRefresh}
          trigger={
            <Button type="button" className="min-h-11 flex-1">
              <CheckCircle2 className="mr-1.5 size-4" aria-hidden="true" />
              Complete Order
            </Button>
          }
        />
      );
    }
    return (
      <Button type="button" variant="outline" className="min-h-11 flex-1" onClick={onPrintInvoice}>
        <Printer className="mr-1.5 size-4" aria-hidden="true" />
        Print Invoice
      </Button>
    );
  };

  return (
    <div
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/90 px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] backdrop-blur-md sm:hidden print:hidden"
      role="region"
      aria-label="Quick order actions"
    >
      <div className="flex items-center gap-2">
        {renderPrimary()}

        {telHref ? (
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="min-h-11 min-w-11 shrink-0"
            aria-label="Call customer"
            nativeButton={false}
            render={<a href={telHref} />}
          >
            <Phone className="size-4" aria-hidden="true" />
          </Button>
        ) : null}

        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button type="button" variant="outline" className="min-h-11 shrink-0 px-3">
                More
              </Button>
            }
          />
          <DropdownMenuContent align="end" side="top" className="w-56">
            {permissions.canManageOrders && capabilities.canRecordVerification ? (
              <DropdownMenuItem onClick={onOpenVerify}>
                <PhoneCall className="mr-2 size-4" aria-hidden="true" />
                Log Verification
              </DropdownMenuItem>
            ) : null}
            {capabilities.canHandOverPickup &&
            (permissions.canDispatchDelivery || permissions.canDispatchFulfillment) ? (
              <DropdownMenuItem onClick={onOpenHandover}>
                <Hand className="mr-2 size-4" aria-hidden="true" />
                Pickup Handover
              </DropdownMenuItem>
            ) : null}
            {permissions.canManageOrders && capabilities.canEditPickupDetails ? (
              <DropdownMenuItem onClick={onOpenPickupEdit}>
                <Store className="mr-2 size-4" aria-hidden="true" />
                Edit Pickup Details
              </DropdownMenuItem>
            ) : null}
            {permissions.canManageOrders && capabilities.canEditGift ? (
              <DropdownMenuItem onClick={onOpenGiftSheet}>
                <Gift className="mr-2 size-4" aria-hidden="true" />
                {order.isGift ? 'Edit Gift Options' : 'Mark as Gift'}
              </DropdownMenuItem>
            ) : null}
            {permissions.canManageOrders &&
            (capabilities.canConvertToPickup || capabilities.canConvertToHomeDelivery) ? (
              <DropdownMenuItem onClick={onOpenConvertMethod}>
                <ArrowLeftRight className="mr-2 size-4" aria-hidden="true" />
                {isPickup ? 'Switch to Delivery' : 'Switch to Pickup'}
              </DropdownMenuItem>
            ) : null}
            {permissions.canManageOrders &&
            capabilities.canComplete &&
            order.deliveryStatus !== 'DELIVERED' ? (
              <DropdownMenuItem onClick={onOpenComplete}>
                <CheckCircle2 className="mr-2 size-4" aria-hidden="true" />
                Complete Order Manually
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onClick={onPrintInvoice}>
              <Printer className="mr-2 size-4" aria-hidden="true" />
              Print Invoice
            </DropdownMenuItem>
            {order.isGift ? (
              <DropdownMenuItem onClick={onPrintGiftSlip}>
                <Printer className="mr-2 size-4" aria-hidden="true" />
                Print Gift Slip
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(buildOrderSummaryText(order));
                  toast.add({ title: 'Summary copied', type: 'success' });
                } catch {
                  toast.add({ title: 'Clipboard unavailable', type: 'error' });
                }
              }}
            >
              <ClipboardCopy className="mr-2 size-4" aria-hidden="true" />
              Copy Summary
            </DropdownMenuItem>
            {permissions.canManageOrders && capabilities.canHold ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onOpenHold}>
                  <PauseCircle className="mr-2 size-4" aria-hidden="true" />
                  Place on Hold
                </DropdownMenuItem>
              </>
            ) : null}
            {permissions.canManageOrders && capabilities.canCancel ? (
              <DropdownMenuItem
                onClick={onOpenCancel}
                className="text-destructive focus:text-destructive"
              >
                <XCircle className="mr-2 size-4" aria-hidden="true" />
                Cancel Order
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
