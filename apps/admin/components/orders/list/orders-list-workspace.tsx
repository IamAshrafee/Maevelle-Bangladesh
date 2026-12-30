'use client';

import { CircleAlert, Download, FilePlus2 } from 'lucide-react';
import Link from 'next/link';

import { useAdminCapability, useAdminContext } from '@/components/admin-capabilities';
import { CollectionPagination } from '@/components/collection-pagination';
import { formatRelativeTime } from '@/components/orders/workspace/order-formatters';
import { Button } from '@/components/ui/button';
import { PageActions, PageHeader } from '@/components/ui/page-shell';
import { RefreshButton } from '@/components/ui/refresh-button';
import { WorkspaceTabs, type WorkspaceTabItem } from '@/components/ui/workspace-tabs';
import { ListWorkspace } from '@/components/workspaces/list-workspace';

import { queueCount, type OperationalQueue } from './order-list-constants';
import type { OrderRowActionHandlers } from './order-row-helpers';
import { OrdersBulkBar } from './orders-bulk-bar';
import { OrdersFilterBar } from './orders-filter-bar';
import { OrdersKpiStrip } from './orders-kpi-strip';
import { OrdersMobileCards } from './orders-mobile-cards';
import { OrdersTable } from './orders-table';
import { useOrdersList } from './use-orders-list';

export function OrdersListWorkspace() {
  const adminContext = useAdminContext();
  const hasCreateCapability = useAdminCapability('orders.create');
  const hasManageCapability = useAdminCapability('orders.manage');
  const canCreateOrder = adminContext.isOwner || hasCreateCapability;
  const canManageOrders = adminContext.isOwner || hasManageCapability;

  const list = useOrdersList();

  const totalItems = list.orders?.totalCount ?? 0;
  const totalPages = totalItems === 0 ? 1 : Math.ceil(totalItems / list.filters.pageSize);
  const isOutOfRange =
    Boolean(list.orders) &&
    totalItems > 0 &&
    list.orders!.items.length === 0 &&
    list.filters.page > totalPages;

  const customerChipLabel =
    list.filters.customerId && list.orders?.items.length
      ? list.orders.items.find((item) => item.customerId === list.filters.customerId)?.customerName ??
        null
      : null;

  const actionHandlers: OrderRowActionHandlers = {
    canManageOrders,
    onFilterByCustomer: (customerId) => list.replaceQuery({ customerId, page: '1' }),
    onConfirmOrder: (order) => void list.confirmSingleOrder(order),
    onMarkPickupReady: (order) => void list.markSinglePickupReady(order),
  };

  const queueTabs: readonly WorkspaceTabItem<OperationalQueue>[] = [
    {
      value: 'ALL',
      label: 'All Orders',
      ...(queueCount(list.summary, 'ALL') !== undefined
        ? { count: queueCount(list.summary, 'ALL')! }
        : {}),
    },
    {
      value: 'NEEDS_REVIEW',
      label: 'Needs Review',
      ...(queueCount(list.summary, 'NEEDS_REVIEW') !== undefined
        ? { count: queueCount(list.summary, 'NEEDS_REVIEW')! }
        : {}),
    },
    {
      value: 'PAYMENT_REVIEW',
      label: 'Payment Review',
      ...(queueCount(list.summary, 'PAYMENT_REVIEW') !== undefined
        ? { count: queueCount(list.summary, 'PAYMENT_REVIEW')! }
        : {}),
    },
    {
      value: 'TO_FULFILL',
      label: 'To Fulfill',
      ...(queueCount(list.summary, 'TO_FULFILL') !== undefined
        ? { count: queueCount(list.summary, 'TO_FULFILL')! }
        : {}),
    },
    {
      value: 'READY_FOR_PICKUP',
      label: 'Ready for Pickup',
      ...(queueCount(list.summary, 'READY_FOR_PICKUP') !== undefined
        ? { count: queueCount(list.summary, 'READY_FOR_PICKUP')! }
        : {}),
    },
    {
      value: 'DELIVERY_ISSUES',
      label: 'Delivery Issues',
      ...(queueCount(list.summary, 'DELIVERY_ISSUES') !== undefined
        ? { count: queueCount(list.summary, 'DELIVERY_ISSUES')! }
        : {}),
    },
    {
      value: 'ON_HOLD',
      label: 'On Hold',
      ...(queueCount(list.summary, 'ON_HOLD') !== undefined
        ? { count: queueCount(list.summary, 'ON_HOLD')! }
        : {}),
    },
    {
      value: 'IN_DELIVERY',
      label: 'In Delivery',
      overflow: true,
      ...(queueCount(list.summary, 'IN_DELIVERY') !== undefined
        ? { count: queueCount(list.summary, 'IN_DELIVERY')! }
        : {}),
    },
    {
      value: 'COMPLETED',
      label: 'Completed',
      overflow: true,
      ...(queueCount(list.summary, 'COMPLETED') !== undefined
        ? { count: queueCount(list.summary, 'COMPLETED')! }
        : {}),
    },
    {
      value: 'CANCELLED',
      label: 'Cancelled',
      overflow: true,
      ...(queueCount(list.summary, 'CANCELLED') !== undefined
        ? { count: queueCount(list.summary, 'CANCELLED')! }
        : {}),
    },
  ];

  const headerNode = (
    <PageHeader
      eyebrow="Orders Workspace"
      title="Orders"
      description="Triage pending reviews, verify payments, manage customer pickups and deliveries, and initiate fulfillment."
      actions={
        <PageActions>
          {list.lastUpdatedAt ? (
            <span className="hidden sm:inline text-xs text-muted-foreground font-mono tabular-nums mr-1">
              Updated {formatRelativeTime(list.lastUpdatedAt)}
            </span>
          ) : null}
          <RefreshButton
            loading={list.isRefreshing}
            onClick={() => list.refreshAll()}
            label="Refresh orders"
          />
          <Button
            variant="outline"
            size="sm"
            disabled={list.exporting}
            onClick={() => void list.exportCsv()}
          >
            <Download className="mr-1.5 size-3.5" aria-hidden="true" />
            {list.exporting ? 'Exporting…' : 'Export CSV'}
          </Button>
          {canCreateOrder ? (
            <Button render={<Link href="/orders/new" />} nativeButton={false} size="sm">
              <FilePlus2 className="mr-1.5 size-4" aria-hidden="true" />
              Create Manual Order
            </Button>
          ) : null}
        </PageActions>
      }
    />
  );

  const bannerNode =
    list.errorMessage && list.orders ? (
      <div
        className="flex items-start gap-2 rounded-lg border border-warning/35 bg-warning/10 px-3 py-2 text-sm text-foreground"
        role="status"
        aria-live="polite"
      >
        <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
        <p className="leading-tight flex-1">{list.errorMessage}</p>
        <Button variant="ghost" size="sm" onClick={() => void list.refreshAll()}>
          Retry
        </Button>
      </div>
    ) : null;

  const paginationMeta = {
    page: Math.min(list.filters.page, totalPages),
    pageSize: list.filters.pageSize,
    totalItems,
    totalPages,
  };

  const rangeStart = (list.filters.page - 1) * list.filters.pageSize + 1;
  const rangeEnd = Math.min(list.filters.page * list.filters.pageSize, totalItems);

  const paginationNode =
    list.orders && totalItems > 0 ? (
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-3 border-t border-border">
        <p className="text-xs text-muted-foreground font-mono tabular-nums">
          {isOutOfRange
            ? `Page ${list.filters.page} is past page ${totalPages} (${totalItems} total orders)`
            : `Showing ${rangeStart}–${rangeEnd} of ${totalItems} orders`}
        </p>
        <CollectionPagination
          pagination={paginationMeta}
          busy={list.isRefreshing}
          label="orders"
          onPageChange={(nextPage) => list.replaceQuery({ page: String(nextPage) })}
        />
      </div>
    ) : null;

  return (
    <ListWorkspace
      widthVariant="wide"
      header={headerNode}
      banner={bannerNode}
      kpiStrip={
        <OrdersKpiStrip
          summary={list.summary}
          activeQueue={list.activeQueue}
          unpaidOnly={list.filters.unpaidOnly}
          onSelectQueue={list.selectQueue}
          onSelectUnpaidOnly={() =>
            list.replaceQuery({
              status: undefined,
              paymentStatus: undefined,
              fulfillmentStatus: undefined,
              deliveryStatus: undefined,
              unpaidOnly: list.filters.unpaidOnly ? undefined : 'true',
              page: '1',
            })
          }
        />
      }
      tabs={
        <WorkspaceTabs
          items={queueTabs}
          value={list.activeQueue}
          onValueChange={list.selectQueue}
          maxVisible={7}
          variant="underline"
          ariaLabel="Order operational queues"
        />
      }
      filters={
        <OrdersFilterBar
          query={list.query}
          onQueryChange={list.setQuery}
          filters={list.filters}
          tags={list.tags}
          locations={list.locations}
          customerChipLabel={customerChipLabel}
          advancedFilterCount={list.advancedFilterCount}
          hasFilters={list.hasFilters}
          onChange={list.replaceQuery}
          onClearAll={list.clearAllFilters}
        />
      }
      bulkActions={
        <OrdersBulkBar
          selectedOrders={list.selectedOrders}
          tags={list.tags}
          canManageOrders={canManageOrders}
          busy={list.bulkBusy}
          onClear={list.clearSelection}
          onConfirm={list.runBulkConfirm}
          onTag={list.runBulkTag}
          onCreateAndTag={list.createAndBulkAssignTag}
          onExportSelected={list.exportSelectedCsv}
        />
      }
      pagination={paginationNode}
    >
      <OrdersTable
        orders={list.orders}
        state={list.state}
        isRefreshing={list.isRefreshing}
        errorMessage={list.errorMessage}
        hasFilters={list.hasFilters}
        isOutOfRange={isOutOfRange}
        selectedIds={list.selectedIds}
        actionHandlers={actionHandlers}
        onToggleSelect={list.toggleSelect}
        onToggleSelectAll={list.toggleSelectAllOnPage}
        onRetry={() => void list.refreshAll()}
        onClearFilters={list.clearAllFilters}
        onGoToFirstPage={() => list.replaceQuery({ page: '1' })}
      />
      <OrdersMobileCards
        orders={list.orders}
        state={list.state}
        isRefreshing={list.isRefreshing}
        errorMessage={list.errorMessage}
        hasFilters={list.hasFilters}
        isOutOfRange={isOutOfRange}
        selectedIds={list.selectedIds}
        actionHandlers={actionHandlers}
        onToggleSelect={list.toggleSelect}
        onRetry={() => void list.refreshAll()}
        onClearFilters={list.clearAllFilters}
        onGoToFirstPage={() => list.replaceQuery({ page: '1' })}
      />
    </ListWorkspace>
  );
}
