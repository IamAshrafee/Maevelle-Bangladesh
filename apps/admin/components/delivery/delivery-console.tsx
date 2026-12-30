'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Boxes, PackagePlus, RotateCcw, Truck } from 'lucide-react';
import type { CourierAccountDto, DeliveryClaimDto, DeliveryDto } from '@maevelle/contracts';

import { Button } from '@/components/ui/button';
import { AdminPage, PageHeader } from '@/components/ui/page-shell';
import { RefreshButton } from '@/components/ui/refresh-button';
import { toast } from '@/components/ui/toast';
import { apiRequest, fetchApiData } from '@/lib/api';
import { useQueryParamsSync } from '@/lib/navigation/use-query-params-sync';

import { DeliveryStatsStrip, type DeliveryStatsSummaryData } from './delivery-stats-strip';
import { DeliveryToolbar } from './delivery-toolbar';
import { DeliveryTable } from './delivery-table';
import { DeliveryDetailPanel } from './panels/delivery-detail-panel';
import { DeliveryPrintableLabel } from './delivery-printable-label';
import { DeliveryCreateDialog } from './delivery-create-dialog';
import { CourierBookingDialog } from './courier-booking-dialog';

// Dialog Modals
import {
  ConfirmDeliveryActionDialog,
  type DeliveryConfirmActionType,
  CancelBookingDialog,
  RecordDeliveryAttemptDialog,
  ReconcileUnknownBookingDialog,
  ResolveExceptionDialog,
  OpenClaimDialog,
  TransitionClaimDialog,
} from './dialogs';
import { PathaoBookingDialog } from './pathao-booking-dialog';
import { ManualBookingDialog } from './manual-booking-dialog';

interface PaginatedDeliveriesResponse {
  readonly data?: readonly DeliveryDto[];
  readonly meta?: {
    readonly pagination?: {
      readonly page: number;
      readonly pageSize: number;
      readonly totalItems?: number;
      readonly total?: number;
      readonly totalPages: number;
    };
    readonly stats?: DeliveryStatsSummaryData;
  };
}

export function DeliveryConsole() {
  const { searchParams, setParams } = useQueryParamsSync();

  // Read URL query params
  const urlSelected = searchParams?.get('selected') ?? undefined;
  const urlQuery = searchParams?.get('q') ?? searchParams?.get('search') ?? '';
  const urlStatus = searchParams?.get('status') ?? 'ALL';
  const urlCarrier = searchParams?.get('carrier') ?? 'ALL';
  const urlMethodCode = searchParams?.get('methodCode') ?? 'ALL';
  const urlPage = Math.max(1, parseInt(searchParams?.get('page') ?? '1', 10) || 1);

  // Core Data State
  const [deliveries, setDeliveries] = useState<readonly DeliveryDto[]>([]);
  const [courierAccounts, setCourierAccounts] = useState<readonly CourierAccountDto[]>([]);
  const [stats, setStats] = useState<DeliveryStatsSummaryData | undefined>(undefined);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Multi-Selection Checkbox State
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());

  // Dialog States
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [bookingDialogOpen, setBookingDialogOpen] = useState(false);
  const [defaultCarrierMode, setDefaultCarrierMode] = useState<'automated' | 'manual'>('automated');
  const [confirmAction, setConfirmAction] = useState<DeliveryConfirmActionType | null>(null);
  const [cancelBookingOpen, setCancelBookingOpen] = useState(false);
  const [pathaoDialogOpen, setPathaoDialogOpen] = useState(false);
  const [manualDialogOpen, setManualDialogOpen] = useState(false);
  const [attemptDialogOpen, setAttemptDialogOpen] = useState(false);
  const [reconcileDialogOpen, setReconcileDialogOpen] = useState(false);
  const [resolveExceptionId, setResolveExceptionId] = useState<string | null>(null);
  const [openClaimModal, setOpenClaimModal] = useState(false);
  const [transitioningClaim, setTransitioningClaim] = useState<DeliveryClaimDto | null>(null);

  // Synchronized Navigation State Setters
  const setSelectedId = useCallback(
    (id: string | undefined) => {
      setParams({ selected: id || null });
    },
    [setParams],
  );

  const setQuery = useCallback(
    (q: string) => {
      setParams({ q: q.trim() || null, page: 1 });
    },
    [setParams],
  );

  const setStatusFilter = useCallback(
    (status: string) => {
      setParams({ status: status === 'ALL' ? null : status, page: 1 });
    },
    [setParams],
  );

  const setCarrierFilter = useCallback(
    (carrier: string) => {
      setParams({ carrier: carrier === 'ALL' ? null : carrier, page: 1 });
    },
    [setParams],
  );

  const setMethodFilter = useCallback(
    (methodCode: string) => {
      setParams({ methodCode: methodCode === 'ALL' ? null : methodCode, page: 1 });
    },
    [setParams],
  );

  const setPage = useCallback(
    (newPage: number) => {
      setParams({ page: newPage > 1 ? newPage : null });
    },
    [setParams],
  );

  const handleResetFilters = useCallback(() => {
    setParams({ q: null, status: null, carrier: null, methodCode: null, page: 1 });
  }, [setParams]);

  // Fetch paginated deliveries, stats, and courier accounts from backend
  const reload = useCallback(async () => {
    try {
      const queryParams = new URLSearchParams({
        page: String(urlPage),
        pageSize: '25',
      });
      if (urlQuery.trim()) queryParams.set('search', urlQuery.trim());
      if (urlStatus && urlStatus !== 'ALL') queryParams.set('status', urlStatus);
      if (urlMethodCode && urlMethodCode !== 'ALL') queryParams.set('methodCode', urlMethodCode);

      const [dResult, accountsResult] = await Promise.all([
        apiRequest<PaginatedDeliveriesResponse | readonly DeliveryDto[]>(
          `/admin/deliveries?${queryParams.toString()}`,
        ),
        fetchApiData<readonly CourierAccountDto[]>('/admin/deliveries/courier-accounts').catch(
          () => [],
        ),
      ]);

      let items: readonly DeliveryDto[] = [];
      let total = 0;
      let pages = 1;

      if (Array.isArray(dResult)) {
        items = dResult;
        total = dResult.length;
        pages = Math.max(1, Math.ceil(total / 25));
      } else if (dResult && typeof dResult === 'object') {
        const paginated = dResult as PaginatedDeliveriesResponse;
        items = paginated.data ?? [];
        total =
          paginated.meta?.pagination?.totalItems ??
          paginated.meta?.pagination?.total ??
          items.length;
        pages = paginated.meta?.pagination?.totalPages ?? Math.max(1, Math.ceil(total / 25));
        if (paginated.meta?.stats) {
          setStats(paginated.meta.stats);
        }
      }

      setDeliveries(items);
      setCourierAccounts(accountsResult ?? []);
      setTotalCount(total);
      setTotalPages(pages);
    } catch (err) {
      toast.add({
        title: 'Error loading deliveries',
        description: err instanceof Error ? err.message : 'Unable to load delivery operations.',
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [urlPage, urlQuery, urlStatus, urlMethodCode]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Client-side carrier filtering if specified
  const filteredDeliveries = useMemo(() => {
    if (!urlCarrier || urlCarrier === 'ALL') return deliveries;
    if (urlCarrier === 'MANUAL') return deliveries.filter((d) => Boolean(d.manualCarrierName));
    return deliveries.filter(
      (d) =>
        d.activeBooking?.providerCode === urlCarrier ||
        (d.manualCarrierName && d.manualCarrierName.toUpperCase().includes(urlCarrier)),
    );
  }, [deliveries, urlCarrier]);

  const selectedDelivery = useMemo(
    () => deliveries.find((d) => d.id === urlSelected) ?? null,
    [deliveries, urlSelected],
  );

  // Multi-Row Selection Handlers
  const handleToggleCheck = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleCheckAll = () => {
    if (filteredDeliveries.length > 0 && filteredDeliveries.every((d) => checkedIds.has(d.id))) {
      setCheckedIds(new Set());
    } else {
      setCheckedIds(new Set(filteredDeliveries.map((d) => d.id)));
    }
  };

  const handleClearSelection = () => {
    setCheckedIds(new Set());
  };

  const handleBatchPrint = () => {
    window.print();
  };

  // Execution Handlers for Dialog Confirmations
  const handleConfirmActionExecution = async () => {
    if (!confirmAction || !selectedDelivery) return;
    setBusy(true);
    try {
      if (confirmAction === 'initiate-rto') {
        await fetchApiData(`/admin/deliveries/${selectedDelivery.id}/initiate-rto`, {
          method: 'POST',
          headers: { 'idempotency-key': crypto.randomUUID() },
          body: JSON.stringify({}),
        });
        toast.add({
          title: 'RTO Initiated',
          description: `Return-to-origin has been initiated for shipment ${selectedDelivery.deliveryNumber}.`,
          type: 'success',
        });
      } else {
        const body =
          confirmAction === 'failed'
            ? { version: selectedDelivery.version, reasonCode: 'CARRIER_DELIVERY_FAILED' }
            : { version: selectedDelivery.version };

        await fetchApiData(`/admin/deliveries/${selectedDelivery.id}/${confirmAction}`, {
          method: 'POST',
          headers: { 'idempotency-key': crypto.randomUUID() },
          body: JSON.stringify(body),
        });
        toast.add({
          title: `Delivery ${confirmAction} successful`,
          description: `Shipment ${selectedDelivery.deliveryNumber} status has been updated.`,
          type: 'success',
        });
      }
      setConfirmAction(null);
      await reload();
    } catch (err) {
      toast.add({
        title: 'Action failed',
        description: err instanceof Error ? err.message : 'The delivery command was rejected.',
        type: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmCancelBooking = async (reason: string) => {
    if (!selectedDelivery) return;
    setBusy(true);
    try {
      await fetchApiData(`/admin/deliveries/${selectedDelivery.id}/cancel-booking`, {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({ version: selectedDelivery.version, reason }),
      });
      toast.add({
        title: 'Booking Cancelled',
        description: `Courier booking for shipment ${selectedDelivery.deliveryNumber} was cancelled.`,
        type: 'success',
      });
      setCancelBookingOpen(false);
      await reload();
    } catch (err) {
      toast.add({
        title: 'Cancellation failed',
        description: err instanceof Error ? err.message : 'Could not cancel courier booking.',
        type: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateDeliverySuccess = async (createdDeliveryId?: string) => {
    toast.add({
      title: 'Delivery Shipment Prepared',
      description:
        'Shipment has been created from fulfillment and is ready for courier assignment.',
      type: 'success',
    });
    await reload();
    if (createdDeliveryId) {
      setSelectedId(createdDeliveryId);
    }
  };

  const activeException = selectedDelivery?.exceptions.find((ex) => ex.id === resolveExceptionId);
  const hasActiveFilters = Boolean(
    urlQuery.trim() ||
      (urlStatus && urlStatus !== 'ALL') ||
      (urlCarrier && urlCarrier !== 'ALL') ||
      (urlMethodCode && urlMethodCode !== 'ALL'),
  );

  return (
    <>
      <div className="print:hidden">
        <AdminPage variant="wide">
          <PageHeader
            eyebrow="Operations / Logistics"
            title="Deliveries"
            description="Book couriers (Pathao, Steadfast, in-house fleet), record physical handover, trace carrier milestones, manage exceptions, and handle RTO."
            actions={
              <>
                {/* Primary Action to Prepare Delivery */}
                <Button
                  variant="default"
                  onClick={() => setCreateDialogOpen(true)}
                  className="gap-1.5 shadow-2xs"
                >
                  <PackagePlus className="size-4" /> Prepare Delivery
                </Button>

                <Button
                  render={<Link href="/fulfillments" />}
                  variant="outline"
                  className="gap-1.5 bg-card"
                >
                  <Boxes className="size-4" /> Fulfillments
                </Button>

                <Button
                  render={<Link href="/delivery/couriers" />}
                  variant="outline"
                  className="gap-1.5 bg-card"
                >
                  <Truck className="size-4" /> Couriers & Accounts
                </Button>

                <Button render={<Link href="/rto" />} variant="outline" className="gap-1.5 bg-card">
                  <RotateCcw className="size-4" /> RTO Queue
                </Button>

                <RefreshButton
                  variant="ghost"
                  loading={loading}
                  onRefresh={() => void reload()}
                  tooltip="Refresh shipments"
                />
              </>
            }
          />

          {/* Interactive Operational Metrics Strip */}
          <DeliveryStatsStrip
            deliveries={deliveries}
            totalCount={totalCount}
            stats={stats}
            activeFilter={urlStatus}
            onSelectFilter={setStatusFilter}
          />

          {/* Search, Filter & Bulk Toolbar */}
          <DeliveryToolbar
            query={urlQuery}
            onQueryChange={setQuery}
            statusFilter={urlStatus}
            onStatusFilterChange={setStatusFilter}
            carrierFilter={urlCarrier}
            onCarrierFilterChange={setCarrierFilter}
            methodFilter={urlMethodCode}
            onMethodFilterChange={setMethodFilter}
            courierAccounts={courierAccounts}
            totalItemsCount={totalCount}
            selectedCount={checkedIds.size}
            onClearSelection={handleClearSelection}
            onBatchPrint={handleBatchPrint}
            onResetFilters={handleResetFilters}
          />

          {/* Master-Detail Layout */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* Table Column */}
            <div className={selectedDelivery ? 'xl:col-span-7' : 'xl:col-span-12'}>
              <DeliveryTable
                items={filteredDeliveries}
                loading={loading}
                selectedId={urlSelected}
                onSelectDelivery={(id) => setSelectedId(id === urlSelected ? undefined : id)}
                checkedIds={checkedIds}
                onToggleCheck={handleToggleCheck}
                onToggleCheckAll={handleToggleCheckAll}
                page={urlPage}
                totalPages={totalPages}
                totalCount={totalCount}
                pageSize={25}
                onPageChange={setPage}
                hasActiveFilters={hasActiveFilters}
                onResetFilters={handleResetFilters}
                onPrepareDelivery={() => setCreateDialogOpen(true)}
              />
            </div>

            {/* Detail Column (Persistent on Desktop, Slide-Over Sheet on Mobile/Tablet) */}
            {selectedDelivery ? (
              <div className="xl:col-span-5">
                <DeliveryDetailPanel
                  delivery={selectedDelivery}
                  busy={busy}
                  onClose={() => setSelectedId(undefined)}
                  onOpenBooking={() => {
                    setDefaultCarrierMode('automated');
                    setBookingDialogOpen(true);
                  }}
                  onOpenPathao={() => {
                    setDefaultCarrierMode('automated');
                    setBookingDialogOpen(true);
                  }}
                  onOpenManual={() => {
                    setDefaultCarrierMode('manual');
                    setBookingDialogOpen(true);
                  }}
                  onOpenReconcile={() => setReconcileDialogOpen(true)}
                  onOpenCancelBooking={() => setCancelBookingOpen(true)}
                  onOpenAttempt={() => setAttemptDialogOpen(true)}
                  onOpenClaimModal={() => setOpenClaimModal(true)}
                  onSelectResolveException={setResolveExceptionId}
                  onSelectTransitionClaim={setTransitioningClaim}
                  onRequestAction={setConfirmAction}
                  onReload={reload}
                />
              </div>
            ) : null}
          </div>

          {/* Primary Action Modal: Prepare Delivery Consignment from Fulfillment */}
          <DeliveryCreateDialog
            open={createDialogOpen}
            onOpenChange={setCreateDialogOpen}
            onSuccess={handleCreateDeliverySuccess}
          />

          {/* Unified Multi-Carrier Booking Dialog (Supports Pathao, Steadfast & Manual) */}
          {selectedDelivery ? (
            <CourierBookingDialog
              open={bookingDialogOpen}
              onOpenChange={setBookingDialogOpen}
              deliveryId={selectedDelivery.id}
              version={selectedDelivery.version}
              deliveryNumber={selectedDelivery.deliveryNumber}
              recipient={selectedDelivery.recipient}
              cod={selectedDelivery.cod}
              courierAccounts={courierAccounts}
              defaultCarrierMode={defaultCarrierMode}
              onSuccess={async () => {
                toast.add({
                  title: 'Courier Booking Complete',
                  description: `Consignment tracking reference is now active for ${selectedDelivery.deliveryNumber}.`,
                  type: 'success',
                });
                await reload();
              }}
            />
          ) : null}

          {/* Accessible Action Confirmation Dialog */}
          <ConfirmDeliveryActionDialog
            open={Boolean(confirmAction)}
            onOpenChange={(open) => {
              if (!open) setConfirmAction(null);
            }}
            action={confirmAction}
            delivery={selectedDelivery}
            onConfirm={handleConfirmActionExecution}
            loading={busy}
          />

          {/* Cancel Booking Dialog */}
          <CancelBookingDialog
            open={cancelBookingOpen}
            onOpenChange={setCancelBookingOpen}
            delivery={selectedDelivery}
            onConfirm={handleConfirmCancelBooking}
            loading={busy}
          />

          {/* Specific Dialogs */}
          {selectedDelivery ? (
            <>
              <PathaoBookingDialog
                open={pathaoDialogOpen}
                onOpenChange={setPathaoDialogOpen}
                deliveryId={selectedDelivery.id}
                version={selectedDelivery.version}
                deliveryNumber={selectedDelivery.deliveryNumber}
                recipient={selectedDelivery.recipient}
                cod={selectedDelivery.cod}
                courierAccounts={courierAccounts}
                onSuccess={async () => {
                  toast.add({
                    title: 'Pathao Booking Submitted',
                    description: 'Pathao booking requested. Consignment tracking is now active.',
                    type: 'success',
                  });
                  await reload();
                }}
              />

              <ManualBookingDialog
                open={manualDialogOpen}
                onOpenChange={setManualDialogOpen}
                deliveryId={selectedDelivery.id}
                version={selectedDelivery.version}
                deliveryNumber={selectedDelivery.deliveryNumber}
                onSuccess={async () => {
                  toast.add({
                    title: 'Manual Booking Recorded',
                    description: 'Consignment tracking reference has been saved.',
                    type: 'success',
                  });
                  await reload();
                }}
              />

              <RecordDeliveryAttemptDialog
                open={attemptDialogOpen}
                onOpenChange={setAttemptDialogOpen}
                deliveryId={selectedDelivery.id}
                version={selectedDelivery.version}
                deliveryNumber={selectedDelivery.deliveryNumber}
                onSuccess={async () => {
                  toast.add({
                    title: 'Attempt Logged',
                    description: 'Delivery attempt details have been recorded.',
                    type: 'success',
                  });
                  await reload();
                }}
              />

              {selectedDelivery.activeBooking ? (
                <ReconcileUnknownBookingDialog
                  open={reconcileDialogOpen}
                  onOpenChange={setReconcileDialogOpen}
                  deliveryId={selectedDelivery.id}
                  version={selectedDelivery.version}
                  deliveryNumber={selectedDelivery.deliveryNumber}
                  activeBookingId={selectedDelivery.activeBooking.id}
                  onSuccess={async () => {
                    toast.add({
                      title: 'Booking Outcome Reconciled',
                      description: 'Consignment verification status has been recorded.',
                      type: 'success',
                    });
                    await reload();
                  }}
                />
              ) : null}

              {activeException ? (
                <ResolveExceptionDialog
                  open={Boolean(resolveExceptionId)}
                  onOpenChange={(op) => {
                    if (!op) setResolveExceptionId(null);
                  }}
                  deliveryId={selectedDelivery.id}
                  version={selectedDelivery.version}
                  exceptionId={activeException.id}
                  exceptionSummary={activeException.summary}
                  onSuccess={async () => {
                    toast.add({
                      title: 'Exception Resolved',
                      description: 'Delivery exception has been marked resolved.',
                      type: 'success',
                    });
                    setResolveExceptionId(null);
                    await reload();
                  }}
                />
              ) : null}

              <OpenClaimDialog
                open={openClaimModal}
                onOpenChange={setOpenClaimModal}
                deliveryId={selectedDelivery.id}
                version={selectedDelivery.version}
                deliveryNumber={selectedDelivery.deliveryNumber}
                defaultCurrency={selectedDelivery.cod.currency}
                onSuccess={async () => {
                  toast.add({
                    title: 'Claim Opened',
                    description: 'Courier dispute claim has been created.',
                    type: 'success',
                  });
                  await reload();
                }}
              />

              {transitioningClaim ? (
                <TransitionClaimDialog
                  open={Boolean(transitioningClaim)}
                  onOpenChange={(op) => {
                    if (!op) setTransitioningClaim(null);
                  }}
                  deliveryId={selectedDelivery.id}
                  claim={transitioningClaim}
                  onSuccess={async () => {
                    toast.add({
                      title: 'Claim Updated',
                      description: 'Courier claim status has been transitioned.',
                      type: 'success',
                    });
                    setTransitioningClaim(null);
                    await reload();
                  }}
                />
              ) : null}
            </>
          ) : null}
        </AdminPage>
      </div>

      {/* Hidden print document layout (supports both single selected delivery and batch checked deliveries) */}
      <div className="hidden print:block">
        {checkedIds.size > 0 ? (
          filteredDeliveries
            .filter((d) => checkedIds.has(d.id))
            .map((d) => <DeliveryPrintableLabel key={d.id} delivery={d} />)
        ) : selectedDelivery ? (
          <DeliveryPrintableLabel delivery={selectedDelivery} />
        ) : null}
      </div>
    </>
  );
}
