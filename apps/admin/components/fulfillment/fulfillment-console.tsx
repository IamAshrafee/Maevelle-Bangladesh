'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, CheckCircle2, Truck } from 'lucide-react';
import type { FulfillmentDto, WarehouseLocationDto } from '@maevelle/contracts';

import { Button } from '@/components/ui/button';
import { AdminPage, PageHeader } from '@/components/ui/page-shell';
import { fetchApiData } from '@/lib/api';

import { FulfillmentCreateDialog } from './fulfillment-create-dialog';
import { FulfillmentDetailPanel } from './fulfillment-detail-panel';
import { FulfillmentPrintablePicklist } from './fulfillment-printable-picklist';
import { FulfillmentStatsStrip } from './fulfillment-stats-strip';
import { FulfillmentTable } from './fulfillment-table';
import { FulfillmentToolbar } from './fulfillment-toolbar';

export function FulfillmentConsole() {
  const searchParams = useSearchParams();
  const urlSelected = searchParams.get('selected');
  const urlQuery = searchParams.get('q') || searchParams.get('search');
  const urlStatus = searchParams.get('status');

  const [fulfillments, setFulfillments] = useState<readonly FulfillmentDto[]>([]);
  const [locations, setLocations] = useState<readonly WarehouseLocationDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | undefined>(urlSelected ?? undefined);
  const [detailOpen, setDetailOpen] = useState(false);
  const [query, setQuery] = useState(urlQuery ?? '');
  const [statusFilter, setStatusFilter] = useState(urlStatus ?? 'ALL');
  const [locationFilter, setLocationFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [printableItem, setPrintableItem] = useState<FulfillmentDto | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; tone: 'success' | 'danger' } | null>(
    null,
  );

  const reload = useCallback(async () => {
    try {
      const [fData, lData] = await Promise.all([
        fetchApiData<readonly FulfillmentDto[]>('/admin/fulfillments?pageSize=100'),
        fetchApiData<readonly WarehouseLocationDto[]>('/admin/warehouse/locations'),
      ]);
      const list = fData || [];
      setFulfillments(list);
      const eligibleLocs = (lData || []).filter((l) => l.capabilities.includes('STOCK_HOLDING'));
      setLocations(eligibleLocs);

      // Restore selected fulfillment if it exists in refreshed list
      if (selectedId) {
        const stillExists = list.some((f) => f.id === selectedId);
        if (!stillExists && !urlSelected) {
          setSelectedId(undefined);
          setDetailOpen(false);
        }
      }
    } catch (err) {
      setFeedback({
        message: err instanceof Error ? err.message : 'Failed to load fulfillment data.',
        tone: 'danger',
      });
    } finally {
      setLoading(false);
    }
  }, [selectedId, urlSelected]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Handle URL selection on load
  useEffect(() => {
    if (urlSelected && fulfillments.some((f) => f.id === urlSelected)) {
      setSelectedId(urlSelected);
      setDetailOpen(true);
    }
  }, [urlSelected, fulfillments]);

  const selectedFulfillment = useMemo(
    () => fulfillments.find((f) => f.id === selectedId) ?? null,
    [fulfillments, selectedId],
  );

  // Filtered items based on search query, status tab, and warehouse location
  const filteredItems = useMemo(() => {
    const term = query.trim().toLowerCase();
    return fulfillments.filter((item) => {
      // Status filter
      const matchesStatus =
        statusFilter === 'ALL' ||
        (statusFilter === 'READY'
          ? item.status === 'READY' || item.status === 'DRAFT'
          : item.status === statusFilter);

      // Location filter
      const matchesLocation = locationFilter === 'ALL' || item.locationId === locationFilter;

      // Text search
      const matchesSearch =
        !term ||
        item.fulfillmentNumber.toLowerCase().includes(term) ||
        item.orderNumber.toLowerCase().includes(term) ||
        item.locationName.toLowerCase().includes(term) ||
        (item.recipient?.name && item.recipient.name.toLowerCase().includes(term)) ||
        (item.recipient?.phone && item.recipient.phone.includes(term)) ||
        (item.recipient?.city && item.recipient.city.toLowerCase().includes(term)) ||
        (item.delivery?.deliveryNumber &&
          item.delivery.deliveryNumber.toLowerCase().includes(term)) ||
        (item.delivery?.trackingReference &&
          item.delivery.trackingReference.toLowerCase().includes(term)) ||
        item.lines.some(
          (l) => l.sku.toLowerCase().includes(term) || l.productTitle.toLowerCase().includes(term),
        );

      return matchesStatus && matchesLocation && matchesSearch;
    });
  }, [fulfillments, query, statusFilter, locationFilter]);

  const handleSelectFulfillment = (id: string) => {
    setSelectedId(id);
    setDetailOpen(true);
  };

  const handlePrintPicklist = (fulfillment: FulfillmentDto) => {
    setPrintableItem(fulfillment);
    setTimeout(() => {
      window.print();
    }, 150);
  };

  const handleResetFilters = () => {
    setQuery('');
    setStatusFilter('ALL');
    setLocationFilter('ALL');
    setPage(1);
  };

  const handleQueryChange = (q: string) => {
    setQuery(q);
    setPage(1);
  };

  const handleStatusFilterChange = (s: string) => {
    setStatusFilter(s);
    setPage(1);
  };

  const handleLocationFilterChange = (loc: string) => {
    setLocationFilter(loc);
    setPage(1);
  };

  return (
    <>
      <div className="print:hidden">
        <AdminPage variant="wide" className="space-y-6 pb-12">
          {/* Page Header */}
          <PageHeader
            eyebrow="Operations / Fulfillment & Logistics"
            title="Fulfillments"
            description="Manage warehouse picklists, physical barcode packing verification, and courier dispatch handovers."
            actions={
              <div className="flex items-center gap-2 flex-wrap">
                <FulfillmentCreateDialog
                  locations={locations}
                  onSuccess={async (newId) => {
                    setFeedback({
                      message: 'Fulfillment order created successfully.',
                      tone: 'success',
                    });
                    await reload();
                    if (newId) {
                      setSelectedId(newId);
                      setDetailOpen(true);
                    }
                  }}
                />
                <Button
                  render={<Link href="/deliveries" />}
                  variant="outline"
                  className="gap-1.5 shadow-2xs"
                >
                  <Truck className="size-4 text-muted-foreground" />
                  <span>Open Deliveries</span>
                </Button>
              </div>
            }
          />

          {/* Feedback Banner */}
          {feedback ? (
            <div
              className={`rounded-xl border p-3.5 text-xs flex items-center justify-between gap-3 shadow-2xs ${
                feedback.tone === 'success'
                  ? 'border-emerald-500/20 bg-emerald-50/50 text-emerald-900 dark:bg-emerald-950/20 dark:text-emerald-300'
                  : 'border-destructive/30 bg-destructive/10 text-destructive'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {feedback.tone === 'success' ? (
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <AlertCircle className="size-4 shrink-0" />
                )}
                <span className="font-medium">{feedback.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                className="text-xs font-semibold hover:opacity-80 underline underline-offset-2"
              >
                Dismiss
              </button>
            </div>
          ) : null}

          {/* KPI Summary Stats Strip */}
          <FulfillmentStatsStrip
            fulfillments={fulfillments}
            activeStatusFilter={statusFilter}
            onSelectStatusFilter={handleStatusFilterChange}
          />

          {/* Search, Filter Tabs & Warehouse Selector Toolbar */}
          <FulfillmentToolbar
            query={query}
            onQueryChange={handleQueryChange}
            statusFilter={statusFilter}
            onStatusFilterChange={handleStatusFilterChange}
            locationFilter={locationFilter}
            onLocationFilterChange={handleLocationFilterChange}
            locations={locations}
            totalCount={fulfillments.length}
            filteredCount={filteredItems.length}
            loading={loading}
            onRefresh={() => void reload()}
            onResetFilters={handleResetFilters}
          />

          {/* Core Table View */}
          <FulfillmentTable
            items={filteredItems}
            loading={loading}
            selectedId={selectedId}
            onSelectFulfillment={handleSelectFulfillment}
            onPrintPicklist={handlePrintPicklist}
            hasActiveFilters={
              query.trim() !== '' || statusFilter !== 'ALL' || locationFilter !== 'ALL'
            }
            onResetFilters={handleResetFilters}
            page={page}
            onPageChange={setPage}
          />

          {/* Fulfillment Detail Panel (Slide-over drawer on mobile/desktop) */}
          <FulfillmentDetailPanel
            fulfillment={selectedFulfillment}
            open={detailOpen}
            onOpenChange={setDetailOpen}
            onFulfillmentUpdated={reload}
            onPrintPicklist={handlePrintPicklist}
          />
        </AdminPage>
      </div>

      {/* Hidden document that appears during browser printing */}
      {printableItem ? <FulfillmentPrintablePicklist fulfillment={printableItem} /> : null}
    </>
  );
}
