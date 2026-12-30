'use client';

import { useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Gift,
  Hand,
  Loader2,
  MoreVertical,
  PackagePlus,
  PauseCircle,
  PhoneCall,
  PlayCircle,
  Printer,
  Store,
  Truck,
  XCircle,
} from 'lucide-react';

import type { OrderDetailDto, OrderWorkspaceDto } from '@maevelle/contracts';

import { CopyReference } from '@/components/copy-reference';
import { StatusBadge } from '@/components/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PageHeader } from '@/components/ui/page-shell';
import { RefreshButton } from '@/components/ui/refresh-button';
import { toast } from '@/components/ui/toast';
import { ApiRequestError, fetchApiData } from '@/lib/api';

import { ConfirmOrderDialog } from '../confirm-order-dialog';
import { ManageOrderTagsDialog } from '../manage-order-tags-dialog';

import {
  buildOrderSummaryText,
  channelLabel,
  formatOrderDateTime,
  orderDisplayRef,
} from './order-formatters';

interface OrderCommandHeaderProps {
  readonly order: OrderWorkspaceDto;
  readonly legacyOrder: OrderDetailDto;
  readonly isRefreshing: boolean;
  readonly onRefresh: () => void;
  readonly onStaleConflict: () => void;
  readonly onPrintInvoice: () => void;
  readonly onPrintGiftSlip: () => void;
  readonly onOpenGiftSheet: () => void;
  readonly onOpenPickupEdit: () => void;
  readonly onMarkPickupReady: () => void;
  readonly onOpenHandover: () => void;
  readonly onOpenFulfillment: () => void;
  readonly onOpenVerify: () => void;
  readonly onOpenConvertMethod: () => void;
  readonly onOpenComplete: () => void;
  readonly onOpenHold: () => void;
  readonly onOpenCancel: () => void;
  readonly onConfirmed: (feedback?: {
    orderMessage: string;
    smsEffect: string;
    tone: 'success' | 'warning' | 'info';
  }) => void;
}

export function OrderCommandHeader({
  order,
  legacyOrder,
  isRefreshing,
  onRefresh,
  onStaleConflict,
  onPrintInvoice,
  onPrintGiftSlip,
  onOpenGiftSheet,
  onOpenPickupEdit,
  onMarkPickupReady,
  onOpenHandover,
  onOpenFulfillment,
  onOpenVerify,
  onOpenConvertMethod,
  onOpenComplete,
  onOpenHold,
  onOpenCancel,
  onConfirmed,
}: OrderCommandHeaderProps) {
  const [resuming, setResuming] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const ref = orderDisplayRef(order);
  const isPickup = order.deliveryMethod === 'CUSTOMER_PICKUP';
  const { capabilities, permissions } = order;

  async function handleResume() {
    setResuming(true);
    try {
      await fetchApiData(`/admin/orders/${encodeURIComponent(order.id)}/resume`, {
        method: 'POST',
        body: JSON.stringify({ version: order.version }),
      });
      toast.add({ title: `Order ${ref} resumed`, type: 'success' });
      onRefresh();
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.code === 'STALE_VERSION') {
        onStaleConflict();
      }
      toast.add({
        title: 'Could not resume order',
        description: caught instanceof Error ? caught.message : 'Please try again.',
        type: 'error',
      });
    } finally {
      setResuming(false);
    }
  }

  async function handleCopySummary() {
    try {
      await navigator.clipboard.writeText(buildOrderSummaryText(order));
      setCopiedSummary(true);
      toast.add({ title: 'Order summary copied for WhatsApp/SMS', type: 'success' });
      window.setTimeout(() => setCopiedSummary(false), 1800);
    } catch {
      toast.add({ title: 'Clipboard unavailable', type: 'error' });
    }
  }

  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: 'Orders', href: '/orders' },
          { label: ref, current: true },
        ]}
        title={`Order ${ref}`}
        badge={
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge status={order.status} />
            {isPickup ? (
              <Badge
                variant="outline"
                className="border-primary/40 bg-primary-subtle text-primary font-semibold"
              >
                <Store className="mr-1 size-3" aria-hidden="true" />
                Pickup
              </Badge>
            ) : (
              <Badge variant="outline" className="text-muted-foreground font-normal">
                <Truck className="mr-1 size-3" aria-hidden="true" />
                Home Delivery
              </Badge>
            )}
            <Badge variant="secondary" className="font-normal">
              {channelLabel(order.salesChannel)}
            </Badge>
            {order.isGift ? (
              <Badge variant="outline" className="border-info/40 bg-info/10 text-info font-medium">
                <Gift className="mr-1 size-3" aria-hidden="true" />
                Gift
              </Badge>
            ) : null}
          </div>
        }
        description={`Placed ${formatOrderDateTime(order.createdAt)} · Source: ${channelLabel(order.source)}`}
        actions={
          <div className="hidden sm:flex flex-wrap items-center gap-2 print:hidden">
            <RefreshButton
              onRefresh={onRefresh}
              loading={isRefreshing}
              size="icon-sm"
              tooltip="Refresh order"
            />

            <Button type="button" variant="outline" size="sm" onClick={() => void handleCopySummary()}>
              {copiedSummary ? (
                <Check className="mr-1.5 size-3.5 text-success" aria-hidden="true" />
              ) : (
                <ClipboardCopy className="mr-1.5 size-3.5" aria-hidden="true" />
              )}
              Copy Summary
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button type="button" variant="outline" size="sm">
                    <Printer className="mr-1.5 size-3.5" aria-hidden="true" />
                    Print
                  </Button>
                }
              />
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onClick={onPrintInvoice}>
                  <Printer className="mr-2 size-4" aria-hidden="true" />
                  Invoice & Packing Slip
                </DropdownMenuItem>
                {order.isGift ? (
                  <DropdownMenuItem onClick={onPrintGiftSlip}>
                    <Gift className="mr-2 size-4" aria-hidden="true" />
                    Gift Slip (no prices)
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Context-aware primary actions */}
            {permissions.canManageOrders && capabilities.canConfirm ? (
              <ConfirmOrderDialog
                orderId={order.id}
                orderNumber={ref}
                currentVersion={order.version}
                overallRiskLevel={order.risk?.overallRiskLevel}
                recommendation={order.risk?.recommendation}
                deliveryMethod={order.deliveryMethod}
                onConfirmed={(feedback) => onConfirmed(feedback)}
                onStaleConflict={onStaleConflict}
                onOpenVerification={onOpenVerify}
              />
            ) : null}

            {permissions.canManageOrders && capabilities.canResume ? (
              <Button
                type="button"
                size="sm"
                disabled={resuming}
                onClick={() => void handleResume()}
              >
                {resuming ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <PlayCircle className="mr-1.5 size-3.5" aria-hidden="true" />
                )}
                Resume Order
              </Button>
            ) : null}

            {!capabilities.canConfirm &&
            isPickup &&
            capabilities.canMarkPickupReady &&
            permissions.canManageFulfillment ? (
              <Button type="button" size="sm" onClick={onMarkPickupReady}>
                <PackagePlus className="mr-1.5 size-3.5" aria-hidden="true" />
                Mark Ready
              </Button>
            ) : null}

            {!capabilities.canConfirm &&
            isPickup &&
            capabilities.canHandOverPickup &&
            (permissions.canDispatchDelivery || permissions.canDispatchFulfillment) ? (
              <Button
                type="button"
                size="sm"
                variant={capabilities.canMarkPickupReady ? 'outline' : 'default'}
                onClick={onOpenHandover}
              >
                <Hand className="mr-1.5 size-3.5" aria-hidden="true" />
                Hand Over
              </Button>
            ) : null}

            {!capabilities.canConfirm &&
            !isPickup &&
            capabilities.canCreateFulfillment &&
            permissions.canManageFulfillment ? (
              <Button type="button" size="sm" onClick={onOpenFulfillment}>
                <PackagePlus className="mr-1.5 size-3.5" aria-hidden="true" />
                Create Fulfillment
              </Button>
            ) : null}

            {permissions.canManageOrders &&
            capabilities.canComplete &&
            order.deliveryStatus === 'DELIVERED' ? (
              <Button type="button" size="sm" onClick={onOpenComplete}>
                <CheckCircle2 className="mr-1.5 size-3.5" aria-hidden="true" />
                Complete Order
              </Button>
            ) : null}

            {/* Overflow Menu */}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button type="button" variant="ghost" size="icon-sm" aria-label="More order actions">
                    <MoreVertical className="size-4" />
                  </Button>
                }
              />
              <DropdownMenuContent align="end" className="w-60">
                {capabilities.canHandOverPickup &&
                capabilities.canConfirm &&
                (permissions.canDispatchDelivery || permissions.canDispatchFulfillment) ? (
                  <DropdownMenuItem onClick={onOpenHandover}>
                    <Hand className="mr-2 size-4" aria-hidden="true" />
                    Walk-in Pickup Handover
                  </DropdownMenuItem>
                ) : null}

                {permissions.canManageOrders && capabilities.canRecordVerification ? (
                  <DropdownMenuItem onClick={onOpenVerify}>
                    <PhoneCall className="mr-2 size-4" aria-hidden="true" />
                    Log Verification Attempt
                  </DropdownMenuItem>
                ) : null}

                {permissions.canManageOrders && capabilities.canEditGift ? (
                  <DropdownMenuItem onClick={onOpenGiftSheet}>
                    <Gift className="mr-2 size-4" aria-hidden="true" />
                    {order.isGift ? 'Edit Gift Options' : 'Mark as Gift Order'}
                  </DropdownMenuItem>
                ) : null}

                {permissions.canManageOrders && capabilities.canEditPickupDetails ? (
                  <DropdownMenuItem onClick={onOpenPickupEdit}>
                    <Store className="mr-2 size-4" aria-hidden="true" />
                    Edit Pickup Details
                  </DropdownMenuItem>
                ) : null}

                {permissions.canManageOrders &&
                (capabilities.canConvertToPickup || capabilities.canConvertToHomeDelivery) ? (
                  <DropdownMenuItem onClick={onOpenConvertMethod}>
                    <ArrowLeftRight className="mr-2 size-4" aria-hidden="true" />
                    {isPickup ? 'Switch to Home Delivery' : 'Switch to Customer Pickup'}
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

                {permissions.canManageOrders && capabilities.canHold ? (
                  <DropdownMenuItem onClick={onOpenHold}>
                    <PauseCircle className="mr-2 size-4" aria-hidden="true" />
                    Place on Hold
                  </DropdownMenuItem>
                ) : null}

                {permissions.canManageOrders && capabilities.canCancel ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={onOpenCancel}
                      className="text-destructive focus:text-destructive"
                    >
                      <XCircle className="mr-2 size-4" aria-hidden="true" />
                      Cancel Order
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        }
      >
        <div className="flex flex-wrap items-center gap-2 pt-2">
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            Ref: <CopyReference value={ref} label="order reference" />
          </span>
          {order.displayReference ? (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              · Legacy: <CopyReference value={order.orderNumber} label="legacy order number" />
            </span>
          ) : null}
          {order.tags.map((tag) => (
            <Badge
              key={tag.id}
              variant="outline"
              className="px-2 py-0.5 text-xs font-normal"
              style={
                tag.color
                  ? {
                      borderColor: `${tag.color}66`,
                      backgroundColor: `${tag.color}14`,
                      color: tag.color,
                    }
                  : undefined
              }
            >
              <span
                className="mr-1.5 inline-block size-1.5 rounded-full bg-current opacity-80"
                aria-hidden="true"
              />
              {tag.label}
            </Badge>
          ))}
          {permissions.canManageOrders ? (
            <ManageOrderTagsDialog order={legacyOrder} onCompleted={onRefresh} />
          ) : null}
        </div>
      </PageHeader>
    </>
  );
}
