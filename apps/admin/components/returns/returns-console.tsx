'use client';

import * as React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RefreshCw,
  ScanBarcode,
  Search,
  X,
} from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useDeferredValue, useEffect, useState, useCallback } from 'react';

import { AdminPage, PageActions, PageHeader } from '@/components/ui/page-shell';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { WorkspaceTabs, type WorkspaceTabItem } from '@/components/ui/workspace-tabs';
import { ListFilterBar, ListResultsSummary } from '@/components/workspaces/list-workspace';

import {
  AuthorizeReturnDialog,
  CancelReturnDialog,
  InspectReceiptLineDialog,
  LinkRefundDialog,
  PostReturnReceiptDialog,
  ReverseShipmentDialog,
  TransitionTransportDialog,
} from '@/components/returns/return-action-dialogs';
import { ReturnCreateDialog } from '@/components/returns/return-create-dialog';
import { RtoCreateDialog } from '@/components/returns/rto-create-dialog';
import { ReturnUnitIntakeDialog } from '@/components/returns/return-unit-intake-dialog';
import { ReturnsKpiStrip } from '@/components/returns/returns-kpi-strip';
import { ReturnsTable } from '@/components/returns/returns-table';
import { ReturnDetailSheet } from '@/components/returns/return-detail-sheet';

import { fetchApiData } from '@/lib/api';
import type {
  ReturnCaseDetailItem,
  ReturnCaseListItem,
  ReturnCaseType,
  ReturnOperationalQueue,
  ReturnsSummaryDto,
} from './types';

interface ReturnsConsoleProps {
  readonly initialTab?: 'customer' | 'rto';
}

export function ReturnsConsole({ initialTab = 'customer' }: ReturnsConsoleProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // Active Tab: Customer Returns vs RTO (URL query parameter takes precedence)
  const activeTabParam = searchParams.get('tab');
  const activeTab: ReturnCaseType =
    activeTabParam === 'rto'
      ? 'RTO'
      : activeTabParam === 'customer'
        ? 'CUSTOMER_RETURN'
        : initialTab === 'rto'
          ? 'RTO'
          : 'CUSTOMER_RETURN';

  // Filters from URL
  const selectedIdFromUrl = searchParams.get('selected');
  const pageFromUrl = Math.max(1, Number(searchParams.get('page')) || 1);
  const queueFromUrl = (searchParams.get('queue') as ReturnOperationalQueue) || 'ALL';
  const queryFromUrl = searchParams.get('q') || '';
  const statusFromUrl = searchParams.get('status') || 'ALL';
  const createOrderIdFromUrl = searchParams.get('orderId') || undefined;

  // State
  const [cases, setCases] = useState<readonly ReturnCaseListItem[]>([]);
  const [selectedCase, setSelectedCase] = useState<ReturnCaseDetailItem | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  // Pagination state
  const [page, setPage] = useState(pageFromUrl);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);

  // Filter state
  const [searchQuery, setSearchQuery] = useState(queryFromUrl);
  const deferredSearch = useDeferredValue(searchQuery);
  const [operationalQueue, setOperationalQueue] = useState<ReturnOperationalQueue>(queueFromUrl);
  const [statusFilter, setStatusFilter] = useState(statusFromUrl);

  // Summary KPIs from server
  const [summary, setSummary] = useState<ReturnsSummaryDto | null>(null);

  // Dialog states
  const [authorizeOpen, setAuthorizeOpen] = useState(false);
  const [reverseShipmentOpen, setReverseShipmentOpen] = useState(false);
  const [transitionTransportOpen, setTransitionTransportOpen] = useState(false);
  const [postReceiptOpen, setPostReceiptOpen] = useState(false);
  const [inspectOpen, setInspectOpen] = useState(false);
  const [selectedReceiptLine, setSelectedReceiptLine] = useState<
    ReturnCaseDetailItem['receiptLines'][0] | null
  >(null);
  const [linkRefundOpen, setLinkRefundOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [returnUnitScanOpen, setReturnUnitScanOpen] = useState(false);

  // Sync tab change
  const handleTabChange = (val: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', val === 'RTO' ? 'rto' : 'customer');
    params.set('page', '1');
    params.delete('selected');
    params.delete('queue');
    setPage(1);
    setOperationalQueue('ALL');
    router.replace(`${pathname}?${params.toString()}`);
  };

  // Sync queue change
  const handleQueueChange = (queue: ReturnOperationalQueue) => {
    setOperationalQueue(queue);
    setPage(1);
    const params = new URLSearchParams(searchParams.toString());
    if (queue === 'ALL') {
      params.delete('queue');
    } else {
      params.set('queue', queue);
    }
    params.set('page', '1');
    router.replace(`${pathname}?${params.toString()}`);
  };

  // Sync search input
  const handleSearchChange = (val: string) => {
    setSearchQuery(val);
    setPage(1);
  };

  // Fetch full detail for a return case
  const fetchCaseDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    try {
      const res = await fetchApiData<{ data: ReturnCaseDetailItem } | ReturnCaseDetailItem>(
        `/admin/returns/${id}`,
      );
      const data = (res && 'data' in res ? res.data : res) as ReturnCaseDetailItem;
      setSelectedCase(data);
      setSheetOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load return case details');
    } finally {
      setDetailLoading(false);
    }
  }, []);

  // Fetch summary metrics
  const loadSummary = useCallback(async () => {
    try {
      const res = await fetchApiData<{ data: ReturnsSummaryDto } | ReturnsSummaryDto>(
        '/admin/returns/summary',
      );
      const data = (res && 'data' in res ? res.data : res) as ReturnsSummaryDto;
      setSummary(data);
    } catch {
      // Summary is supplementary
    }
  }, []);

  // Fetch returns list
  const loadCases = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      params.set('caseType', activeTab);
      params.set('page', String(page));
      params.set('pageSize', '25');

      if (deferredSearch.trim()) {
        params.set('search', deferredSearch.trim());
      }
      if (statusFilter !== 'ALL') {
        params.set('status', statusFilter);
      }
      if (operationalQueue !== 'ALL') {
        params.set('operationalQueue', operationalQueue);
      }

      const res = await fetchApiData<
        | {
            items: readonly ReturnCaseListItem[];
            pagination: { page: number; pageSize: number; totalItems: number; totalPages: number };
          }
        | readonly ReturnCaseListItem[]
      >(`/admin/returns?${params.toString()}`);

      let items: readonly ReturnCaseListItem[] = [];
      let total = 0;
      let totalP = 1;

      if (Array.isArray(res)) {
        items = res;
        total = res.length;
        totalP = Math.max(1, Math.ceil(total / 25));
      } else if (res && 'items' in res) {
        items = res.items || [];
        total = res.pagination?.totalItems ?? items.length;
        totalP = res.pagination?.totalPages ?? 1;
      }

      setCases(items);
      setTotalItems(total);
      setTotalPages(totalP);

      // If URL had selected id, load detail
      if (selectedIdFromUrl) {
        void fetchCaseDetail(selectedIdFromUrl);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load returns list');
      setCases([]);
    } finally {
      setLoading(false);
    }
  }, [
    activeTab,
    page,
    deferredSearch,
    statusFilter,
    operationalQueue,
    selectedIdFromUrl,
    fetchCaseDetail,
  ]);

  useEffect(() => {
    void loadCases();
    void loadSummary();
  }, [loadCases, loadSummary]);

  // Handle row selection
  const handleSelectCase = (caseItem: ReturnCaseListItem) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('selected', caseItem.id);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    void fetchCaseDetail(caseItem.id);
  };

  // Close sheet
  const handleSheetOpenChange = (open: boolean) => {
    setSheetOpen(open);
    if (!open) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete('selected');
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    }
  };

  // Clear all filters
  const handleClearFilters = () => {
    setSearchQuery('');
    setStatusFilter('ALL');
    setOperationalQueue('ALL');
    setPage(1);
    const params = new URLSearchParams(searchParams.toString());
    params.delete('q');
    params.delete('status');
    params.delete('queue');
    params.set('page', '1');
    router.replace(`${pathname}?${params.toString()}`);
  };

  const isFiltered =
    searchQuery.trim() !== '' || statusFilter !== 'ALL' || operationalQueue !== 'ALL';

  // Workspace Tabs Items
  const workspaceTabItems: WorkspaceTabItem<ReturnCaseType>[] = [
    {
      value: 'CUSTOMER_RETURN',
      label: 'Customer Returns',
      ...(typeof summary?.totalCustomerReturns === 'number'
        ? { count: summary.totalCustomerReturns }
        : {}),
    },
    {
      value: 'RTO',
      label: 'Return to Origin (RTO)',
      ...(typeof summary?.totalRto === 'number' ? { count: summary.totalRto } : {}),
    },
  ];

  // Operational Queues options
  const queueTabs: { key: ReturnOperationalQueue; label: string; count?: number | undefined }[] =
    activeTab === 'CUSTOMER_RETURN'
      ? [
          {
            key: 'ALL',
            label: 'All Returns',
            ...(typeof summary?.totalCustomerReturns === 'number'
              ? { count: summary.totalCustomerReturns }
              : {}),
          },
          {
            key: 'AWAITING_AUTH',
            label: 'Awaiting Auth',
            ...(typeof summary?.awaitingAuth === 'number' ? { count: summary.awaitingAuth } : {}),
          },
          {
            key: 'IN_TRANSIT',
            label: 'In Reverse Transit',
            ...(typeof summary?.inTransit === 'number' ? { count: summary.inTransit } : {}),
          },
          {
            key: 'AWAITING_RECEIPT',
            label: 'Awaiting Receipt',
            ...(typeof summary?.awaitingReceipt === 'number'
              ? { count: summary.awaitingReceipt }
              : {}),
          },
          {
            key: 'AWAITING_INSPECTION',
            label: 'Pending Inspection',
            ...(typeof summary?.awaitingInspection === 'number'
              ? { count: summary.awaitingInspection }
              : {}),
          },
          {
            key: 'RESOLVED',
            label: 'Resolved / Restocked',
            ...(typeof summary?.resolvedCases === 'number' ? { count: summary.resolvedCases } : {}),
          },
        ]
      : [
          {
            key: 'ALL',
            label: 'All RTO Cases',
            ...(typeof summary?.totalRto === 'number' ? { count: summary.totalRto } : {}),
          },
          {
            key: 'IN_TRANSIT',
            label: 'Returning to Facility',
            ...(typeof summary?.inTransit === 'number' ? { count: summary.inTransit } : {}),
          },
          {
            key: 'AWAITING_RECEIPT',
            label: 'Arrived / Awaiting Check-in',
            ...(typeof summary?.awaitingReceipt === 'number'
              ? { count: summary.awaitingReceipt }
              : {}),
          },
          {
            key: 'AWAITING_INSPECTION',
            label: 'Pending QC Inspection',
            ...(typeof summary?.awaitingInspection === 'number'
              ? { count: summary.awaitingInspection }
              : {}),
          },
          {
            key: 'RESOLVED',
            label: 'Restocked / Completed',
            ...(typeof summary?.resolvedCases === 'number' ? { count: summary.resolvedCases } : {}),
          },
        ];

  return (
    <AdminPage variant="wide" className="space-y-6">
      {/* 1. Header with Eyebrow, Title, Description, and Actions */}
      <PageHeader
        eyebrow="Operations & Reverse Logistics"
        title="Returns & Reverse Logistics"
        badge={
          <Badge variant="outline" className="text-xs font-mono uppercase">
            {activeTab === 'RTO' ? 'Return to Origin' : 'Customer Returns'}
          </Badge>
        }
        description={
          activeTab === 'RTO'
            ? 'Track failed-delivery packages returning from carriers, physical receiving, condition inspection, and stock disposition.'
            : 'Manage buyer return requests, commercial authorizations, reverse shipments, warehouse receipts, and refund linkage.'
        }
        actions={
          <PageActions>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void loadCases();
                void loadSummary();
              }}
              disabled={loading}
              className="h-9 gap-1.5"
            >
              <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>

            {activeTab === 'CUSTOMER_RETURN' ? (
              <ReturnCreateDialog
                initialOrderId={createOrderIdFromUrl}
                defaultOpen={Boolean(createOrderIdFromUrl)}
                onSuccess={async (newId) => {
                  setSuccessMessage('Customer Return request created successfully.');
                  await loadCases();
                  await loadSummary();
                  if (newId) await fetchCaseDetail(newId);
                }}
              />
            ) : (
              <RtoCreateDialog
                onSuccess={async (newId) => {
                  setSuccessMessage('RTO case initiated from failed delivery.');
                  await loadCases();
                  await loadSummary();
                  if (newId) await fetchCaseDetail(newId);
                }}
              />
            )}

            <Button
              variant="outline"
              size="sm"
              onClick={() => setReturnUnitScanOpen(true)}
              className="h-9 gap-1.5"
            >
              <ScanBarcode className="size-4 text-primary" />
              <span className="hidden sm:inline">Receive Serialized Unit</span>
              <span className="sm:hidden">Scan Unit</span>
            </Button>
          </PageActions>
        }
      />

      {/* 2. Global Feedback Alerts */}
      {successMessage && (
        <Alert className="bg-success/10 text-success border-success/30">
          <CheckCircle2 className="size-4" />
          <AlertDescription className="text-sm font-medium">{successMessage}</AlertDescription>
        </Alert>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertDescription className="text-sm">{error}</AlertDescription>
        </Alert>
      )}

      {/* 3. Top-Level Workspace Tabs: Customer Returns vs RTO */}
      <WorkspaceTabs
        items={workspaceTabItems}
        value={activeTab}
        onValueChange={handleTabChange}
        variant="pill"
        ariaLabel="Returns reverse logistics workspace tabs"
      />

      {/* 4. KPI Metrics Strip with Tooltips */}
      <ReturnsKpiStrip
        activeTab={activeTab}
        totalCount={
          activeTab === 'CUSTOMER_RETURN'
            ? (summary?.totalCustomerReturns ?? totalItems)
            : (summary?.totalRto ?? totalItems)
        }
        openCount={summary?.openCases ?? 0}
        pendingAuthCount={summary?.awaitingAuth ?? 0}
        inTransitCount={summary?.inTransit ?? 0}
        awaitingReceiptCount={summary?.awaitingReceipt ?? 0}
        awaitingInspectionCount={summary?.awaitingInspection ?? 0}
        resolvedCount={summary?.resolvedCases ?? 0}
        activeQueue={operationalQueue}
        onSelectQueue={handleQueueChange}
      />

      {/* 5. Operational Queue Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 overscroll-x-contain">
        <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider shrink-0 mr-1 hidden sm:inline">
          Queue:
        </span>
        {queueTabs.map((q) => {
          const isActive = operationalQueue === q.key;
          return (
            <button
              key={q.key}
              type="button"
              onClick={() => handleQueueChange(q.key)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium shrink-0 transition-colors duration-120 ${
                isActive
                  ? 'bg-primary text-primary-foreground shadow-2xs font-semibold'
                  : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <span>{q.label}</span>
              {typeof q.count === 'number' && (
                <span
                  className={`text-[10px] font-mono rounded-full px-1.5 py-0.2 ${
                    isActive
                      ? 'bg-primary-foreground/20 text-primary-foreground'
                      : 'bg-background text-muted-foreground'
                  }`}
                >
                  {q.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 6. Filter & Search Bar */}
      <ListFilterBar className="p-3">
        <div className="flex flex-1 flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          {/* Search Input with Debounce */}
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground pointer-events-none" />
            <Input
              placeholder="Search return #, order #, customer, or phone…"
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              className="pl-8 text-xs h-9"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => handleSearchChange('')}
                className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground p-0.5"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          {/* Status Filter */}
          <div className="w-full sm:w-44">
            <NativeSelect
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="text-xs h-9"
            >
              <NativeSelectOption value="ALL">All Case Statuses</NativeSelectOption>
              <NativeSelectOption value="OPEN">Open Only</NativeSelectOption>
              <NativeSelectOption value="RESOLVED">Resolved Only</NativeSelectOption>
              <NativeSelectOption value="CANCELLED">Cancelled Only</NativeSelectOption>
            </NativeSelect>
          </div>

          {/* Clear Filters Button */}
          {isFiltered && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleClearFilters}
              className="h-9 px-2.5 text-xs text-muted-foreground hover:text-foreground"
            >
              Reset
            </Button>
          )}
        </div>

        {/* Results Counter */}
        <ListResultsSummary
          total={totalItems}
          label={activeTab === 'RTO' ? 'RTO cases' : 'return requests'}
          trailing={
            loading && (
              <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                <Loader2 className="size-3 animate-spin text-primary" /> Updating…
              </span>
            )
          }
        />
      </ListFilterBar>

      {/* 7. Primary Returns Table / Responsive Cards */}
      <ReturnsTable
        cases={cases}
        loading={loading}
        activeTab={activeTab}
        selectedId={selectedCase?.id}
        onSelectCase={handleSelectCase}
        onClearFilters={isFiltered ? handleClearFilters : undefined}
      />

      {/* 8. Server-Side Pagination Bar */}
      {totalPages > 1 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-border">
          <p className="text-xs text-muted-foreground font-mono">
            Showing <strong className="text-foreground">{(page - 1) * 25 + 1}</strong> to{' '}
            <strong className="text-foreground">{Math.min(page * 25, totalItems)}</strong> of{' '}
            <strong className="text-foreground">{totalItems}</strong> records
          </p>

          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1 || loading}
              className="h-8 px-2.5 text-xs gap-1"
            >
              <ChevronLeft className="size-3.5" />
              <span>Previous</span>
            </Button>

            <span className="text-xs font-mono px-2 text-muted-foreground">
              Page <strong className="text-foreground">{page}</strong> of {totalPages}
            </span>

            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages || loading}
              className="h-8 px-2.5 text-xs gap-1"
            >
              <span>Next</span>
              <ChevronRight className="size-3.5" />
            </Button>
          </div>
        </div>
      )}

      {/* 9. Operational Detail Slide-Over Sheet */}
      <ReturnDetailSheet
        open={sheetOpen}
        onOpenChange={handleSheetOpenChange}
        returnCase={selectedCase}
        loading={detailLoading}
        onRefresh={async () => {
          if (selectedCase) await fetchCaseDetail(selectedCase.id);
        }}
        onAuthorize={() => setAuthorizeOpen(true)}
        onReverseShipment={() => setReverseShipmentOpen(true)}
        onTransitionTransport={() => setTransitionTransportOpen(true)}
        onPostReceipt={() => setPostReceiptOpen(true)}
        onInspectLine={(line) => {
          setSelectedReceiptLine(line);
          setInspectOpen(true);
        }}
        onLinkRefund={() => setLinkRefundOpen(true)}
        onCancelCase={() => setCancelOpen(true)}
      />

      {/* 10. Action Dialogs */}
      {selectedCase && (
        <>
          <AuthorizeReturnDialog
            returnCase={selectedCase}
            open={authorizeOpen}
            onOpenChange={setAuthorizeOpen}
            onSuccess={async () => {
              setSuccessMessage('Return case authorized.');
              await loadCases();
              await loadSummary();
              await fetchCaseDetail(selectedCase.id);
            }}
          />

          <ReverseShipmentDialog
            returnCase={selectedCase}
            open={reverseShipmentOpen}
            onOpenChange={setReverseShipmentOpen}
            onSuccess={async () => {
              setSuccessMessage('Reverse shipment recorded.');
              await loadCases();
              await loadSummary();
              await fetchCaseDetail(selectedCase.id);
            }}
          />

          <TransitionTransportDialog
            returnCase={selectedCase}
            open={transitionTransportOpen}
            onOpenChange={setTransitionTransportOpen}
            onSuccess={async () => {
              setSuccessMessage('Reverse transport status updated.');
              await loadCases();
              await loadSummary();
              await fetchCaseDetail(selectedCase.id);
            }}
          />

          <PostReturnReceiptDialog
            returnCase={selectedCase}
            open={postReceiptOpen}
            onOpenChange={setPostReceiptOpen}
            onSuccess={async () => {
              setSuccessMessage('Physical return receipt posted into inspection.');
              await loadCases();
              await loadSummary();
              await fetchCaseDetail(selectedCase.id);
            }}
          />

          <InspectReceiptLineDialog
            receiptLine={selectedReceiptLine}
            open={inspectOpen}
            onOpenChange={setInspectOpen}
            onSuccess={async () => {
              setSuccessMessage('Condition inspection and inventory disposition posted.');
              await loadCases();
              await loadSummary();
              await fetchCaseDetail(selectedCase.id);
            }}
          />

          <LinkRefundDialog
            returnCase={selectedCase}
            open={linkRefundOpen}
            onOpenChange={setLinkRefundOpen}
            onSuccess={async () => {
              setSuccessMessage('Refund linked to return case.');
              await loadCases();
              await loadSummary();
              await fetchCaseDetail(selectedCase.id);
            }}
          />

          <CancelReturnDialog
            returnCase={selectedCase}
            open={cancelOpen}
            onOpenChange={setCancelOpen}
            onSuccess={async () => {
              setSuccessMessage('Return case cancelled.');
              await loadCases();
              await loadSummary();
              await fetchCaseDetail(selectedCase.id);
            }}
          />
        </>
      )}

      {/* 11. Barcode Serialized Unit Intake Dialog */}
      <ReturnUnitIntakeDialog
        open={returnUnitScanOpen}
        onOpenChange={setReturnUnitScanOpen}
        returnId={selectedCase?.id}
        returnNumber={selectedCase?.return_number}
        onSuccess={async () => {
          setSuccessMessage('Returned physical unit received and quarantined.');
          await loadCases();
          await loadSummary();
          if (selectedCase) await fetchCaseDetail(selectedCase.id);
        }}
      />
    </AdminPage>
  );
}
