'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  Boxes,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Info,
  Loader2,
  MapPin,
  PackageCheck,
  Phone,
  Printer,
  ScanBarcode,
  Truck,
  User,
  Warehouse,
  X,
  XCircle,
} from 'lucide-react';
import type { FulfillmentDto } from '@maevelle/contracts';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { fetchApiData } from '@/lib/api';
import { formatMoney, formatQuantity } from '@/lib/format/numbers';

import { FulfillmentStatusBadge } from '../delivery/delivery-status-badges';
import { FulfillmentUnitPickDialog } from './fulfillment-unit-pick-dialog';

type LifecycleAction = 'ready' | 'start-picking' | 'pack' | 'cancel';

interface RecommendedAction {
  label: string;
  action: LifecycleAction;
  description: string;
}

function getRecommendedAction(status: FulfillmentDto['status']): RecommendedAction | null {
  switch (status) {
    case 'DRAFT':
      return {
        label: 'Mark Ready',
        action: 'ready',
        description: 'Approve this fulfillment for warehouse picking and release to pickers.',
      };
    case 'READY':
      return {
        label: 'Start Picking',
        action: 'start-picking',
        description: 'Assign warehouse pickers to gather physical products from stock shelves.',
      };
    case 'PICKING':
      return {
        label: 'Mark Packed',
        action: 'pack',
        description:
          'Verify all physical items are packed into parcel containers and ready for courier.',
      };
    default:
      return null;
  }
}

function formatDate(value?: string | null): string {
  if (!value) return '—';
  try {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return value;
    return new Intl.DateTimeFormat('en-BD', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(d);
  } catch {
    return value;
  }
}

interface FulfillmentDetailPanelProps {
  readonly fulfillment: FulfillmentDto | null;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onFulfillmentUpdated: () => Promise<void> | void;
  readonly onPrintPicklist: (fulfillment: FulfillmentDto) => void;
}

export function FulfillmentDetailPanel({
  fulfillment,
  open,
  onOpenChange,
  onFulfillmentUpdated,
  onPrintPicklist,
}: FulfillmentDetailPanelProps) {
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [dispatchConfirmOpen, setDispatchConfirmOpen] = useState(false);
  const [pickScanOpen, setPickScanOpen] = useState(false);
  const [copiedTracking, setCopiedTracking] = useState(false);

  if (!fulfillment) return null;

  const nextAction = getRecommendedAction(fulfillment.status);
  const totalUnits =
    fulfillment.totalUnits ??
    fulfillment.lines.reduce((acc, l) => acc + (Number(l.quantity) || 0), 0);
  const hasDelivery = Boolean(fulfillment.delivery);

  const handleLifecycleTransition = async (act: LifecycleAction) => {
    setBusy(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      await fetchApiData(`/admin/fulfillments/${fulfillment.id}/${act}`, {
        method: 'POST',
        headers: act === 'cancel' ? { 'idempotency-key': crypto.randomUUID() } : {},
        body: JSON.stringify({ version: fulfillment.version }),
      });
      setActionSuccess(`Fulfillment transitioned (${act.replace('-', ' ')}).`);
      await onFulfillmentUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Lifecycle transition was rejected.');
    } finally {
      setBusy(false);
      setCancelConfirmOpen(false);
    }
  };

  const handleCreateDelivery = async () => {
    setBusy(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      await fetchApiData(`/admin/fulfillments/${fulfillment.id}/deliveries`, {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({}),
      });
      setActionSuccess(
        `Delivery consignment created! You can now book Pathao/Steadfast or record manual handover.`,
      );
      await onFulfillmentUpdated();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Could not prepare delivery consignment.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDispatchHandover = async () => {
    setBusy(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      await fetchApiData(`/admin/fulfillments/${fulfillment.id}/dispatch`, {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({ version: fulfillment.version }),
      });
      setActionSuccess(
        `Fulfillment dispatched! Reserved inventory consumed and FIFO cost recognized.`,
      );
      await onFulfillmentUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Physical dispatch failed.');
    } finally {
      setBusy(false);
      setDispatchConfirmOpen(false);
    }
  };

  const handleCopyTracking = (code: string) => {
    void navigator.clipboard.writeText(code);
    setCopiedTracking(true);
    setTimeout(() => setCopiedTracking(false), 2000);
  };

  return (
    <TooltipProvider>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          className="w-full sm:max-w-2xl p-0 flex flex-col h-full bg-background border-l border-border"
        >
          {/* Header */}
          <SheetHeader className="p-5 border-b border-border/80 bg-card shrink-0">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                    Fulfillment Order
                  </span>
                  <FulfillmentStatusBadge status={fulfillment.status} />
                </div>
                <SheetTitle className="text-xl font-bold font-mono tracking-tight text-foreground">
                  {fulfillment.fulfillmentNumber}
                </SheetTitle>
                <SheetDescription className="text-xs text-muted-foreground flex items-center gap-2 flex-wrap">
                  <span className="flex items-center gap-1">
                    <Warehouse className="size-3 text-primary shrink-0" />
                    {fulfillment.locationName}
                  </span>
                  <span>·</span>
                  <span>Created {formatDate(fulfillment.createdAt)}</span>
                </SheetDescription>
              </div>

              {/* Header Fast Actions */}
              <div className="flex items-center gap-1.5 shrink-0">
                <Tooltip>
                  <TooltipTrigger render={<span />}>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onPrintPicklist(fulfillment)}
                      className="h-8 gap-1.5 text-xs"
                    >
                      <Printer className="size-3.5" />
                      <span className="hidden sm:inline">Print Picklist</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="text-xs">
                    Print warehouse picklist and packing slip
                  </TooltipContent>
                </Tooltip>
              </div>
            </div>
          </SheetHeader>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
            {/* Feedback Banners */}
            {actionError ? (
              <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-lg text-xs text-destructive flex items-start gap-2">
                <AlertCircle className="size-4 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-semibold">Action Failed</p>
                  <p className="mt-0.5">{actionError}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActionError(null)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ) : null}

            {actionSuccess ? (
              <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-lg text-xs text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
                <CheckCircle2 className="size-4 shrink-0 mt-0.5 text-emerald-600" />
                <div className="flex-1">
                  <p className="font-semibold">Success</p>
                  <p className="mt-0.5">{actionSuccess}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActionSuccess(null)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ) : null}

            {/* Recommended Next Step Banner */}
            {nextAction ? (
              <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <p className="font-semibold text-primary text-xs flex items-center gap-1.5">
                      <CheckCircle2 className="size-4 text-primary shrink-0" />
                      Next Recommended Action: {nextAction.label}
                    </p>
                    <p className="text-[11px] text-muted-foreground">{nextAction.description}</p>
                  </div>
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() => void handleLifecycleTransition(nextAction.action)}
                    className="gap-1.5 shrink-0 shadow-2xs"
                  >
                    {busy ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <>
                        <span>{nextAction.label}</span>
                        <ArrowRight className="size-3.5" />
                      </>
                    )}
                  </Button>
                </div>
              </div>
            ) : null}

            {/* Customer & Shipping Destination Card */}
            <div className="rounded-xl border border-border/80 bg-card p-4 space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-border/60">
                <h4 className="font-semibold text-foreground text-xs flex items-center gap-1.5">
                  <User className="size-3.5 text-primary" />
                  Customer & Shipping Destination
                </h4>
                <Link
                  href={`/orders/${fulfillment.orderId}`}
                  className="font-mono text-primary hover:underline text-xs flex items-center gap-1"
                >
                  {fulfillment.orderNumber}
                  <ExternalLink className="size-3 opacity-60" />
                </Link>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Recipient info */}
                <div className="space-y-1">
                  <span className="text-[11px] text-muted-foreground block">Recipient Name</span>
                  <p className="font-medium text-foreground">
                    {fulfillment.recipient?.name || 'Customer'}
                  </p>
                  {fulfillment.recipient?.phone ? (
                    <a
                      href={`tel:${fulfillment.recipient.phone}`}
                      className="text-primary hover:underline font-mono text-xs inline-flex items-center gap-1 mt-0.5"
                    >
                      <Phone className="size-3" />
                      {fulfillment.recipient.phone}
                    </a>
                  ) : null}
                </div>

                {/* Shipping Address */}
                <div className="space-y-1">
                  <span className="text-[11px] text-muted-foreground block">Delivery Address</span>
                  {fulfillment.recipient?.address ? (
                    <p className="text-foreground leading-relaxed flex items-start gap-1">
                      <MapPin className="size-3 text-muted-foreground shrink-0 mt-0.5" />
                      <span>
                        {fulfillment.recipient.address}
                        {fulfillment.recipient.city ? `, ${fulfillment.recipient.city}` : ''}
                        {fulfillment.recipient.district
                          ? `, ${fulfillment.recipient.district}`
                          : ''}
                      </span>
                    </p>
                  ) : (
                    <p className="text-muted-foreground italic">Standard Home Delivery</p>
                  )}
                </div>

                {/* Commercial value & payment */}
                {fulfillment.totalAmount ? (
                  <div className="space-y-1 sm:col-span-2 pt-2 border-t border-border/40 flex items-center justify-between">
                    <span className="text-[11px] text-muted-foreground">
                      Order Value & Payment:
                    </span>
                    <span className="font-mono font-semibold text-foreground text-xs">
                      {formatMoney(fulfillment.totalAmount)}{' '}
                      {fulfillment.paymentMethod ? (
                        <span className="font-sans text-[10px] text-muted-foreground uppercase font-bold">
                          ({fulfillment.paymentMethod})
                        </span>
                      ) : null}
                    </span>
                  </div>
                ) : null}
              </div>
            </div>

            {/* Linked Delivery & Courier Consignment Card */}
            <div className="rounded-xl border border-border/80 bg-card p-4 space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-border/60">
                <h4 className="font-semibold text-foreground text-xs flex items-center gap-1.5">
                  <Truck className="size-3.5 text-primary" />
                  Delivery & Courier Logistics
                </h4>
                {hasDelivery && fulfillment.delivery ? (
                  <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                    <CheckCircle2 className="size-3" /> Consignment Active
                  </span>
                ) : (
                  <span className="text-[11px] text-muted-foreground italic">
                    Not Consigned Yet
                  </span>
                )}
              </div>

              {hasDelivery && fulfillment.delivery ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-muted/20 p-3 rounded-lg border border-border/60">
                    <div>
                      <span className="text-[11px] text-muted-foreground block">
                        Delivery Number
                      </span>
                      <Link
                        href={`/deliveries?search=${encodeURIComponent(
                          fulfillment.delivery.deliveryNumber,
                        )}`}
                        className="font-mono font-semibold text-primary hover:underline text-xs flex items-center gap-1 mt-0.5"
                      >
                        {fulfillment.delivery.deliveryNumber}
                        <ExternalLink className="size-3" />
                      </Link>
                    </div>

                    <div>
                      <span className="text-[11px] text-muted-foreground block">
                        Delivery Status
                      </span>
                      <p className="font-semibold text-foreground mt-0.5">
                        {fulfillment.delivery.operationalStatus}
                      </p>
                    </div>

                    {fulfillment.delivery.courierName ? (
                      <div>
                        <span className="text-[11px] text-muted-foreground block">
                          Courier Provider
                        </span>
                        <p className="font-medium text-foreground mt-0.5">
                          {fulfillment.delivery.courierName}
                        </p>
                      </div>
                    ) : null}

                    {fulfillment.delivery.trackingReference ? (
                      <div>
                        <span className="text-[11px] text-muted-foreground block">
                          Tracking Reference
                        </span>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="font-mono font-semibold text-foreground">
                            {fulfillment.delivery.trackingReference}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyTracking(fulfillment.delivery?.trackingReference || '')
                            }
                            className="p-1 text-muted-foreground hover:text-foreground rounded"
                            title="Copy tracking code"
                          >
                            {copiedTracking ? (
                              <Check className="size-3 text-success" />
                            ) : (
                              <Copy className="size-3" />
                            )}
                          </button>
                        </div>
                      </div>
                    ) : null}

                    {fulfillment.delivery.codRequired ? (
                      <div className="sm:col-span-2 pt-2 border-t border-border/40 flex items-center justify-between">
                        <span className="text-[11px] text-muted-foreground">
                          COD Collection Due:
                        </span>
                        <span className="font-mono font-bold text-foreground">
                          {formatMoney(fulfillment.delivery.codExpectedAmount || '0')}
                        </span>
                      </div>
                    ) : null}
                  </div>

                  <Button
                    render={
                      <Link
                        href={`/deliveries?search=${encodeURIComponent(
                          fulfillment.delivery.deliveryNumber,
                        )}`}
                      />
                    }
                    variant="outline"
                    size="sm"
                    className="w-full gap-1.5"
                  >
                    Open Delivery & Booking Console <ArrowRight className="size-3.5" />
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-muted-foreground text-xs leading-relaxed">
                    No shipping consignment created yet. Once items are packed in parcel bags,
                    prepare a delivery to book Pathao, Steadfast, or dispatch via in-house riders.
                  </p>

                  {['PACKED', 'DISPATCHED'].includes(fulfillment.status) ? (
                    <Button
                      size="sm"
                      variant="default"
                      disabled={busy}
                      onClick={() => void handleCreateDelivery()}
                      className="w-full gap-1.5 shadow-2xs"
                    >
                      {busy ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <>
                          <Truck className="size-3.5" />
                          <span>Prepare Delivery Shipment</span>
                        </>
                      )}
                    </Button>
                  ) : (
                    <p className="text-[11px] text-muted-foreground italic bg-muted/30 p-2.5 rounded border border-border/40">
                      Delivery can be prepared once fulfillment status advances to Packed.
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Physical Item Lines & Barcode Unit Verification */}
            <div className="rounded-xl border border-border/80 bg-card p-4 space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-border/60">
                <div>
                  <h4 className="font-semibold text-foreground text-xs flex items-center gap-1.5">
                    <Boxes className="size-3.5 text-primary" />
                    Allocated Items ({fulfillment.lines.length} lines · {totalUnits} units)
                  </h4>
                  <p className="text-[11px] text-muted-foreground">
                    Physical inventory reserved at {fulfillment.locationName}
                  </p>
                </div>

                {['DRAFT', 'READY', 'PICKING'].includes(fulfillment.status) ? (
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => setPickScanOpen(true)}
                    className="gap-1.5 h-7 text-xs"
                  >
                    <ScanBarcode className="size-3 text-primary" />
                    <span>Scan Units</span>
                  </Button>
                ) : null}
              </div>

              {/* Items Table */}
              <div className="rounded-lg border border-border/80 overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-muted/40 border-b border-border/80">
                    <tr>
                      <th className="text-left font-medium p-2.5">Product / SKU</th>
                      <th className="text-center font-medium p-2.5 w-24">Required Qty</th>
                      <th className="text-right font-medium p-2.5 w-24">Consumed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {fulfillment.lines.map((line) => (
                      <tr key={line.id} className="hover:bg-muted/10 transition-colors">
                        <td className="p-2.5">
                          <p className="font-medium text-foreground">{line.productTitle}</p>
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {line.sku}
                          </span>
                        </td>
                        <td className="p-2.5 text-center font-mono font-semibold tabular-nums text-foreground">
                          {formatQuantity(line.quantity)}
                        </td>
                        <td className="p-2.5 text-right font-mono tabular-nums text-muted-foreground">
                          {fulfillment.status === 'DISPATCHED' ? line.consumed : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Lifecycle Operations Toolbar */}
            <div className="rounded-xl border border-border/80 bg-card p-4 space-y-3">
              <h4 className="font-semibold text-foreground text-xs">Warehouse Lifecycle Actions</h4>
              <div className="flex flex-wrap gap-2">
                {/* Scan Units */}
                {['DRAFT', 'READY', 'PICKING'].includes(fulfillment.status) ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setPickScanOpen(true)}
                    className="gap-1.5 text-xs"
                  >
                    <ScanBarcode className="size-3.5 text-primary" />
                    <span>Barcode Verification</span>
                  </Button>
                ) : null}

                {/* Mark Packed */}
                {fulfillment.status === 'PICKING' ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void handleLifecycleTransition('pack')}
                    className="gap-1.5 text-xs"
                  >
                    <PackageCheck className="size-3.5" />
                    <span>Mark Packed</span>
                  </Button>
                ) : null}

                {/* Record Physical Dispatch */}
                {fulfillment.status === 'PACKED' ? (
                  <Button
                    size="sm"
                    variant="default"
                    disabled={busy}
                    onClick={() => setDispatchConfirmOpen(true)}
                    className="gap-1.5 text-xs shadow-2xs"
                  >
                    <PackageCheck className="size-3.5" />
                    <span>Record Physical Dispatch</span>
                  </Button>
                ) : null}

                {/* Cancel Fulfillment */}
                {['DRAFT', 'READY', 'PICKING', 'PACKED'].includes(fulfillment.status) ? (
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={busy}
                    onClick={() => setCancelConfirmOpen(true)}
                    className="gap-1.5 text-xs ml-auto"
                  >
                    <XCircle className="size-3.5" />
                    <span>Cancel Fulfillment</span>
                  </Button>
                ) : null}
              </div>
            </div>

            {/* Invariants & Safety Callout */}
            <div className="rounded-xl border border-border/60 bg-muted/20 p-3.5 flex items-start gap-2.5 text-[11px] text-muted-foreground">
              <Info className="size-4 text-primary shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold text-foreground">
                  Inventory Reservation & Costing Integrity:
                </p>
                <p className="leading-relaxed">
                  Stock reservation guarantees items are held exclusively for this order. Physical
                  consumption and FIFO COGS recognition occur atomically upon dispatch handover.
                </p>
              </div>
            </div>
          </div>

          {/* Footer */}
          <SheetFooter className="p-4 border-t border-border/80 bg-card shrink-0 flex-row items-center justify-between">
            <span className="text-[11px] text-muted-foreground">
              Status: <strong className="text-foreground">{fulfillment.status}</strong>
            </span>
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      {/* Cancel Fulfillment Confirmation Dialog */}
      <AlertDialog open={cancelConfirmOpen} onOpenChange={setCancelConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <XCircle className="size-5" />
              Cancel Fulfillment {fulfillment.fulfillmentNumber}?
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2 text-xs">
              <p>
                Are you sure you want to cancel this fulfillment? This action cannot be reversed.
              </p>
              <p className="font-medium text-foreground">
                Reserved inventory will be retained safely on the commercial order, allowing a new
                fulfillment to be issued if desired.
              </p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Keep Fulfillment</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleLifecycleTransition('cancel')}
              disabled={busy}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {busy ? <Loader2 className="size-3.5 animate-spin mr-1" /> : null}
              Confirm Cancellation
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Physical Dispatch Confirmation Dialog */}
      <AlertDialog open={dispatchConfirmOpen} onOpenChange={setDispatchConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-foreground">
              <PackageCheck className="size-5 text-primary" />
              Confirm Physical Dispatch Handover?
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2 text-xs">
              <p>
                This confirms physical handover of parcel containers to the courier or customer.
              </p>
              <p className="font-semibold text-foreground">
                Stock reservations will be consumed permanently and FIFO outbound inventory costing
                will be committed atomically.
              </p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Back</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void handleDispatchHandover()}
              disabled={busy}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {busy ? <Loader2 className="size-3.5 animate-spin mr-1" /> : null}
              Confirm Physical Dispatch
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Unit Pick Scanner Dialog */}
      <FulfillmentUnitPickDialog
        open={pickScanOpen}
        onOpenChange={setPickScanOpen}
        fulfillment={fulfillment}
        onSuccess={() => void onFulfillmentUpdated()}
      />
    </TooltipProvider>
  );
}
