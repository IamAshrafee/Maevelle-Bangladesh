'use client';

import * as React from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  DollarSign,
  ExternalLink,
  Loader2,
  PackageCheck,
  Phone,
  Printer,
  RefreshCw,
  Truck,
  Warehouse,
} from 'lucide-react';
import Link from 'next/link';
import { useAdminCapability } from '@/components/admin-capabilities';
import { AdminPage, PageActions, PageHeader } from '@/components/ui/page-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { TooltipProvider } from '@/components/ui/tooltip';
import { StatusBadge } from '@/components/status-badge';
import {
  InventoryDispositionBadge,
  ReturnAuthStatusBadge,
  ReturnCaseStatusBadge,
  ReturnInspectionStatusBadge,
  ReturnReceiptStatusBadge,
  ReturnTransportStatusBadge,
} from '@/components/delivery/delivery-status-badges';
import {
  AuthorizeReturnDialog,
  CancelReturnDialog,
  InspectReceiptLineDialog,
  LinkRefundDialog,
  PostReturnReceiptDialog,
  ReverseShipmentDialog,
  TransitionTransportDialog,
} from '@/components/returns/return-action-dialogs';
import { fetchApiData } from '@/lib/api';
import { formatWholeTaka, formatQuantity } from '@/lib/format/numbers';
import type { ReturnCaseDetailItem } from './types';
import { formatReturnReason, getReturnReasonDescription } from './types';

interface ReturnDetailViewProps {
  readonly id: string;
}

export function ReturnDetailView({ id }: ReturnDetailViewProps) {
  const canViewRefunds = useAdminCapability('refunds.view');
  const [returnCase, setReturnCase] = React.useState<ReturnCaseDetailItem | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [successMessage, setSuccessMessage] = React.useState('');

  // Dialog states
  const [authorizeOpen, setAuthorizeOpen] = React.useState(false);
  const [reverseShipmentOpen, setReverseShipmentOpen] = React.useState(false);
  const [transitionTransportOpen, setTransitionTransportOpen] = React.useState(false);
  const [postReceiptOpen, setPostReceiptOpen] = React.useState(false);
  const [inspectOpen, setInspectOpen] = React.useState(false);
  const [selectedReceiptLine, setSelectedReceiptLine] = React.useState<
    ReturnCaseDetailItem['receiptLines'][0] | null
  >(null);
  const [linkRefundOpen, setLinkRefundOpen] = React.useState(false);
  const [cancelOpen, setCancelOpen] = React.useState(false);

  const loadCase = React.useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchApiData<{ data: ReturnCaseDetailItem } | ReturnCaseDetailItem>(
        `/admin/returns/${id}`,
      );
      const data = (res && 'data' in res ? res.data : res) as ReturnCaseDetailItem;
      setReturnCase(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load return case details');
    } finally {
      setLoading(false);
    }
  }, [id]);

  React.useEffect(() => {
    void loadCase();
  }, [loadCase]);

  if (loading) {
    return (
      <AdminPage variant="wide">
        <div className="flex flex-col items-center justify-center p-16 text-muted-foreground gap-3">
          <Loader2 className="size-8 animate-spin text-primary" />
          <p className="text-sm">Loading return case details…</p>
        </div>
      </AdminPage>
    );
  }

  if (error || !returnCase) {
    return (
      <AdminPage variant="wide">
        <div className="p-8 text-center space-y-4">
          <Alert variant="destructive" className="max-w-md mx-auto">
            <AlertCircle className="size-4" />
            <AlertDescription>{error || 'Return case not found'}</AlertDescription>
          </Alert>
          <Link href="/returns">
            <Button variant="outline" size="sm">
              <ArrowLeft className="size-4 mr-2" />
              Back to Returns List
            </Button>
          </Link>
        </div>
      </AdminPage>
    );
  }

  const isCustomer = returnCase.case_type === 'CUSTOMER_RETURN';
  const isOpen = returnCase.case_status === 'OPEN';
  const isCancelled = returnCase.case_status === 'CANCELLED';

  const uninspectedLines = returnCase.receiptLines.filter((rLine) => {
    const total = Number(rLine.quantity) || 0;
    const inspected = Number(rLine.inspected_quantity) || 0;
    return total - inspected > 0;
  });

  return (
    <TooltipProvider delay={150}>
      <AdminPage variant="wide" className="space-y-6">
        <div className="print:hidden">
          <Link
            href="/returns"
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="size-3.5" />
            <span>Back to Returns &amp; Reverse Logistics</span>
          </Link>
        </div>

        <PageHeader
          eyebrow="Returns & Reverse Logistics"
          title={`#${returnCase.return_number}`}
          badge={
            <div className="flex items-center gap-2">
              <ReturnCaseStatusBadge status={returnCase.case_status} />
              <Badge variant="outline" className="text-xs font-mono uppercase">
                {isCustomer ? 'Customer Return' : 'Return to Origin (RTO)'}
              </Badge>
              {returnCase.origin_channel === 'STOREFRONT_ACCOUNT' && (
                <StatusBadge status="Self-service" tone="info" />
              )}
              {returnCase.preferred_resolution && isCustomer && (
                <Badge variant="secondary" className="text-xs">
                  Prefers:{' '}
                  {returnCase.preferred_resolution === 'EXCHANGE'
                    ? 'Exchange'
                    : returnCase.preferred_resolution === 'STORE_CREDIT'
                      ? 'Store credit'
                      : 'Refund'}
                </Badge>
              )}
            </div>
          }
          description={`Order #${returnCase.order_display_reference ?? returnCase.order_number} · Created ${
            returnCase.created_at
              ? new Intl.DateTimeFormat('en-BD', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }).format(new Date(returnCase.created_at))
              : '—'
          } · Version ${returnCase.version}`}
          actions={
            <PageActions className="print:hidden">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadCase()}
                className="h-9 gap-1.5"
              >
                <RefreshCw className="size-3.5" />
                <span>Refresh</span>
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={() => window.print()}
                className="h-9 gap-1.5"
              >
                <Printer className="size-3.5" />
                <span>Print Slip</span>
              </Button>

              {isOpen && (
                <>
                  {isCustomer && returnCase.authorization_status === 'PENDING' && (
                    <Button
                      size="sm"
                      className="h-9 gap-1.5 bg-primary text-primary-foreground hover:bg-primary-hover"
                      onClick={() => setAuthorizeOpen(true)}
                    >
                      <PackageCheck className="size-4" />
                      <span>Authorize Return</span>
                    </Button>
                  )}

                  {returnCase.receipt_status !== 'RECEIVED' && (
                    <Button
                      size="sm"
                      className="h-9 gap-1.5 bg-success text-white hover:bg-success/90"
                      onClick={() => setPostReceiptOpen(true)}
                    >
                      <Warehouse className="size-4" />
                      <span>Post Receipt</span>
                    </Button>
                  )}

                  {returnCase.transport_status !== 'ARRIVED' &&
                    returnCase.transport_status !== 'LOST' && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-9 gap-1.5"
                        onClick={() => setReverseShipmentOpen(true)}
                      >
                        <Truck className="size-4" />
                        <span>Book Courier</span>
                      </Button>
                    )}

                  <Button
                    size="sm"
                    variant="outline"
                    className="h-9 gap-1.5 text-primary border-primary/30 hover:bg-primary/10"
                    onClick={() => setLinkRefundOpen(true)}
                  >
                    <DollarSign className="size-4" />
                    <span>Link Refund</span>
                  </Button>

                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-9 gap-1.5 text-destructive hover:bg-destructive/10"
                    onClick={() => setCancelOpen(true)}
                  >
                    <Ban className="size-4" />
                    <span>Cancel Case</span>
                  </Button>
                </>
              )}
            </PageActions>
          }
        />

        {/* Global Notifications */}
        {successMessage && (
          <Alert className="print:hidden bg-success/10 text-success border-success/30">
            <CheckCircle2 className="size-4" />
            <AlertDescription className="text-sm font-medium">{successMessage}</AlertDescription>
          </Alert>
        )}

        {/* Printable Document Area */}
        <div className="printable-document space-y-6">
          {/* Cancellation Alert */}
          {isCancelled && (
            <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 flex items-start gap-3 text-destructive">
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

          {/* Lifecycle Status Matrix */}
          <div className="rounded-xl border border-border bg-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-foreground text-sm">
                Reverse Logistics Milestone Pipeline
              </span>
              <span className="text-xs font-mono text-muted-foreground">Authoritative State</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-lg border bg-muted/20 space-y-1">
                <span className="text-[10px] uppercase font-bold text-muted-foreground block">
                  1. Authorization
                </span>
                <ReturnAuthStatusBadge status={returnCase.authorization_status} />
                {returnCase.rejection_reason && (
                  <p className="text-[10px] text-destructive italic mt-0.5">
                    {returnCase.rejection_reason}
                  </p>
                )}
              </div>

              <div className="p-3 rounded-lg border bg-muted/20 space-y-1">
                <span className="text-[10px] uppercase font-bold text-muted-foreground block">
                  2. Reverse Transit
                </span>
                <ReturnTransportStatusBadge status={returnCase.transport_status} />
              </div>

              <div className="p-3 rounded-lg border bg-muted/20 space-y-1">
                <span className="text-[10px] uppercase font-bold text-muted-foreground block">
                  3. Physical Receipt
                </span>
                <ReturnReceiptStatusBadge status={returnCase.receipt_status} />
              </div>

              <div className="p-3 rounded-lg border bg-muted/20 space-y-1">
                <span className="text-[10px] uppercase font-bold text-muted-foreground block">
                  4. QC & Disposition
                </span>
                <ReturnInspectionStatusBadge status={returnCase.inspection_status} />
              </div>
            </div>
          </div>

          {/* 2-Column Split: Details & Operations */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column (7 cols): Order, Lines, Warehouse Receipts */}
            <div className="lg:col-span-7 space-y-6">
              {/* COGS Recovery Card if exists */}
              {returnCase.cogsRecovery && Number(returnCase.cogsRecovery.total_cost) > 0 && (
                <div className="rounded-xl border border-success/30 bg-success/10 p-4 flex items-center justify-between text-success">
                  <div className="flex items-center gap-2.5">
                    <DollarSign className="size-5 shrink-0" />
                    <div>
                      <p className="font-semibold text-sm">Recovered Inventory Valuation</p>
                      <p className="text-xs opacity-90">
                        Credited back to sellable asset valuation upon condition grading.
                      </p>
                    </div>
                  </div>
                  <div className="font-mono text-xl font-bold tabular-nums">
                    {formatWholeTaka(returnCase.cogsRecovery.total_cost)}
                  </div>
                </div>
              )}

              {/* Return Line Items */}
              <div className="rounded-xl border border-border bg-card overflow-hidden">
                <div className="p-4 border-b bg-muted/30 flex items-center justify-between">
                  <span className="font-semibold text-foreground text-sm">
                    Return Line Items ({returnCase.lines.length})
                  </span>
                  <span className="text-xs font-mono text-muted-foreground">Req / Auth / Recv</span>
                </div>

                <div className="divide-y divide-border">
                  {returnCase.lines.map((line) => (
                    <div key={line.id} className="p-3.5 flex items-center justify-between gap-4">
                      <div className="min-w-0 pr-2">
                        <p className="font-medium text-foreground">{line.product_title}</p>
                        <div className="flex items-center gap-2 flex-wrap font-mono text-xs text-muted-foreground">
                          <span>{line.sku}</span>
                          {line.unit_price && (
                            <>
                              <span>•</span>
                              <span>Unit: {formatWholeTaka(line.unit_price)}</span>
                            </>
                          )}
                          {line.requested_variant_label && (
                            <>
                              <span>•</span>
                              <span className="font-sans font-medium text-primary">
                                Exchange for: {line.requested_variant_label}
                              </span>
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

              {/* Warehouse Physical Receipts & QC Inspection */}
              <div className="rounded-xl border border-border bg-card overflow-hidden space-y-0">
                <div className="p-4 border-b bg-muted/30 flex items-center justify-between">
                  <div>
                    <span className="font-semibold text-foreground text-sm block">
                      Physical Receipts & Quality Grading
                    </span>
                    <span className="text-xs text-muted-foreground">
                      Items checked in at facility and assessed for restock vs damage loss
                    </span>
                  </div>

                  {isOpen && uninspectedLines.length > 0 && (
                    <Badge
                      variant="outline"
                      className="bg-warning/10 text-warning border-warning/30 text-xs"
                    >
                      {uninspectedLines.length} item(s) awaiting inspection
                    </Badge>
                  )}
                </div>

                {returnCase.receiptLines.length === 0 ? (
                  <div className="p-8 text-center text-muted-foreground space-y-2">
                    <Warehouse className="size-8 mx-auto opacity-40" />
                    <p className="text-sm font-medium">No physical receipts posted yet</p>
                    <p className="text-xs max-w-sm mx-auto">
                      When the return shipment arrives, post a physical receipt to register items
                      into warehouse inspection hold.
                    </p>
                    {isOpen && (
                      <Button
                        size="sm"
                        className="mt-2 text-xs bg-success text-white hover:bg-success/90 print:hidden"
                        onClick={() => setPostReceiptOpen(true)}
                      >
                        <Warehouse className="size-3.5 mr-1.5" />
                        Post Physical Receipt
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
                          className="p-3.5 flex items-center justify-between gap-4 text-xs"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-foreground text-sm">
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
                            <p className="text-xs text-muted-foreground font-mono">
                              Receipt #{rLine.receipt_number}
                              {locName ? ` (${locName})` : ''} · Inspected {inspected} of {total}
                            </p>
                          </div>

                          <div className="shrink-0 flex items-center gap-2">
                            {remaining > 0 ? (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 text-xs border-primary/40 text-primary hover:bg-primary/10 print:hidden"
                                onClick={() => {
                                  setSelectedReceiptLine(rLine);
                                  setInspectOpen(true);
                                }}
                              >
                                <PackageCheck className="size-3.5 mr-1.5" />
                                Inspect ({remaining} left)
                              </Button>
                            ) : (
                              <Badge
                                variant="outline"
                                className="bg-success/10 text-success border-success/30 text-xs"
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

                {/* Historical Inspection Logs */}
                {returnCase.inspections && returnCase.inspections.length > 0 && (
                  <div className="border-t border-border bg-muted/15 p-4 space-y-2">
                    <span className="text-xs font-semibold text-foreground block">
                      Inspection Outcome History:
                    </span>
                    <div className="space-y-2">
                      {returnCase.inspections.map((insp) => (
                        <div
                          key={insp.id}
                          className="p-2.5 rounded-lg border bg-card text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              {insp.sku && (
                                <span className="font-mono font-semibold text-foreground">
                                  {insp.sku}
                                </span>
                              )}
                              <InventoryDispositionBadge outcome={insp.outcome} />
                            </div>
                            <span className="font-mono text-muted-foreground text-[11px]">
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
            </div>

            {/* Right Column (5 cols): Order & Customer, Reverse Logistics, Refunds */}
            <div className="lg:col-span-5 space-y-6">
              {/* Customer & Reason Card */}
              <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                <span className="font-semibold text-foreground text-sm block">
                  Order &amp; Customer Context
                </span>

                <div className="space-y-2.5 text-xs">
                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground">Original Order:</span>
                    <Link
                      href={`/orders?q=${encodeURIComponent(returnCase.order_number)}`}
                      className="font-mono text-primary font-semibold hover:underline flex items-center gap-1"
                    >
                      #{returnCase.order_display_reference ?? returnCase.order_number}
                      <ExternalLink className="size-3" />
                    </Link>
                  </div>

                  <div className="flex justify-between items-center">
                    <span className="text-muted-foreground">Customer:</span>
                    <span className="font-medium text-foreground">
                      {returnCase.customer_name || 'Guest Buyer'}
                    </span>
                  </div>

                  {returnCase.customer_phone && (
                    <div className="flex justify-between items-center">
                      <span className="text-muted-foreground">Phone:</span>
                      <a
                        href={`tel:${returnCase.customer_phone}`}
                        className="font-mono text-foreground hover:underline flex items-center gap-1"
                      >
                        <Phone className="size-3 text-muted-foreground" />
                        {returnCase.customer_phone}
                      </a>
                    </div>
                  )}

                  {returnCase.customer_email && (
                    <div className="flex justify-between items-center">
                      <span className="text-muted-foreground">Email:</span>
                      <span className="font-mono text-foreground truncate max-w-[200px]">
                        {returnCase.customer_email}
                      </span>
                    </div>
                  )}

                  <div className="pt-2 border-t border-border/60 space-y-1">
                    <span className="text-muted-foreground block text-[11px]">Return Reason:</span>
                    <p className="font-semibold text-foreground text-xs">
                      {formatReturnReason(returnCase.reason_code)}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {getReturnReasonDescription(returnCase.reason_code)}
                    </p>
                  </div>

                  {(returnCase.customer_note || returnCase.reason_text) && (
                    <div className="bg-muted/40 p-3 rounded-lg border text-xs">
                      <strong className="text-foreground block mb-0.5">
                        Customer Context Note:
                      </strong>
                      <p className="text-muted-foreground whitespace-pre-wrap">
                        {returnCase.customer_note || returnCase.reason_text}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Reverse Courier Tracking Card */}
              <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-foreground text-sm">
                    Reverse Courier Tracking
                  </span>
                  {isOpen && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs text-primary gap-1 print:hidden"
                      onClick={() => setReverseShipmentOpen(true)}
                    >
                      <Truck className="size-3" />
                      <span>Book Courier</span>
                    </Button>
                  )}
                </div>

                {returnCase.reverseShipments.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-2 text-center">
                    No reverse courier booking registered.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {returnCase.reverseShipments.map((shipment) => (
                      <div
                        key={shipment.id}
                        className="p-3 rounded-lg border bg-muted/20 flex items-center justify-between text-xs gap-3"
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
                                (ID: {shipment.external_consignment_id})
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

              {/* Linked Refunds Card */}
              <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-semibold text-foreground text-sm block">
                      Finance &amp; Refunds
                    </span>
                    <span className="text-xs text-muted-foreground">
                      Authoritative payment refund records
                    </span>
                  </div>

                  {isOpen && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs text-primary gap-1 print:hidden"
                      onClick={() => setLinkRefundOpen(true)}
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
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3 text-xs"
                        >
                          <div className="flex items-center gap-2.5">
                            <DollarSign className="size-4 text-success shrink-0" />
                            <div>
                              <span className="font-mono font-semibold text-foreground">
                                {canViewRefunds ? (
                                  <Link
                                    href={`/payments?tab=refunds&refundId=${encodeURIComponent(ref.refund_id)}`}
                                    className="text-primary hover:underline"
                                  >
                                    Refund #{refNum}
                                  </Link>
                                ) : (
                                  `Refund #${refNum}`
                                )}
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
                                ? 'bg-success/10 text-success border-success/30 text-xs'
                                : 'bg-info/10 text-info border-info/30 text-xs'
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
            </div>
          </div>
        </div>

        {/* Action Dialogs */}
        <AuthorizeReturnDialog
          returnCase={returnCase}
          open={authorizeOpen}
          onOpenChange={setAuthorizeOpen}
          onSuccess={async () => {
            setSuccessMessage('Return case authorized.');
            await loadCase();
          }}
        />

        <ReverseShipmentDialog
          returnCase={returnCase}
          open={reverseShipmentOpen}
          onOpenChange={setReverseShipmentOpen}
          onSuccess={async () => {
            setSuccessMessage('Reverse shipment recorded.');
            await loadCase();
          }}
        />

        <TransitionTransportDialog
          returnCase={returnCase}
          open={transitionTransportOpen}
          onOpenChange={setTransitionTransportOpen}
          onSuccess={async () => {
            setSuccessMessage('Reverse transport status updated.');
            await loadCase();
          }}
        />

        <PostReturnReceiptDialog
          returnCase={returnCase}
          open={postReceiptOpen}
          onOpenChange={setPostReceiptOpen}
          onSuccess={async () => {
            setSuccessMessage('Physical return receipt posted into inspection.');
            await loadCase();
          }}
        />

        <InspectReceiptLineDialog
          receiptLine={selectedReceiptLine}
          open={inspectOpen}
          onOpenChange={setInspectOpen}
          onSuccess={async () => {
            setSuccessMessage('Condition inspection and inventory disposition posted.');
            await loadCase();
          }}
        />

        <LinkRefundDialog
          returnCase={returnCase}
          open={linkRefundOpen}
          onOpenChange={setLinkRefundOpen}
          onSuccess={async () => {
            setSuccessMessage('Refund linked to return case.');
            await loadCase();
          }}
        />

        <CancelReturnDialog
          returnCase={returnCase}
          open={cancelOpen}
          onOpenChange={setCancelOpen}
          onSuccess={async () => {
            setSuccessMessage('Return case cancelled.');
            await loadCase();
          }}
        />
      </AdminPage>
    </TooltipProvider>
  );
}
