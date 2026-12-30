'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';

import type {
  ManualOrderLocationOptionDto,
  OrderBulkActionResultDto,
  OrderListSortDto,
  OrderQueueSummaryDto,
  OrderSummaryDto,
  OrderTagDto,
  PaginatedEnvelope,
} from '@maevelle/contracts';

import { toast } from '@/components/ui/toast';
import { fetchApiData } from '@/lib/api';

import {
  allowedValue,
  buildOrdersCsv,
  dhakaDateEndIso,
  dhakaDateStartIso,
  ORDER_DELIVERY_METHODS,
  ORDER_DELIVERY_STATUSES,
  ORDER_FULFILLMENT_STATUSES,
  ORDER_GIFT_FILTERS,
  ORDER_PAGE_SIZES,
  ORDER_PAYMENT_METHODS,
  ORDER_PAYMENT_STATUSES,
  ORDER_RISK_LEVELS,
  ORDER_SALES_CHANNELS,
  ORDER_SOURCES,
  ORDER_STATUSES,
  resolveActiveQueue,
  triggerCsvDownload,
  type OperationalQueue,
} from './order-list-constants';

const SORT_VALUES = ['newest', 'oldest', 'total_desc', 'total_asc'] as const;
const MAX_EXPORT_ROWS = 5000;
const STALE_FOCUS_REFRESH_MS = 60_000;

export interface OrdersListFilterValues {
  readonly status: (typeof ORDER_STATUSES)[number];
  readonly paymentStatus: (typeof ORDER_PAYMENT_STATUSES)[number];
  readonly fulfillmentStatus: (typeof ORDER_FULFILLMENT_STATUSES)[number];
  readonly deliveryStatus: (typeof ORDER_DELIVERY_STATUSES)[number];
  readonly deliveryMethod: (typeof ORDER_DELIVERY_METHODS)[number];
  readonly paymentMethod: (typeof ORDER_PAYMENT_METHODS)[number];
  readonly salesChannel: (typeof ORDER_SALES_CHANNELS)[number];
  readonly source: (typeof ORDER_SOURCES)[number];
  readonly gift: (typeof ORDER_GIFT_FILTERS)[number];
  readonly unpaidOnly: boolean;
  readonly pickupLocationId: string;
  readonly riskLevel: (typeof ORDER_RISK_LEVELS)[number];
  readonly tagId: string;
  readonly from: string;
  readonly to: string;
  readonly customerId: string;
  readonly sort: OrderListSortDto;
  readonly page: number;
  readonly pageSize: (typeof ORDER_PAGE_SIZES)[number];
}

export function useOrdersList() {
  const router = useRouter();
  const searchParameters = useSearchParams();

  const urlQuery = (searchParameters.get('q') ?? searchParameters.get('search') ?? '').trim();
  const [query, setQuery] = useState(urlQuery);
  const deferredQuery = useDeferredValue(query.trim());
  const lastPushedQueryRef = useRef(urlQuery);
  const mountedRef = useRef(false);
  const requestSeqRef = useRef(0);
  const activeControllerRef = useRef<AbortController | null>(null);
  const lastUpdatedMsRef = useRef<number>(0);

  const [orders, setOrders] = useState<PaginatedEnvelope<OrderSummaryDto> | null>(null);
  const [summary, setSummary] = useState<OrderQueueSummaryDto | null>(null);
  const [tags, setTags] = useState<readonly OrderTagDto[]>([]);
  const [locations, setLocations] = useState<readonly ManualOrderLocationOptionDto[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());

  const filters: OrdersListFilterValues = useMemo(() => {
    const rawPageSize = Number(searchParameters.get('pageSize') ?? 25);
    const pageSize = (ORDER_PAGE_SIZES as readonly number[]).includes(rawPageSize)
      ? (rawPageSize as (typeof ORDER_PAGE_SIZES)[number])
      : 25;

    return {
      status: allowedValue(ORDER_STATUSES, searchParameters.get('status')),
      paymentStatus: allowedValue(ORDER_PAYMENT_STATUSES, searchParameters.get('paymentStatus')),
      fulfillmentStatus: allowedValue(
        ORDER_FULFILLMENT_STATUSES,
        searchParameters.get('fulfillmentStatus'),
      ),
      deliveryStatus: allowedValue(ORDER_DELIVERY_STATUSES, searchParameters.get('deliveryStatus')),
      deliveryMethod: allowedValue(ORDER_DELIVERY_METHODS, searchParameters.get('deliveryMethod')),
      paymentMethod: allowedValue(ORDER_PAYMENT_METHODS, searchParameters.get('paymentMethod')),
      salesChannel: allowedValue(ORDER_SALES_CHANNELS, searchParameters.get('salesChannel')),
      source: allowedValue(ORDER_SOURCES, searchParameters.get('source')),
      gift: allowedValue(ORDER_GIFT_FILTERS, searchParameters.get('isGift')),
      unpaidOnly: searchParameters.get('unpaidOnly') === 'true',
      pickupLocationId: searchParameters.get('pickupLocationId') ?? '',
      riskLevel: allowedValue(ORDER_RISK_LEVELS, searchParameters.get('riskLevel')),
      tagId: searchParameters.get('tagId') ?? '',
      from: searchParameters.get('from') ?? '',
      to: searchParameters.get('to') ?? '',
      customerId: searchParameters.get('customerId') ?? '',
      sort: allowedValue(SORT_VALUES, searchParameters.get('sort')),
      page: Math.max(1, Number(searchParameters.get('page') ?? 1) || 1),
      pageSize,
    };
  }, [searchParameters]);

  const activeQueue = useMemo(
    () =>
      filters.unpaidOnly
        ? 'ALL'
        : resolveActiveQueue({
            status: filters.status,
            paymentStatus: filters.paymentStatus,
            fulfillmentStatus: filters.fulfillmentStatus,
            deliveryStatus: filters.deliveryStatus,
          }),
    [
      filters.unpaidOnly,
      filters.status,
      filters.paymentStatus,
      filters.fulfillmentStatus,
      filters.deliveryStatus,
    ],
  );

  const advancedFilterCount = useMemo(() => {
    let count = 0;
    if (filters.status !== 'ALL') count += 1;
    if (filters.paymentStatus !== 'ALL') count += 1;
    if (filters.fulfillmentStatus !== 'ALL') count += 1;
    if (filters.deliveryStatus !== 'ALL') count += 1;
    if (filters.deliveryMethod !== 'ALL') count += 1;
    if (filters.paymentMethod !== 'ALL') count += 1;
    if (filters.salesChannel !== 'ALL') count += 1;
    if (filters.source !== 'ALL') count += 1;
    if (filters.gift !== 'ALL') count += 1;
    if (filters.unpaidOnly) count += 1;
    if (filters.pickupLocationId) count += 1;
    if (filters.riskLevel !== 'ALL') count += 1;
    if (filters.tagId) count += 1;
    if (filters.from) count += 1;
    if (filters.to) count += 1;
    if (filters.customerId) count += 1;
    return count;
  }, [filters]);

  const hasFilters = Boolean(deferredQuery) || advancedFilterCount > 0;

  const replaceQuery = useCallback(
    (changes: Record<string, string | undefined>) => {
      const next = new URLSearchParams(searchParameters.toString());
      next.delete('search');
      for (const [key, value] of Object.entries(changes)) {
        if (
          !value ||
          value === 'ALL' ||
          value === 'false' ||
          (key === 'page' && value === '1') ||
          (key === 'pageSize' && value === '25') ||
          (key === 'sort' && value === 'newest')
        ) {
          next.delete(key);
        } else {
          next.set(key, value);
        }
      }
      if ('q' in changes) {
        lastPushedQueryRef.current = (changes.q ?? '').trim();
      }
      router.replace(next.size ? `/orders?${next.toString()}` : '/orders', { scroll: false });
    },
    [router, searchParameters],
  );

  const selectQueue = useCallback(
    (queue: OperationalQueue) => {
      const reset = {
        status: undefined,
        paymentStatus: undefined,
        fulfillmentStatus: undefined,
        deliveryStatus: undefined,
        unpaidOnly: undefined,
        page: '1',
      };
      switch (queue) {
        case 'ALL':
          replaceQuery(reset);
          break;
        case 'NEEDS_REVIEW':
          replaceQuery({ ...reset, status: 'PENDING' });
          break;
        case 'PAYMENT_REVIEW':
          replaceQuery({ ...reset, paymentStatus: 'PAYMENT_PENDING' });
          break;
        case 'ON_HOLD':
          replaceQuery({ ...reset, status: 'ON_HOLD' });
          break;
        case 'TO_FULFILL':
          replaceQuery({ ...reset, status: 'CONFIRMED', fulfillmentStatus: 'UNFULFILLED' });
          break;
        case 'READY_FOR_PICKUP':
          replaceQuery({ ...reset, deliveryStatus: 'READY_FOR_PICKUP' });
          break;
        case 'IN_DELIVERY':
          replaceQuery({ ...reset, deliveryStatus: 'IN_TRANSIT' });
          break;
        case 'DELIVERY_ISSUES':
          replaceQuery({ ...reset, deliveryStatus: 'FAILED' });
          break;
        case 'COMPLETED':
          replaceQuery({ ...reset, status: 'COMPLETED' });
          break;
        case 'CANCELLED':
          replaceQuery({ ...reset, status: 'CANCELLED' });
          break;
      }
    },
    [replaceQuery],
  );

  const clearAllFilters = useCallback(() => {
    lastPushedQueryRef.current = '';
    setQuery('');
    router.replace('/orders', { scroll: false });
  }, [router]);

  // Push deferred user typing into URL without clobbering faster subsequent keystrokes.
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    if (deferredQuery !== lastPushedQueryRef.current) {
      replaceQuery({ q: deferredQuery || undefined, page: '1' });
    }
  }, [deferredQuery, replaceQuery]);

  // Only adopt external URL query changes (e.g. Back/Forward or Clear All), never stale echoes.
  useEffect(() => {
    if (urlQuery !== lastPushedQueryRef.current) {
      lastPushedQueryRef.current = urlQuery;
      setQuery(urlQuery);
    }
  }, [urlQuery]);

  const filterKey = useMemo(
    () =>
      JSON.stringify([
        deferredQuery,
        filters.status,
        filters.paymentStatus,
        filters.fulfillmentStatus,
        filters.deliveryStatus,
        filters.deliveryMethod,
        filters.paymentMethod,
        filters.salesChannel,
        filters.source,
        filters.gift,
        filters.unpaidOnly,
        filters.pickupLocationId,
        filters.riskLevel,
        filters.tagId,
        filters.from,
        filters.to,
        filters.customerId,
        filters.sort,
        filters.page,
        filters.pageSize,
      ]),
    [deferredQuery, filters],
  );

  useEffect(() => {
    setSelectedIds(new Set());
  }, [filterKey]);

  const buildApiParams = useCallback(
    (pageOverride: number, pageSizeOverride: number) => {
      const params = new URLSearchParams({
        page: String(pageOverride),
        pageSize: String(pageSizeOverride),
        sort: filters.sort,
      });
      if (filters.status !== 'ALL') params.set('status', filters.status);
      if (filters.paymentStatus !== 'ALL') params.set('paymentStatus', filters.paymentStatus);
      if (filters.fulfillmentStatus !== 'ALL') {
        params.set('fulfillmentStatus', filters.fulfillmentStatus);
      }
      if (filters.deliveryStatus !== 'ALL') params.set('deliveryStatus', filters.deliveryStatus);
      if (filters.deliveryMethod !== 'ALL') params.set('deliveryMethod', filters.deliveryMethod);
      if (filters.paymentMethod !== 'ALL') params.set('paymentMethod', filters.paymentMethod);
      if (filters.salesChannel !== 'ALL') params.set('salesChannel', filters.salesChannel);
      if (filters.source !== 'ALL') params.set('source', filters.source);
      if (filters.gift === 'GIFT') params.set('isGift', 'true');
      else if (filters.gift === 'STANDARD') params.set('isGift', 'false');
      if (filters.unpaidOnly) params.set('unpaidOnly', 'true');
      if (filters.pickupLocationId) params.set('pickupLocationId', filters.pickupLocationId);
      if (filters.riskLevel !== 'ALL') params.set('riskLevel', filters.riskLevel);
      if (filters.tagId) params.set('tagId', filters.tagId);
      if (filters.from) {
        const startIso = dhakaDateStartIso(filters.from);
        if (startIso) params.set('from', startIso);
      }
      if (filters.to) {
        const endIso = dhakaDateEndIso(filters.to);
        if (endIso) params.set('to', endIso);
      }
      if (deferredQuery) params.set('q', deferredQuery);
      if (filters.customerId) params.set('customerId', filters.customerId);
      return params;
    },
    [deferredQuery, filters],
  );

  const loadTags = useCallback(async (signal?: AbortSignal) => {
    try {
      const list = await fetchApiData<OrderTagDto[]>(
        '/admin/orders/tags',
        signal ? { signal } : undefined,
      );
      setTags(list ?? []);
    } catch {
      // Supplementary metadata; list still functions.
    }
  }, []);

  const loadLocations = useCallback(async (signal?: AbortSignal) => {
    try {
      const list = await fetchApiData<ManualOrderLocationOptionDto[]>(
        '/admin/orders/manual/locations',
        signal ? { signal } : undefined,
      );
      setLocations(list ?? []);
    } catch {
      // Optional filter metadata (user may only have orders.view).
    }
  }, []);

  const loadSummary = useCallback(async (signal?: AbortSignal) => {
    try {
      const data = await fetchApiData<OrderQueueSummaryDto>(
        '/admin/orders/summary',
        signal ? { signal } : undefined,
      );
      setSummary(data);
    } catch {
      // Summary is supplementary; list still functions.
    }
  }, []);

  const loadOrders = useCallback(
    async (options?: { soft?: boolean; throwOnError?: boolean }) => {
      activeControllerRef.current?.abort();
      const controller = new AbortController();
      activeControllerRef.current = controller;
      const seq = ++requestSeqRef.current;

      if (options?.soft) setIsRefreshing(true);
      else {
        setState((prev) => (prev === 'ready' ? prev : 'loading'));
        setIsRefreshing(true);
      }

      const params = buildApiParams(filters.page, filters.pageSize);
      try {
        const data = await fetchApiData<PaginatedEnvelope<OrderSummaryDto>>(
          `/admin/orders?${params.toString()}`,
          { signal: controller.signal },
        );
        if (seq !== requestSeqRef.current) return;
        setOrders(data);
        setErrorMessage('');
        setState('ready');
        const now = Date.now();
        lastUpdatedMsRef.current = now;
        setLastUpdatedAt(new Date(now).toISOString());
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        if (seq !== requestSeqRef.current) return;
        const msg = error instanceof Error ? error.message : 'Orders could not be loaded.';
        setErrorMessage(msg);
        setState('error');
        if (options?.throwOnError) throw error;
      } finally {
        if (seq === requestSeqRef.current) {
          setIsRefreshing(false);
        }
      }
    },
    [buildApiParams, filters.page, filters.pageSize],
  );

  const refreshAll = useCallback(async () => {
    await Promise.all([
      loadOrders({ soft: true, throwOnError: true }),
      loadSummary(),
      loadTags(),
    ]);
  }, [loadOrders, loadSummary, loadTags]);

  useEffect(() => {
    const controller = new AbortController();
    void loadTags(controller.signal);
    void loadSummary(controller.signal);
    void loadLocations(controller.signal);
    return () => controller.abort();
  }, [loadLocations, loadSummary, loadTags]);

  useEffect(() => {
    void loadOrders();
    return () => {
      activeControllerRef.current?.abort();
    };
  }, [loadOrders, filterKey]);

  // Refresh gently when returning to a stale tab (> 60s old).
  useEffect(() => {
    function handleVisibility() {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastUpdatedMsRef.current > STALE_FOCUS_REFRESH_MS) {
        void loadOrders({ soft: true });
        void loadSummary();
      }
    }
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [loadOrders, loadSummary]);

  const toggleSelect = useCallback((orderId: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(orderId);
      else next.delete(orderId);
      return next;
    });
  }, []);

  const toggleSelectAllOnPage = useCallback(
    (checked: boolean) => {
      const items = orders?.items ?? [];
      setSelectedIds(() => {
        if (!checked) return new Set();
        return new Set(items.map((item) => item.id));
      });
    },
    [orders],
  );

  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);

  const selectedOrders = useMemo(
    () => (orders?.items ?? []).filter((item) => selectedIds.has(item.id)),
    [orders, selectedIds],
  );

  const exportCsv = useCallback(async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const collected: OrderSummaryDto[] = [];
      let truncated = false;
      for (let pageIdx = 1; ; pageIdx += 1) {
        const params = buildApiParams(pageIdx, 100);
        const result = await fetchApiData<PaginatedEnvelope<OrderSummaryDto>>(
          `/admin/orders?${params.toString()}`,
        );
        collected.push(...result.items);
        if (result.items.length < 100 || collected.length >= result.totalCount) break;
        if (collected.length >= MAX_EXPORT_ROWS) {
          truncated = true;
          break;
        }
      }
      const csv = buildOrdersCsv(collected);
      triggerCsvDownload(csv, `orders-export-${new Date().toISOString().slice(0, 10)}.csv`);
      toast.add({
        title: truncated
          ? `Exported first ${collected.length.toLocaleString()} orders`
          : `Exported ${collected.length.toLocaleString()} orders`,
        description: truncated
          ? 'Narrow filters to export more than 5,000 rows.'
          : 'CSV download started.',
        type: truncated ? 'warning' : 'success',
      });
    } catch (err) {
      toast.add({
        title: 'Export failed',
        description: err instanceof Error ? err.message : 'Could not export orders CSV.',
        type: 'error',
      });
    } finally {
      setExporting(false);
    }
  }, [buildApiParams, exporting]);

  const exportSelectedCsv = useCallback(() => {
    if (selectedOrders.length === 0) return;
    const csv = buildOrdersCsv(selectedOrders);
    triggerCsvDownload(csv, `orders-selected-${new Date().toISOString().slice(0, 10)}.csv`);
    const maskedAny = selectedOrders.some((order) => order.piiMasked);
    toast.add({
      title: `Exported ${selectedOrders.length} selected order${selectedOrders.length === 1 ? '' : 's'}`,
      description: maskedAny ? 'Contact PII redacted per your permissions.' : undefined,
      type: 'success',
    });
  }, [selectedOrders]);

  const runBulkConfirm = useCallback(
    async (reason?: string): Promise<OrderBulkActionResultDto | null> => {
      const eligible = selectedOrders.filter(
        (order) => order.status === 'PENDING' && typeof order.version === 'number',
      );
      if (eligible.length === 0) {
        toast.add({
          title: 'No eligible pending orders selected',
          description: 'Only PENDING orders can be confirmed.',
          type: 'warning',
        });
        return null;
      }
      setBulkBusy(true);
      try {
        const result = await fetchApiData<OrderBulkActionResultDto>('/admin/orders/bulk/confirm', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            orders: eligible.map((order) => ({
              orderId: order.id,
              expectedVersion: order.version!,
            })),
            ...(reason?.trim() ? { reason: reason.trim() } : {}),
          }),
        });
        toast.add({
          title:
            result.failed === 0
              ? `Confirmed ${result.succeeded} order${result.succeeded === 1 ? '' : 's'}`
              : `Confirmed ${result.succeeded}, failed ${result.failed}`,
          description:
            result.failed > 0
              ? 'Review failed order references below and retry if needed.'
              : undefined,
          type: result.failed > 0 ? 'warning' : 'success',
        });
        if (result.failed === 0) {
          clearSelection();
        }
        await refreshAll().catch(() => {});
        return result;
      } catch (err) {
        toast.add({
          title: 'Bulk confirm failed',
          description: err instanceof Error ? err.message : 'Unable to confirm selected orders.',
          type: 'error',
        });
        throw err;
      } finally {
        setBulkBusy(false);
      }
    },
    [clearSelection, refreshAll, selectedOrders],
  );

  const runBulkTag = useCallback(
    async (tagId: string, operation: 'ASSIGN' | 'REMOVE') => {
      if (selectedOrders.length === 0) return;
      const tag = tags.find((t) => t.id === tagId);
      const tagLabel = tag?.label ?? tag?.name ?? 'tag';
      setBulkBusy(true);
      try {
        const result = await fetchApiData<OrderBulkActionResultDto>('/admin/orders/bulk/tags', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            orderIds: selectedOrders.map((order) => order.id),
            tagId,
            operation,
          }),
        });
        toast.add({
          title:
            operation === 'ASSIGN'
              ? `Added "${tagLabel}" to ${result.succeeded} order${result.succeeded === 1 ? '' : 's'}`
              : `Removed "${tagLabel}" from ${result.succeeded} order${result.succeeded === 1 ? '' : 's'}`,
          description:
            result.failed > 0 ? `${result.failed} order(s) could not be updated.` : undefined,
          type: result.failed > 0 ? 'warning' : 'success',
        });
        clearSelection();
        await refreshAll().catch(() => {});
      } catch (err) {
        toast.add({
          title: 'Bulk tag update failed',
          description: err instanceof Error ? err.message : 'Unable to update tags.',
          type: 'error',
        });
      } finally {
        setBulkBusy(false);
      }
    },
    [clearSelection, refreshAll, selectedOrders, tags],
  );

  const createAndBulkAssignTag = useCallback(
    async (label: string, color?: string) => {
      const trimmed = label.trim();
      if (!trimmed || selectedOrders.length === 0) return;
      setBulkBusy(true);
      try {
        const created = await fetchApiData<OrderTagDto>('/admin/orders/tags', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ label: trimmed, ...(color ? { color } : {}) }),
        });
        const result = await fetchApiData<OrderBulkActionResultDto>('/admin/orders/bulk/tags', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            orderIds: selectedOrders.map((order) => order.id),
            tagId: created.id,
            operation: 'ASSIGN',
          }),
        });
        toast.add({
          title: `Tag "${created.label}" applied to ${result.succeeded} order${result.succeeded === 1 ? '' : 's'}`,
          type: result.failed > 0 ? 'warning' : 'success',
        });
        clearSelection();
        await refreshAll().catch(() => {});
      } catch (err) {
        toast.add({
          title: 'Could not create tag',
          description: err instanceof Error ? err.message : 'Unable to create and apply tag.',
          type: 'error',
        });
        throw err;
      } finally {
        setBulkBusy(false);
      }
    },
    [clearSelection, refreshAll, selectedOrders],
  );

  const confirmSingleOrder = useCallback(
    async (order: OrderSummaryDto) => {
      if (order.status !== 'PENDING' || typeof order.version !== 'number') return;
      const ref = order.displayReference ?? order.orderNumber;
      try {
        await fetchApiData(`/admin/orders/${encodeURIComponent(order.id)}/status`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ version: order.version, status: 'CONFIRMED' }),
        });
        toast.add({ title: `Order ${ref} confirmed`, type: 'success' });
        await refreshAll().catch(() => {});
      } catch (err) {
        toast.add({
          title: `Could not confirm ${ref}`,
          description: err instanceof Error ? err.message : 'Order may have changed; refreshed.',
          type: 'error',
        });
        await refreshAll().catch(() => {});
      }
    },
    [refreshAll],
  );

  const markSinglePickupReady = useCallback(
    async (order: OrderSummaryDto) => {
      const ref = order.displayReference ?? order.orderNumber;
      try {
        await fetchApiData(`/admin/orders/${encodeURIComponent(order.id)}/pickup-ready`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({}),
        });
        toast.add({ title: `${ref} marked ready for pickup`, type: 'success' });
        await refreshAll().catch(() => {});
      } catch (err) {
        toast.add({
          title: `Could not update ${ref}`,
          description: err instanceof Error ? err.message : 'Unable to mark order ready for pickup.',
          type: 'error',
        });
      }
    },
    [refreshAll],
  );

  return {
    query,
    setQuery,
    deferredQuery,
    filters,
    activeQueue,
    advancedFilterCount,
    hasFilters,
    replaceQuery,
    selectQueue,
    clearAllFilters,
    orders,
    summary,
    tags,
    locations,
    state,
    isRefreshing,
    errorMessage,
    lastUpdatedAt,
    refreshAll,
    exporting,
    exportCsv,
    exportSelectedCsv,
    selectedIds,
    selectedOrders,
    toggleSelect,
    toggleSelectAllOnPage,
    clearSelection,
    bulkBusy,
    runBulkConfirm,
    runBulkTag,
    createAndBulkAssignTag,
    confirmSingleOrder,
    markSinglePickupReady,
  };
}
