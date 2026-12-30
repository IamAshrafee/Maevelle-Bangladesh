'use client';

import * as React from 'react';
import {
  Ban,
  Check,
  Copy,
  DollarSign,
  ExternalLink,
  Loader2,
  Maximize2,
  PackageCheck,
  Phone,
  Printer,
  RefreshCw,
  Truck,
  Warehouse,
} from 'lucide-react';
import Link from 'next/link';
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import {
  InventoryDispositionBadge,
  ReturnAuthStatusBadge,
  ReturnCaseStatusBadge,
  ReturnInspectionStatusBadge,
  ReturnReceiptStatusBadge,
  ReturnTransportStatusBadge,
} from '@/components/delivery/delivery-status-badges';
import { formatWholeTaka, formatQuantity } from '@/lib/format/numbers';
import type { ReturnCaseDetailItem } from './types';
import { formatReturnReason, getReturnReasonDescription } from './types';

interface ReturnDetailSheetProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly returnCase: ReturnCaseDetailItem | null;
  readonly loading?: boolean;
  readonly onRefresh?: () => Promise<void> | void;
  readonly onAuthorize?: () => void;
  readonly onReverseShipment?: () => void;
  readonly onTransitionTransport?: () => void;
  readonly onPostReceipt?: () => void;
  readonly onInspectLine?: (line: ReturnCaseDetailItem['receiptLines'][0]) => void;
  readonly onLinkRefund?: () => void;
  readonly onCancelCase?: () => void;
}

export function ReturnDetailSheet({
  open,
  onOpenChange,
  returnCase,
  loading = false,
  onRefresh,
  onAuthorize,
  onReverseShipment,
  onTransitionTransport,
  onPostReceipt,
  onInspectLine,
  onLinkRefund,
  onCancelCase,
}: ReturnDetailSheetProps) {
  const [copiedId, setCopiedId] = React.useState<string | null>(null);

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    });
  };

  if (!returnCase && !loading) return null;

  const isCustomer = returnCase?.case_type === 'CUSTOMER_RETURN';
  const isOpen = returnCase?.case_status === 'OPEN';
  const isCancelled = returnCase?.case_status === 'CANCELLED';

  // Compute uninspected receipt lines count
  const uninspectedLines = (returnCase?.receiptLines ?? []).filter((rLine) => {
    const total = Number(rLine.quantity) || 0;
    const inspected = Number(rLine.inspected_quantity) || 0;
    return total - inspected > 0;
  });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-2xl md:max-w-3xl p-0 gap-0 flex flex-col h-full bg-background border-l border-border"
      >
        <TooltipProvider delay={150}>
          {loading || !returnCase ? (
            <div className="flex-1 flex flex-col items-center justify-center p-12 text-muted-foreground gap-3">
              <Loader2 className="size-8 animate-spin text-primary" />
              <p className="text-sm">Loading return case details…</p>
            </div>
          ) : (
            <>
              {/* Header */}
              <SheetHeader className="shrink-0 border-b border-border p-4 sm:p-5 bg-card/60">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <SheetTitle className="font-mono text-lg sm:text-xl font-bold tracking-tight text-foreground">
                        #{returnCase.return_number}
                      </SheetTitle>
                      <button
                        type="button"
                        aria-label="Copy return number"
                        onClick={() => copyToClipboard(returnCase.return_number, 'header')}
                        className="text-muted-foreground hover:text-foreground p-1"
                      >
                        {copiedId === 'header' ? (
                          <Check className="size-3.5 text-success" />
                        ) : (
                          <Copy className="size-3.5" />
                        )}
                      </button>
                      <ReturnCaseStatusBadge status={returnCase.case_status} />
                      <Badge variant="outline" className="text-[11px] font-mono uppercase">
                        {isCustomer ? 'Customer Return' : 'Return to Origin (RTO)'}
                      </Badge>
                    </div>

                    <SheetDescription className="text-xs text-muted-foreground flex items-center gap-2 flex-wrap">
                      <span>
                        Created{' '}
                        {returnCase.created_at
                          ? new Intl.DateTimeFormat('en-BD', {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            }).format(new Date(returnCase.created_at))
                          : '—'}
                      </span>
                      <span>•</span>
                      <span className="font-mono">Version {returnCase.version}</span>
                    </SheetDescription>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {onRefresh && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8"
                        onClick={() => void onRefresh()}
                        title="Refresh details"
                      >
                        <RefreshCw className="size-3.5" />
                      </Button>
                    )}
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8"
                            onClick={() => window.print()}
                            title="Print return slip"
                          >
                            <Printer className="size-3.5" />
                          </Button>
                        }
                      />
                      <TooltipContent side="bottom" className="text-xs">
                        Print return slip
                      </TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Link
                            href={`/returns/${returnCase.id}`}
                            className="inline-flex items-center justify-center size-8 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                          >
                            <Maximize2 className="size-3.5" />
                          </Link>
                        }
                      />
                      <TooltipContent side="bottom" className="text-xs">
                        Open dedicated page view
                      </TooltipContent>
                    </Tooltip>
                  </div>
                </div>

                {/* Primary Action Banner if Action Needed */}
                {isOpen && (
                  <div className="mt-3 pt-3 border-t border-border/60 flex items-center justify-between flex-wrap gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      Operational Actions:
                    </span>
                    <div className="flex items-center gap-2 flex-wrap">
                      {/* Customer Return Authorization */}
                      {isCustomer &&
                        returnCase.authorization_status === 'PENDING' &&
                        onAuthorize && (
                          <Button
                            size="sm"
                            className="h-8 text-xs gap-1.5 bg-primary text-primary-foreground hover:bg-primary-hover"
                            onClick={onAuthorize}
                          >
                            <PackageCheck className="size-3.5" />
                            <span>Authorize Return</span>
                          </Button>
                        )}

                      {/* Reverse Carrier / Transport */}
                      {returnCase.transport_status !== 'ARRIVED' &&
                        returnCase.transport_status !== 'LOST' && (
                          <>
                            {onReverseShipment && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 text-xs gap-1.5"
                                onClick={onReverseShipment}
                              >
                                <Truck className="size-3.5" />
                                <span>Book Courier</span>
                              </Button>
                            )}
                            {onTransitionTransport && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 text-xs gap-1.5"
                                onClick={onTransitionTransport}
                              >
                                <span>Transit Status</span>
                              </Button>
                            )}
                          </>
                        )}

                      {/* Physical Receipt Check-in */}
                      {returnCase.receipt_status !== 'RECEIVED' && onPostReceipt && (
                        <Button
                          size="sm"
                          className="h-8 text-xs gap-1.5 bg-success text-white hover:bg-success/90"
                          onClick={onPostReceipt}
                        >
                          <Warehouse className="size-3.5" />
                          <span>Post Physical Receipt</span>
                        </Button>
                      )}

                      {/* Link Finance Refund */}
                      {onLinkRefund && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs gap-1.5 text-primary border-primary/30 hover:bg-primary/10"
                          onClick={onLinkRefund}
                        >
                          <DollarSign className="size-3.5" />
                          <span>Link Refund</span>
                        </Button>
                      )}

                      {/* Cancel Return */}
                      {onCancelCase && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-8 text-xs gap-1 text-destructive hover:bg-destructive/10"
                          onClick={onCancelCase}
                        >
                          <Ban className="size-3.5" />
                          <span>Cancel Case</span>
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </SheetHeader>

              {/* Scrollable Content Body */}
              <SheetBody className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5 text-xs">
                {/* 1. Lifecycle Progress Stepper */}
                <div className="rounded-xl border border-border bg-card p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-foreground text-xs">
                      Reverse Logistics Lifecycle
                    </span>
                    <span className="text-[11px] font-mono text-muted-foreground">
                      Status Matrix
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {/* Stage 1: Authorization */}
                    <div className="p-2.5 rounded-lg border bg-muted/20 space-y-1">
                      <span className="text-[10px] uppercase font-semibold text-muted-foreground block">
                        1. Authorization
                      </span>
                      <ReturnAuthStatusBadge status={returnCase.authorization_status} />
                      {returnCase.rejection_reason && (
                        <p className="text-[10px] text-destructive italic mt-0.5">
                          {returnCase.rejection_reason}
                        </p>
                      )}
                    </div>

                    {/* Stage 2: Reverse Transit */}
                    <div className="p-2.5 rounded-lg border bg-muted/20 space-y-1">
                      <span className="text-[10px] uppercase font-semibold text-muted-foreground block">
                        2. Reverse Transit
                      </span>
                      <ReturnTransportStatusBadge status={returnCase.transport_status} />
                    </div>

                    {/* Stage 3: Physical Check-in */}
                    <div className="p-2.5 rounded-lg border bg-muted/20 space-y-1">
                      <span className="text-[10px] uppercase font-semibold text-muted-foreground block">
                        3. Warehouse Receipt
                      </span>
                      <ReturnReceiptStatusBadge status={returnCase.receipt_status} />
                    </div>

                    {/* Stage 4: QC & Stock Restock */}
                    <div className="p-2.5 rounded-lg border bg-muted/20 space-y-1">
                      <span className="text-[10px] uppercase font-semibold text-muted-foreground block">
                        4. QC & Disposition
                      </span>
                      <ReturnInspectionStatusBadge status={returnCase.inspection_status} />
                    </div>
                  </div>
                </div>

                {/* Cancellation Notice if Cancelled */}
                {isCancelled && (
                  <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3.5 flex items-start gap-3 text-destructive">
                    <Ban className="size-5 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-sm">Return Case Cancelled</p>
                      <p className="text-xs mt-0.5">
                        {returnCase.cancellation_reason || 'No cancellation reason specified.'}
                      </p>
                      {returnCase.cancelled_at && (
                        <p className="text-[11px] font-mono opacity-80 mt-1">
                          Cancelled on{' '}
                          {new Intl.DateTimeFormat('en-BD', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          }).format(new Date(returnCase.cancelled_at))}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* 2. Customer & Order Context */}
                <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                  <span className="font-semibold text-foreground text-xs block">
                    Order & Customer Profile
                  </span>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="space-y-1">
                      <span className="text-muted-foreground text-[11px]">Original Order</span>
                      <div>
                        <Link
                          href={`/orders?q=${encodeURIComponent(returnCase.order_number)}`}
                          className="font-mono text-primary font-semibold hover:underline inline-flex items-center gap-1"
                        >
                          #{returnCase.order_display_reference ?? returnCase.order_number}
                          <ExternalLink className="size-3" />
                        </Link>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="text-muted-foreground text-[11px]">Customer</span>
                      <p className="font-medium text-foreground">
                        {returnCase.customer_name || 'Guest Buyer'}
                      </p>
                      {returnCase.customer_phone && (
                        <div className="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                          <Phone className="size-3 opacity-70" />
                          <a
                            href={`tel:${returnCase.customer_phone}`}
                            className="hover:underline hover:text-foreground"
                          >
                            {returnCase.customer_phone}
                          </a>
                        </div>
                      )}
                      {returnCase.customer_email && (
                        <p className="text-[11px] font-mono text-muted-foreground truncate">
                          {returnCase.customer_email}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1 sm:col-span-2">
                      <span className="text-muted-foreground text-[11px]">Return Reason</span>
                      <p className="font-medium text-foreground">
                        {formatReturnReason(returnCase.reason_code)}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {getReturnReasonDescription(returnCase.reason_code)}
                      </p>
                    </div>

                    {returnCase.reason_text && (
                      <div className="sm:col-span-2 bg-muted/40 p-3 rounded-lg border text-xs">
                        <strong className="text-foreground block mb-0.5">
                          Customer Context Note:
                        </strong>
                        <p className="text-muted-foreground whitespace-pre-wrap">
                          {returnCase.reason_text}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* 3. COGS Recovery Valuation (when restocked) */}
                {returnCase.cogsRecovery && Number(returnCase.cogsRecovery.total_cost) > 0 && (
                  <div className="rounded-xl border border-success/30 bg-success/10 p-4 flex items-center justify-between gap-3 text-success">
                    <div className="flex items-center gap-2.5">
                      <DollarSign className="size-5 shrink-0" />
                      <div>
                        <p className="font-semibold text-sm">Recovered Inventory Valuation</p>
                        <p className="text-xs opacity-90">
                          COGS valuation automatically credited back to sellable asset ledger.
                        </p>
                      </div>
                    </div>
                    <div className="font-mono text-lg font-bold tabular-nums">
                      {formatWholeTaka(returnCase.cogsRecovery.total_cost)}
                    </div>
                  </div>
                )}

                {/* 4. Return Line Items */}
                <div className="rounded-xl border border-border bg-card overflow-hidden">
                  <div className="p-3.5 border-b bg-muted/30 flex items-center justify-between">
                    <span className="font-semibold text-foreground text-xs">
                      Return Line Items ({returnCase.lines.length})
                    </span>
                    <span className="text-[11px] font-mono text-muted-foreground">
                      Quantities: Req / Auth / Recv
                    </span>
                  </div>

                  <div className="divide-y divide-border">
                    {returnCase.lines.map((line) => (
                      <div key={line.id} className="p-3 flex items-center justify-between gap-3">
                        <div className="min-w-0 pr-2">
                          <p className="font-medium text-foreground truncate">
                            {line.product_title}
                          </p>
                          <div className="flex items-center gap-2 flex-wrap font-mono text-[11px] text-muted-foreground">
                            <span>{line.sku}</span>
                            {line.unit_price && (
                              <>
                                <span>•</span>
                                <span>Unit: {formatWholeTaka(line.unit_price)}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="text-right shrink-0 font-mono text-xs space-y-0.5">
                          <p className="text-foreground">
                            Requested: <strong>{formatQuantity(line.requested_quantity)}</strong>
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            Auth: {formatQuantity(line.authorized_quantity)} · Recv:{' '}
                            <span className="text-primary font-semibold">
                              {formatQuantity(line.received_quantity)}
                            </span>
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 5. Warehouse Physical Receipts & Quality Inspections */}
                <div className="rounded-xl border border-border bg-card overflow-hidden space-y-0">
                  <div className="p-3.5 border-b bg-muted/30 flex items-center justify-between">
                    <div>
                      <span className="font-semibold text-foreground text-xs block">
                        Physical Receipts & Quality Grading
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        Condition assessment determining restock vs damage loss
                      </span>
                    </div>

                    {uninspectedLines.length > 0 && (
                      <Badge
                        variant="outline"
                        className="bg-warning/10 text-warning border-warning/30 text-[10px]"
                      >
                        {uninspectedLines.length} line(s) awaiting inspection
                      </Badge>
                    )}
                  </div>

                  {returnCase.receiptLines.length === 0 ? (
                    <div className="p-6 text-center text-muted-foreground space-y-2">
                      <Warehouse className="size-6 mx-auto opacity-40" />
                      <p className="text-xs">
                        No physical receipts posted yet. When package arrives at the warehouse, post
                        a physical receipt to begin condition inspection.
                      </p>
                      {isOpen && onPostReceipt && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs gap-1.5 mt-1"
                          onClick={onPostReceipt}
                        >
                          <Warehouse className="size-3.5" />
                          <span>Post Physical Receipt Now</span>
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="divide-y divide-border">
                      {returnCase.receiptLines.map((rLine) => {
                        const total = Number(rLine.quantity) || 0;
                        const inspected = Number(rLine.inspected_quantity) || 0;
                        const remaining = Math.max(0, total - inspected);
                        const locName = returnCase.receipts.find(
                          (r) => r.receipt_number === rLine.receipt_number,
                        )?.location_name;

                        return (
                          <div
                            key={rLine.id}
                            className="p-3 flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold text-foreground">
                                  {rLine.sku}
                                </span>
                                {rLine.condition_code && (
                                  <InventoryDispositionBadge outcome={rLine.condition_code} />
                                )}
                              </div>
                              {rLine.product_title && (
                                <p className="text-xs text-foreground font-medium truncate">
                                  {rLine.product_title}
                                </p>
                              )}
                              <p className="text-[11px] text-muted-foreground font-mono">
                                Receipt #{rLine.receipt_number}
                                {locName ? ` (${locName})` : ''} · Inspected {inspected} of {total}
                              </p>
                            </div>

                            <div className="shrink-0 flex items-center gap-2">
                              {remaining > 0 ? (
                                onInspectLine && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 text-xs border-primary/40 text-primary hover:bg-primary/10"
                                    onClick={() => onInspectLine(rLine)}
                                  >
                                    <PackageCheck className="size-3 mr-1" />
                                    <span>Inspect ({remaining} left)</span>
                                  </Button>
                                )
                              ) : (
                                <Badge
                                  variant="outline"
                                  className="bg-success/10 text-success border-success/30 text-[10px]"
                                >
                                  Fully Graded
                                </Badge>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Historical inspection logs if available */}
                  {returnCase.inspections && returnCase.inspections.length > 0 && (
                    <div className="border-t border-border bg-muted/15 p-3 space-y-2">
                      <span className="text-[11px] font-semibold text-foreground block">
                        Inspection Log & Notes:
                      </span>
                      <div className="space-y-1.5">
                        {returnCase.inspections.map((insp) => (
                          <div
                            key={insp.id}
                            className="p-2 rounded-lg border bg-card text-[11px] space-y-1"
                          >
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {insp.sku && (
                                  <span className="font-mono font-semibold text-foreground">
                                    {insp.sku}
                                  </span>
                                )}
                                <InventoryDispositionBadge outcome={insp.outcome} />
                              </div>
                              <span className="font-mono text-muted-foreground">
                                Qty: {insp.quantity} ·{' '}
                                {new Intl.DateTimeFormat('en-BD', {
                                  dateStyle: 'medium',
                                  timeStyle: 'short',
                                }).format(new Date(insp.inspected_at))}
                              </span>
                            </div>
                            {insp.product_title && (
                              <p className="text-[11px] text-muted-foreground truncate">
                                {insp.product_title}
                              </p>
                            )}
                            {insp.notes && (
                              <p className="text-muted-foreground italic">
                                &ldquo;{insp.notes}&rdquo;
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* 6. Reverse Courier Tracking */}
                <div className="rounded-xl border border-border bg-card p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-foreground text-xs">
                      Reverse Courier Consignments
                    </span>
                    {onReverseShipment && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs text-primary gap-1"
                        onClick={onReverseShipment}
                      >
                        <Truck className="size-3" />
                        <span>Add Shipment</span>
                      </Button>
                    )}
                  </div>

                  {returnCase.reverseShipments.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-2 text-center">
                      No reverse courier shipment booked yet.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {returnCase.reverseShipments.map((shipment) => (
                        <div
                          key={shipment.id}
                          className="p-2.5 rounded-lg border bg-muted/20 flex items-center justify-between text-xs gap-3"
                        >
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <Badge variant="secondary" className="font-mono text-[10px]">
                                {shipment.provider_code}
                              </Badge>
                              <span className="font-mono font-semibold text-foreground">
                                {shipment.tracking_reference || shipment.shipment_number}
                              </span>
                              {shipment.external_consignment_id && (
                                <span className="text-[11px] font-mono text-muted-foreground">
                                  (Consignment: {shipment.external_consignment_id})
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 flex-wrap text-[11px] text-muted-foreground font-mono">
                              <span>
                                Booked{' '}
                                {new Intl.DateTimeFormat('en-BD', {
                                  dateStyle: 'medium',
                                }).format(new Date(shipment.created_at))}
                              </span>
                              {shipment.shipped_at && (
                                <>
                                  <span>•</span>
                                  <span>
                                    Shipped{' '}
                                    {new Intl.DateTimeFormat('en-BD', {
                                      dateStyle: 'medium',
                                    }).format(new Date(shipment.shipped_at))}
                                  </span>
                                </>
                              )}
                              {shipment.arrived_at && (
                                <>
                                  <span>•</span>
                                  <span className="text-success font-medium">
                                    Arrived{' '}
                                    {new Intl.DateTimeFormat('en-BD', {
                                      dateStyle: 'medium',
                                    }).format(new Date(shipment.arrived_at))}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                          <ReturnTransportStatusBadge status={shipment.status} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 7. Finance & Linked Refunds */}
                <div className="rounded-xl border border-border bg-card p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="font-semibold text-foreground text-xs block">
                        Finance &amp; Refunds
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        Authoritative payment refund records
                      </span>
                    </div>

                    {onLinkRefund && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs text-primary gap-1"
                        onClick={onLinkRefund}
                      >
                        <DollarSign className="size-3" />
                        <span>Link Refund</span>
                      </Button>
                    )}
                  </div>

                  {returnCase.refunds.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-2 text-center">
                      No payment refund linked to this return case.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {returnCase.refunds.map((ref) => {
                        const refNum = ref.refund_number || ref.refund_id.slice(0, 8);
                        const isCompleted = ref.refund_status === 'COMPLETED';
                        return (
                          <div
                            key={ref.id}
                            className="p-2.5 rounded-lg border bg-card flex items-center justify-between text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <DollarSign className="size-4 text-success shrink-0" />
                              <div>
                                <span className="font-mono font-semibold text-foreground">
                                  Refund #{refNum}
                                  {ref.amount && (
                                    <span className="ml-1 text-success font-bold">
                                      · {formatWholeTaka(ref.amount)}
                                    </span>
                                  )}
                                </span>
                                <p className="text-[11px] text-muted-foreground">
                                  Linked{' '}
                                  {new Intl.DateTimeFormat('en-BD', {
                                    dateStyle: 'medium',
                                  }).format(new Date(ref.created_at))}
                                </p>
                              </div>
                            </div>
                            <Badge
                              variant="outline"
                              className={
                                isCompleted
                                  ? 'bg-success/10 text-success border-success/30 text-[10px]'
                                  : 'bg-info/10 text-info border-info/30 text-[10px]'
                              }
                            >
                              {ref.refund_status || 'LINKED'}
                            </Badge>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </SheetBody>

              {/* Footer */}
              <SheetFooter className="shrink-0 border-t border-border bg-card/60 p-3.5 flex items-center justify-between">
                <Link
                  href={`/returns/${returnCase.id}`}
                  className="text-xs text-primary hover:underline inline-flex items-center gap-1 font-medium"
                >
                  <ExternalLink className="size-3" />
                  <span>Open Dedicated Page</span>
                </Link>

                <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                  Close
                </Button>
              </SheetFooter>
            </>
          )}
        </TooltipProvider>
      </SheetContent>
    </Sheet>
  );
}
