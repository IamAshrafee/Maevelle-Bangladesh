'use client';

import { CopyReference } from '@/components/copy-reference';
import {
  Check,
  CircleAlert,
  Copy,
  Download,
  Eye,
  Filter,
  LayoutGrid,
  Mail,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Table as TableIcon,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';

import type { CrmAnalyticsDto, CustomerSummaryDto, PaginatedEnvelope } from '@maevelle/contracts';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { fetchApiData } from '@/lib/api';
import { PageHeader } from '@/components/ui/page-shell';
import { WorkspaceTabs, type WorkspaceTabItem } from '@/components/ui/workspace-tabs';
import { ListWorkspace } from '@/components/workspaces/list-workspace';
import { formatWholeTaka } from '@/lib/format/numbers';
import { cn } from '@/lib/utils';
import { TableSkeletonRows, CardSkeletonStack } from '@/components/ui/table-skeleton';
import { CustomerStatusBadge } from './customer-status-badge';
import { CustomerRestrictionBadge } from './customer-restriction-badge';
import { useAdminCapability } from '@/components/admin-capabilities';
import { CustomerDirectoryActions } from './customer-directory-actions';
import { CustomerDirectoryKpis, type CustomerQueueTab } from './customer-directory-kpis';
import { CreateCustomerDialog } from './create-customer-dialog';
import { ADMIN_MOTION, AnimatePresence, motion } from '@/components/motion/motion-primitives';

export function CustomersList() {
  const router = useRouter();
  const searchParameters = useSearchParams();

  const [query, setQuery] = useState(searchParameters.get('q') ?? '');
  const deferredQuery = useDeferredValue(query.trim());

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [customers, setCustomers] = useState<PaginatedEnvelope<CustomerSummaryDto>>();
  const [analytics, setAnalytics] = useState<CrmAnalyticsDto | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [message, setMessage] = useState('');
  const [exporting, setExporting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [createDialogOpen, setCreateDialogOpen] = useState(false);

  const canExport = useAdminCapability('customers.export');
  const canManage = useAdminCapability('customers.manage');

  const page = Math.max(1, Number(searchParameters.get('page') ?? 1) || 1);
  const status = searchParameters.get('status') ?? 'ALL';
  const source = searchParameters.get('source') ?? 'ALL';
  const from = searchParameters.get('from') ?? '';
  const to = searchParameters.get('to') ?? '';
  const lifecycleStage = searchParameters.get('lifecycleStage') ?? 'ALL';
  const linkedChannel = searchParameters.get('linkedChannel') ?? 'ALL';
  const minSpend = searchParameters.get('minSpend') ?? '';
  const maxSpend = searchParameters.get('maxSpend') ?? '';
  const queue = (searchParameters.get('queue') as CustomerQueueTab) ?? 'ALL';

  // Count active advanced filters
  const activeAdvancedFilterCount = useMemo(() => {
    let count = 0;
    if (status !== 'ALL') count++;
    if (source !== 'ALL') count++;
    if (lifecycleStage !== 'ALL') count++;
    if (linkedChannel !== 'ALL') count++;
    if (minSpend) count++;
    if (maxSpend) count++;
    if (from) count++;
    if (to) count++;
    return count;
  }, [status, source, lifecycleStage, linkedChannel, minSpend, maxSpend, from, to]);

  const hasFilters = Boolean(deferredQuery || activeAdvancedFilterCount > 0 || queue !== 'ALL');

  const savedViewFilters = useMemo(
    () =>
      Object.fromEntries(
        Object.entries({
          q: deferredQuery,
          status,
          source,
          from,
          to,
          lifecycleStage,
          linkedChannel,
          minSpend,
          maxSpend,
          queue,
        }).filter(([, value]) => Boolean(value) && value !== 'ALL'),
      ),
    [
      deferredQuery,
      status,
      source,
      from,
      to,
      lifecycleStage,
      linkedChannel,
      minSpend,
      maxSpend,
      queue,
    ],
  );

  function copyText(id: string, text: string, event?: React.MouseEvent) {
    event?.stopPropagation();
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  function replaceQuery(changes: Record<string, string | undefined>) {
    const next = new URLSearchParams(searchParameters.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (!value || value === 'ALL' || (key === 'page' && value === '1')) next.delete(key);
      else next.set(key, value);
    }
    router.replace(next.size ? `/customers?${next.toString()}` : '/customers', { scroll: false });
  }

  function handleQueueChange(tab: CustomerQueueTab) {
    const changes: Record<string, string | undefined> = {
      queue: tab === 'ALL' ? undefined : tab,
      page: '1',
    };
    if (tab === 'RESTRICTED') {
      changes.status = 'BLOCKED';
    } else if (status === 'BLOCKED') {
      changes.status = undefined;
    }
    replaceQuery(changes);
  }

  function toggleSelected(customerId: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(customerId)) next.delete(customerId);
      else next.add(customerId);
      return next;
    });
  }

  useEffect(() => {
    const current = searchParameters.get('q') ?? '';
    if (current !== deferredQuery) replaceQuery({ q: deferredQuery || undefined, page: '1' });
  }, [deferredQuery]);

  // Load Directory Customers
  async function load(signal?: AbortSignal) {
    setState('loading');
    const parameters = new URLSearchParams({
      page: String(page),
      pageSize: '25',
    });

    if (deferredQuery) parameters.set('q', deferredQuery);
    if (status !== 'ALL') parameters.set('status', status);
    if (source !== 'ALL') parameters.set('source', source);
    if (from) parameters.set('from', new Date(`${from}T00:00:00`).toISOString());
    if (to) parameters.set('to', new Date(`${to}T23:59:59.999`).toISOString());
    if (lifecycleStage !== 'ALL') parameters.set('lifecycleStage', lifecycleStage);
    if (linkedChannel !== 'ALL') parameters.set('linkedChannel', linkedChannel);
    if (minSpend) parameters.set('minSpend', minSpend);
    if (maxSpend) parameters.set('maxSpend', maxSpend);

    // Queue-based server filters and sorts
    if (queue === 'REPEAT') {
      parameters.set('minOrders', '2');
      parameters.set('sortBy', 'ORDERS_DESC');
    } else if (queue === 'HIGH_SPEND') {
      parameters.set('sortBy', 'SPEND_DESC');
    } else if (queue === 'RECENT') {
      parameters.set('sortBy', 'RECENT_ORDER');
    }

    try {
      const data = await fetchApiData<PaginatedEnvelope<CustomerSummaryDto>>(
        `/admin/customers?${parameters.toString()}`,
        signal ? { signal } : undefined,
      );
      setCustomers(data);
      setMessage('');
      setState('ready');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setMessage(error instanceof Error ? error.message : 'Customers could not be loaded.');
      setState('error');
    }
  }

  // Load KPI analytics
  useEffect(() => {
    let active = true;
    async function loadAnalytics() {
      setAnalyticsLoading(true);
      try {
        const res = await fetchApiData<CrmAnalyticsDto>('/admin/crm/analytics');
        if (active) setAnalytics(res);
      } catch {
        // Analytics failure shouldn't block the customer directory list
      } finally {
        if (active) setAnalyticsLoading(false);
      }
    }
    void loadAnalytics();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [
    deferredQuery,
    page,
    status,
    source,
    lifecycleStage,
    linkedChannel,
    minSpend,
    maxSpend,
    from,
    to,
    queue,
  ]);

  async function exportCsv() {
    if (exporting) return;
    setExporting(true);
    try {
      const data = await fetchApiData<{ fileName: string; content: string }>(
        '/admin/crm/customers/export',
        {
          method: 'POST',
          body: JSON.stringify({
            ...(deferredQuery ? { q: deferredQuery } : {}),
            ...(status !== 'ALL' ? { status } : {}),
            ...(source !== 'ALL' ? { source } : {}),
            ...(from ? { from: new Date(`${from}T00:00:00`).toISOString() } : {}),
            ...(to ? { to: new Date(`${to}T23:59:59.999`).toISOString() } : {}),
            ...(lifecycleStage !== 'ALL' ? { lifecycleStage } : {}),
            ...(linkedChannel !== 'ALL' ? { linkedChannel } : {}),
            ...(minSpend ? { minSpend } : {}),
            ...(maxSpend ? { maxSpend } : {}),
            ...(queue === 'REPEAT' ? { minOrders: 2, sortBy: 'ORDERS_DESC' } : {}),
            reason: 'Authorized CRM directory export requested by operator.',
          }),
        },
      );
      const encodedUri = URL.createObjectURL(
        new Blob([data.content], { type: 'text/csv;charset=utf-8' }),
      );
      const link = document.createElement('a');
      link.setAttribute('href', encodedUri);
      link.setAttribute('download', data.fileName);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(encodedUri);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to export CSV');
    } finally {
      setExporting(false);
    }
  }

  const customerQueueTabs: readonly WorkspaceTabItem<CustomerQueueTab>[] = [
    { value: 'ALL', label: 'All Customers' },
    { value: 'REPEAT', label: 'Repeat Buyers (2+ Orders)' },
    { value: 'HIGH_SPEND', label: 'High Value / VIP' },
    { value: 'RESTRICTED', label: 'Restricted & Blocked' },
    { value: 'RECENT', label: 'Recently Active' },
  ];

  return (
    <TooltipProvider delay={150}>
      <ListWorkspace
        widthVariant="wide"
        header={
          <PageHeader
            eyebrow="Commerce & Identity"
            title="Customers"
            description="Manage verified customer profiles, inspect purchase history and delivery risk, and resolve identities."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={state === 'loading'}
                        onClick={() => void load()}
                        className="text-xs h-9"
                      />
                    }
                  >
                    <RefreshCw
                      className={`size-3.5 mr-1.5 ${state === 'loading' ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    Refresh
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="text-xs">
                    Refresh customer directory list
                  </TooltipContent>
                </Tooltip>

                {canExport ? (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={exporting}
                          onClick={() => void exportCsv()}
                          className="text-xs h-9"
                        />
                      }
                    >
                      <Download className="size-3.5 mr-1.5" aria-hidden="true" />
                      {exporting ? 'Exporting…' : 'Export CSV'}
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="text-xs">
                      Export filtered customer records to CSV
                    </TooltipContent>
                  </Tooltip>
                ) : null}

                {canManage ? (
                  <CreateCustomerDialog
                    open={createDialogOpen}
                    onOpenChange={setCreateDialogOpen}
                    onCustomerCreated={(newCust) => {
                      void load();
                      setMessage(`Customer "${newCust.displayName}" registered successfully.`);
                    }}
                    trigger={
                      <Button size="sm" className="text-xs h-9">
                        <UserPlus className="size-3.5 mr-1.5" aria-hidden="true" />
                        Add Customer
                      </Button>
                    }
                  />
                ) : (
                  <Button
                    size="sm"
                    className="text-xs h-9"
                    render={<Link href="/customers/new" />}
                    nativeButton={false}
                  >
                    <UserPlus className="size-3.5 mr-1.5" aria-hidden="true" />
                    New Customer
                  </Button>
                )}
              </div>
            }
          />
        }
        banner={
          <div className="space-y-3">
            {/* Top KPI Metrics Strip */}
            <CustomerDirectoryKpis
              activeQueue={queue}
              onSelectQueue={handleQueueChange}
              totalCount={customers?.totalCount}
              analytics={analytics}
              loading={analyticsLoading}
            />

            {/* Directory Actions Bar (Saved views + Bulk actions) */}
            <CustomerDirectoryActions
              filters={savedViewFilters}
              selectedIds={[...selectedIds]}
              onApplyView={(viewFilters) => {
                const next = new URLSearchParams();
                for (const [key, value] of Object.entries(viewFilters)) {
                  if (typeof value === 'string' && value) next.set(key, value);
                }
                setQuery(typeof viewFilters.q === 'string' ? viewFilters.q : '');
                router.replace(next.size ? `/customers?${next.toString()}` : '/customers', {
                  scroll: false,
                });
              }}
              onBulkComplete={() => {
                setSelectedIds(new Set());
                void load();
              }}
            />

            {message && (
              <div
                className="flex items-start gap-2 rounded-lg border border-teal-300/70 bg-teal-50 px-3.5 py-2.5 text-xs text-teal-950 dark:border-teal-900/60 dark:bg-teal-950/40 dark:text-teal-200"
                role="status"
                aria-live="polite"
              >
                <CircleAlert
                  className="mt-0.5 size-4 shrink-0 text-teal-600 dark:text-teal-400"
                  aria-hidden="true"
                />
                <p className="leading-tight font-medium">{message}</p>
              </div>
            )}
          </div>
        }
        tabs={
          <WorkspaceTabs
            items={customerQueueTabs}
            value={queue}
            onValueChange={handleQueueChange}
            maxVisible={5}
            variant="underline"
            ariaLabel="Customer operational queues"
          />
        }
        pagination={
          customers && customers.totalCount > 25 ? (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-4 border-t">
              <p className="text-xs text-muted-foreground">
                Showing <span className="font-medium text-foreground">{(page - 1) * 25 + 1}</span>{' '}
                to{' '}
                <span className="font-medium text-foreground">
                  {Math.min(page * 25, customers.totalCount)}
                </span>{' '}
                of <span className="font-medium text-foreground">{customers.totalCount}</span>{' '}
                customers
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page === 1}
                  onClick={() => replaceQuery({ page: String(page - 1) })}
                  className="text-xs h-8"
                >
                  Previous
                </Button>
                <span className="text-xs text-muted-foreground font-mono px-1">
                  Page {page} of {Math.max(1, Math.ceil(customers.totalCount / 25))}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= Math.max(1, Math.ceil(customers.totalCount / 25))}
                  onClick={() => replaceQuery({ page: String(page + 1) })}
                  className="text-xs h-8"
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null
        }
      >
        {/* Compact Search & Filter Toolbar */}
        <section className="space-y-2.5 border-b pb-3" aria-label="Customer search and filters">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            {/* Search Input */}
            <div className="relative flex-1 max-w-lg">
              <Search
                className="absolute left-2.5 top-2.5 size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                type="search"
                placeholder="Search by name, 017... phone, email, or code..."
                className="pl-9 pr-8 h-9 text-xs"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
                  title="Clear search input"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>

            {/* Action Bar: Filter Toggle & View Switcher */}
            <div className="flex items-center gap-2">
              <Button
                variant={
                  showAdvancedFilters || activeAdvancedFilterCount > 0 ? 'secondary' : 'outline'
                }
                size="sm"
                onClick={() => setShowAdvancedFilters((prev) => !prev)}
                className="text-xs h-9 gap-1.5"
              >
                <Filter className="size-3.5" aria-hidden="true" />
                <span>Filters</span>
                {activeAdvancedFilterCount > 0 && (
                  <span className="ml-1 flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
                    {activeAdvancedFilterCount}
                  </span>
                )}
              </Button>

              {/* View Switcher: Table View (Default) vs Card View */}
              <div className="flex items-center rounded-md border border-border bg-card p-0.5">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        onClick={() => setViewMode('table')}
                        aria-label="Table view"
                        className={cn(
                          'flex size-7 items-center justify-center rounded transition-colors',
                          viewMode === 'table'
                            ? 'bg-muted text-foreground font-semibold shadow-2xs'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      />
                    }
                  >
                    <TableIcon className="size-3.5" />
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="text-xs">
                    Table view (Dense & Responsive)
                  </TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        onClick={() => setViewMode('cards')}
                        aria-label="Card view"
                        className={cn(
                          'flex size-7 items-center justify-center rounded transition-colors',
                          viewMode === 'cards'
                            ? 'bg-muted text-foreground font-semibold shadow-2xs'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      />
                    }
                  >
                    <LayoutGrid className="size-3.5" />
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="text-xs">
                    Card view
                  </TooltipContent>
                </Tooltip>
              </div>

              {hasFilters && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs h-9 gap-1 text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    setQuery('');
                    router.replace('/customers');
                  }}
                >
                  <X className="size-3.5" aria-hidden="true" /> Reset
                </Button>
              )}
            </div>
          </div>

          {/* Active Filter Chips */}
          {hasFilters && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
              <span className="text-[11px] text-muted-foreground font-medium mr-1">Active:</span>
              {deferredQuery && (
                <Badge variant="secondary" className="gap-1 py-0.5 px-2 text-[11px] font-normal">
                  <span>Search: &ldquo;{deferredQuery}&rdquo;</span>
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="hover:text-destructive"
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              )}
              {queue !== 'ALL' && (
                <Badge variant="secondary" className="gap-1 py-0.5 px-2 text-[11px] font-normal">
                  <span>Queue: {queue.replaceAll('_', ' ')}</span>
                  <button
                    type="button"
                    onClick={() => handleQueueChange('ALL')}
                    className="hover:text-destructive"
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              )}
              {status !== 'ALL' && (
                <Badge variant="secondary" className="gap-1 py-0.5 px-2 text-[11px] font-normal">
                  <span>Status: {status}</span>
                  <button
                    type="button"
                    onClick={() => replaceQuery({ status: undefined, page: '1' })}
                    className="hover:text-destructive"
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              )}
              {lifecycleStage !== 'ALL' && (
                <Badge variant="secondary" className="gap-1 py-0.5 px-2 text-[11px] font-normal">
                  <span>Lifecycle: {lifecycleStage.replaceAll('_', ' ')}</span>
                  <button
                    type="button"
                    onClick={() => replaceQuery({ lifecycleStage: undefined, page: '1' })}
                    className="hover:text-destructive"
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              )}
              {source !== 'ALL' && (
                <Badge variant="secondary" className="gap-1 py-0.5 px-2 text-[11px] font-normal">
                  <span>Source: {source.replaceAll('_', ' ')}</span>
                  <button
                    type="button"
                    onClick={() => replaceQuery({ source: undefined, page: '1' })}
                    className="hover:text-destructive"
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              )}
              {linkedChannel !== 'ALL' && (
                <Badge variant="secondary" className="gap-1 py-0.5 px-2 text-[11px] font-normal">
                  <span>Channel: {linkedChannel}</span>
                  <button
                    type="button"
                    onClick={() => replaceQuery({ linkedChannel: undefined, page: '1' })}
                    className="hover:text-destructive"
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              )}
              {(minSpend || maxSpend) && (
                <Badge variant="secondary" className="gap-1 py-0.5 px-2 text-[11px] font-normal">
                  <span>
                    Spend: {minSpend ? `৳${minSpend}` : '৳0'} - {maxSpend ? `৳${maxSpend}` : '∞'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      replaceQuery({ minSpend: undefined, maxSpend: undefined, page: '1' })
                    }
                    className="hover:text-destructive"
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              )}
              {(from || to) && (
                <Badge variant="secondary" className="gap-1 py-0.5 px-2 text-[11px] font-normal">
                  <span>
                    Joined: {from || 'start'} to {to || 'now'}
                  </span>
                  <button
                    type="button"
                    onClick={() => replaceQuery({ from: undefined, to: undefined, page: '1' })}
                    className="hover:text-destructive"
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              )}
            </div>
          )}

          {/* Animated Expandable Advanced Filters Drawer */}
          <AnimatePresence>
            {showAdvancedFilters && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={ADMIN_MOTION.fast}
                className="overflow-hidden"
              >
                <div className="grid gap-3 pt-2 pb-1 sm:grid-cols-2 lg:grid-cols-4 rounded-xl border border-border/80 bg-muted/20 p-3.5">
                  <div className="space-y-1">
                    <Label htmlFor="customer-status" className="text-xs">
                      Status
                    </Label>
                    <NativeSelect
                      id="customer-status"
                      value={status}
                      onChange={(event) => replaceQuery({ status: event.target.value, page: '1' })}
                      className="h-8 text-xs"
                    >
                      {['ALL', 'ACTIVE', 'INACTIVE', 'BLOCKED', 'MERGED', 'ANONYMIZED'].map(
                        (value) => (
                          <NativeSelectOption key={value} value={value}>
                            {value === 'ALL' ? 'All statuses' : value.replaceAll('_', ' ')}
                          </NativeSelectOption>
                        ),
                      )}
                    </NativeSelect>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="customer-lifecycle" className="text-xs">
                      Lifecycle
                    </Label>
                    <NativeSelect
                      id="customer-lifecycle"
                      value={lifecycleStage}
                      onChange={(event) =>
                        replaceQuery({ lifecycleStage: event.target.value, page: '1' })
                      }
                      className="h-8 text-xs"
                    >
                      {[
                        'ALL',
                        'NEW_CONTACT',
                        'PROSPECT',
                        'ENGAGED_PROSPECT',
                        'FIRST_TIME_BUYER',
                        'REPEAT_CUSTOMER',
                        'LOYAL_CUSTOMER',
                        'INACTIVE_CUSTOMER',
                        'RE_ENGAGED_CUSTOMER',
                      ].map((value) => (
                        <NativeSelectOption key={value} value={value}>
                          {value === 'ALL' ? 'All lifecycle stages' : value.replaceAll('_', ' ')}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="customer-channel" className="text-xs">
                      Linked channel
                    </Label>
                    <NativeSelect
                      id="customer-channel"
                      value={linkedChannel}
                      onChange={(event) =>
                        replaceQuery({ linkedChannel: event.target.value, page: '1' })
                      }
                      className="h-8 text-xs"
                    >
                      {['ALL', 'WEBSITE', 'FACEBOOK', 'INSTAGRAM'].map((value) => (
                        <NativeSelectOption key={value} value={value}>
                          {value === 'ALL' ? 'All channels' : value}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="customer-source" className="text-xs">
                      First Source
                    </Label>
                    <NativeSelect
                      id="customer-source"
                      value={source}
                      onChange={(event) => replaceQuery({ source: event.target.value, page: '1' })}
                      className="h-8 text-xs"
                    >
                      {[
                        'ALL',
                        'STOREFRONT',
                        'MANUAL_ORDER',
                        'FACEBOOK',
                        'INSTAGRAM',
                        'WHATSAPP',
                        'PHONE',
                        'IMPORT',
                        'ADMIN_CREATED',
                        'EXTERNAL_API',
                      ].map((value) => (
                        <NativeSelectOption key={value} value={value}>
                          {value === 'ALL' ? 'All sources' : value.replaceAll('_', ' ')}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="customer-min-spend" className="text-xs">
                      Min spend (BDT)
                    </Label>
                    <Input
                      id="customer-min-spend"
                      inputMode="decimal"
                      value={minSpend}
                      onChange={(event) =>
                        replaceQuery({ minSpend: event.target.value || undefined, page: '1' })
                      }
                      placeholder="0"
                      className="h-8 text-xs font-mono"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="customer-max-spend" className="text-xs">
                      Max spend (BDT)
                    </Label>
                    <Input
                      id="customer-max-spend"
                      inputMode="decimal"
                      value={maxSpend}
                      onChange={(event) =>
                        replaceQuery({ maxSpend: event.target.value || undefined, page: '1' })
                      }
                      placeholder="No limit"
                      className="h-8 text-xs font-mono"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="customer-from" className="text-xs">
                      Joined From
                    </Label>
                    <Input
                      id="customer-from"
                      type="date"
                      value={from}
                      onChange={(event) => replaceQuery({ from: event.target.value, page: '1' })}
                      className="h-8 text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="customer-to" className="text-xs">
                      Joined Through
                    </Label>
                    <Input
                      id="customer-to"
                      type="date"
                      value={to}
                      onChange={(event) => replaceQuery({ to: event.target.value, page: '1' })}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* Selected Rows Active Bar */}
        {selectedIds.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/10 px-4 py-2.5 text-xs text-primary shadow-2xs">
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className="border-primary/40 bg-primary/20 text-primary font-mono tabular-nums font-semibold"
              >
                {selectedIds.size} selected
              </Badge>
              <span className="font-medium text-foreground">
                customer{selectedIds.size === 1 ? '' : 's'} selected on this page
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs px-2.5 text-muted-foreground hover:text-foreground"
                onClick={() => setSelectedIds(new Set())}
              >
                Clear Selection
              </Button>
            </div>
          </div>
        )}

        {/* AUTHORITATIVE TABLE VIEW (Primary View across all viewports) */}
        {viewMode === 'table' ? (
          <div className="rounded-xl border border-border bg-card shadow-2xs overflow-hidden">
            <Table density="compact" stickyHeader containerClassName="w-full">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      aria-label="Select all customers on this page"
                      checked={
                        Boolean(customers?.items.length) &&
                        customers!.items.every((customer) => selectedIds.has(customer.id))
                      }
                      onChange={(event) =>
                        setSelectedIds(
                          event.target.checked
                            ? new Set(customers?.items.map((customer) => customer.id) ?? [])
                            : new Set(),
                        )
                      }
                    />
                  </TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Contact Point</TableHead>
                  <TableHead>Orders & Value</TableHead>
                  <TableHead>Last Order</TableHead>
                  <TableHead>Status & Lifecycle</TableHead>
                  <TableHead>Joined</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody
                className={cn(state === 'loading' && customers && 'opacity-60 transition-opacity')}
              >
                {state === 'loading' && !customers ? (
                  <TableSkeletonRows
                    columns={8}
                    rows={7}
                    columnWidths={[
                      'w-4',
                      'w-40',
                      'w-36',
                      'w-28',
                      'w-24',
                      'w-32',
                      'w-24',
                      'w-20 ml-auto',
                    ]}
                  />
                ) : customers?.items.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-36 text-center text-muted-foreground">
                      <Users className="mx-auto mb-2 size-8 opacity-20" aria-hidden="true" />
                      <p className="font-medium text-sm">No customers found.</p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Try adjusting search terms or clearing applied filters.
                      </p>
                    </TableCell>
                  </TableRow>
                ) : (
                  customers?.items.map((customer) => {
                    const initials = customer.displayName
                      .split(' ')
                      .map((n) => n[0])
                      .slice(0, 2)
                      .join('')
                      .toUpperCase();

                    return (
                      <TableRow
                        key={customer.id}
                        className="group cursor-pointer hover:bg-muted/40 transition-colors"
                        onClick={() => router.push(`/customers/${customer.id}`)}
                      >
                        {/* Checkbox */}
                        <TableCell onClick={(event) => event.stopPropagation()}>
                          <input
                            type="checkbox"
                            className="size-4 accent-primary"
                            aria-label={`Select ${customer.displayName}`}
                            checked={selectedIds.has(customer.id)}
                            onChange={() => toggleSelected(customer.id)}
                          />
                        </TableCell>

                        {/* Customer Identity */}
                        <TableCell>
                          <div className="flex items-center gap-2.5">
                            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                              {initials || 'C'}
                            </span>
                            <div className="space-y-0.5 min-w-0">
                              <span className="font-semibold text-foreground group-hover:text-primary transition-colors truncate block">
                                {customer.displayName}
                              </span>
                              <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-mono">
                                <Tooltip>
                                  <TooltipTrigger
                                    render={
                                      <button
                                        type="button"
                                        onClick={(e) =>
                                          copyText(
                                            customer.id,
                                            customer.displayReference ?? customer.customerNumber,
                                            e,
                                          )
                                        }
                                        className="hover:text-foreground inline-flex items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5 text-[11px]"
                                      />
                                    }
                                  >
                                    <span className="tabular-nums">
                                      {customer.displayReference ?? customer.customerNumber}
                                    </span>
                                    {copiedId === customer.id ? (
                                      <Check className="size-3 text-emerald-600" />
                                    ) : (
                                      <Copy className="size-3 opacity-60" />
                                    )}
                                  </TooltipTrigger>
                                  <TooltipContent side="top" className="text-xs">
                                    {copiedId === customer.id
                                      ? 'Copied code!'
                                      : 'Copy customer code'}
                                  </TooltipContent>
                                </Tooltip>
                                <Badge
                                  variant="outline"
                                  className="text-[9px] py-0 px-1 uppercase font-sans font-normal"
                                >
                                  {customer.firstSource?.replaceAll('_', ' ') ?? 'Direct'}
                                </Badge>
                              </div>
                            </div>
                          </div>
                        </TableCell>

                        {/* Contact Point */}
                        <TableCell>
                          <div className="space-y-0.5 text-xs">
                            {customer.primaryPhone ? (
                              <div className="flex items-center gap-1.5 font-medium text-foreground">
                                <Tooltip>
                                  <TooltipTrigger
                                    render={
                                      <a
                                        href={`tel:${customer.primaryPhone}`}
                                        onClick={(e) => e.stopPropagation()}
                                        className="hover:text-primary hover:underline font-mono inline-flex items-center gap-1"
                                      />
                                    }
                                  >
                                    <Phone className="size-3 text-muted-foreground opacity-70" />
                                    <span>{customer.primaryPhone}</span>
                                  </TooltipTrigger>
                                  <TooltipContent side="top" className="text-xs">
                                    Click to call {customer.primaryPhone}
                                  </TooltipContent>
                                </Tooltip>
                                <Tooltip>
                                  <TooltipTrigger
                                    render={
                                      <button
                                        type="button"
                                        onClick={(e) =>
                                          copyText(
                                            `phone-${customer.id}`,
                                            customer.primaryPhone!,
                                            e,
                                          )
                                        }
                                        className="p-0.5 text-muted-foreground hover:text-foreground"
                                      />
                                    }
                                  >
                                    {copiedId === `phone-${customer.id}` ? (
                                      <Check className="size-3 text-emerald-600" />
                                    ) : (
                                      <Copy className="size-3 opacity-60" />
                                    )}
                                  </TooltipTrigger>
                                  <TooltipContent side="top" className="text-xs">
                                    {copiedId === `phone-${customer.id}`
                                      ? 'Copied phone!'
                                      : 'Copy phone number'}
                                  </TooltipContent>
                                </Tooltip>
                              </div>
                            ) : null}
                            {customer.primaryEmail ? (
                              <div className="flex items-center gap-1 text-muted-foreground">
                                <Mail className="size-3 shrink-0 opacity-60" />
                                <span className="truncate max-w-[170px]">
                                  {customer.primaryEmail}
                                </span>
                              </div>
                            ) : null}
                            {!customer.primaryPhone && !customer.primaryEmail && (
                              <span className="text-xs italic text-muted-foreground">
                                No contact on file
                              </span>
                            )}
                          </div>
                        </TableCell>

                        {/* Orders & Value */}
                        <TableCell>
                          <div className="space-y-0.5 text-xs">
                            <p className="font-mono font-bold tabular-nums text-foreground">
                              {formatWholeTaka(customer.totalSpend)}
                            </p>
                            <div className="flex items-center gap-1.5 text-muted-foreground text-[11px]">
                              <span>{customer.orderCount ?? 0} order(s)</span>
                              {(customer.orderCount ?? 0) >= 2 && (
                                <Badge
                                  variant="secondary"
                                  className="text-[9px] py-0 px-1 bg-primary/10 text-primary border-primary/20"
                                >
                                  Repeat
                                </Badge>
                              )}
                            </div>
                          </div>
                        </TableCell>

                        {/* Last Order */}
                        <TableCell className="text-xs text-muted-foreground font-mono tabular-nums">
                          {customer.lastOrderAt ? (
                            new Intl.DateTimeFormat('en-BD', { dateStyle: 'medium' }).format(
                              new Date(customer.lastOrderAt),
                            )
                          ) : (
                            <span className="italic text-muted-foreground/60">Never</span>
                          )}
                        </TableCell>

                        {/* Status & Lifecycle */}
                        <TableCell>
                          <div className="flex flex-col gap-1 items-start">
                            <CustomerStatusBadge status={customer.status} />
                            {customer.lifecycleStage ? (
                              <Badge variant="outline" className="text-[9px] py-0 px-1 font-normal">
                                {customer.lifecycleStage.replaceAll('_', ' ')}
                              </Badge>
                            ) : null}
                            {customer.linkedChannels?.length ? (
                              <span className="text-[10px] text-muted-foreground">
                                {customer.linkedChannels.join(' · ')}
                              </span>
                            ) : null}
                            {customer.activeRestrictions && customer.activeRestrictions.length > 0
                              ? customer.activeRestrictions.map((r, i) => (
                                  <CustomerRestrictionBadge
                                    key={i}
                                    restrictionType={r}
                                    className="text-[9px] py-0 px-1"
                                    showIcon={false}
                                  />
                                ))
                              : null}
                          </div>
                        </TableCell>

                        {/* Joined Date */}
                        <TableCell className="text-xs text-muted-foreground font-mono tabular-nums">
                          {new Intl.DateTimeFormat('en-BD', { dateStyle: 'medium' }).format(
                            new Date(customer.createdAt),
                          )}
                        </TableCell>

                        {/* Row Actions */}
                        <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1">
                            <Tooltip>
                              <TooltipTrigger
                                render={
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-8 px-2 text-xs"
                                    render={<Link href={`/customers/${customer.id}`} />}
                                    nativeButton={false}
                                  />
                                }
                              >
                                <Eye className="size-3.5 mr-1" /> View
                              </TooltipTrigger>
                              <TooltipContent side="top" className="text-xs">
                                Open customer profile & history
                              </TooltipContent>
                            </Tooltip>

                            <Tooltip>
                              <TooltipTrigger
                                render={
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-8 px-2 text-xs text-primary hover:text-primary hover:bg-primary/10"
                                    render={<Link href={`/orders/new?customerId=${customer.id}`} />}
                                    nativeButton={false}
                                  />
                                }
                              >
                                <Plus className="size-3.5 mr-1" /> Order
                              </TooltipTrigger>
                              <TooltipContent side="top" className="text-xs">
                                Create new order for {customer.displayName}
                              </TooltipContent>
                            </Tooltip>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        ) : (
          /* ALTERNATIVE CARDS VIEW */
          <div
            className={cn(
              'grid gap-3 sm:grid-cols-2 lg:grid-cols-3',
              state === 'loading' && customers && 'opacity-60 transition-opacity',
            )}
          >
            {state === 'loading' && !customers ? (
              <CardSkeletonStack count={6} />
            ) : customers?.items.length === 0 ? (
              <div className="col-span-full rounded-xl border bg-card p-12 text-center text-muted-foreground">
                <Users className="mx-auto mb-2 size-8 opacity-20" aria-hidden="true" />
                <p className="text-sm font-medium">No customers found.</p>
              </div>
            ) : (
              customers?.items.map((customer) => {
                const initials = customer.displayName
                  .split(' ')
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join('')
                  .toUpperCase();

                return (
                  <div
                    key={customer.id}
                    onClick={() => router.push(`/customers/${customer.id}`)}
                    className="rounded-xl border bg-card p-4 space-y-3 shadow-2xs cursor-pointer hover:border-primary/50 transition-colors flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            className="size-4 accent-primary"
                            aria-label={`Select ${customer.displayName}`}
                            checked={selectedIds.has(customer.id)}
                            onClick={(event) => event.stopPropagation()}
                            onChange={() => toggleSelected(customer.id)}
                          />
                          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                            {initials || 'C'}
                          </span>
                          <div>
                            <h3 className="font-semibold text-foreground text-sm leading-tight hover:text-primary transition-colors">
                              {customer.displayName}
                            </h3>
                            <span className="text-[11px] text-muted-foreground">
                              <CopyReference
                                value={customer.displayReference ?? customer.customerNumber}
                                label="customer reference"
                              />
                            </span>
                          </div>
                        </div>
                        <CustomerStatusBadge status={customer.status} />
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-xs border-y py-2.5 my-3">
                        <div>
                          <span className="text-[11px] text-muted-foreground block">Contact</span>
                          {customer.primaryPhone ? (
                            <a
                              href={`tel:${customer.primaryPhone}`}
                              onClick={(e) => e.stopPropagation()}
                              className="mt-0.5 font-medium text-primary hover:underline flex items-center gap-1 font-mono text-xs"
                            >
                              <Phone className="size-3" /> {customer.primaryPhone}
                            </a>
                          ) : customer.primaryEmail ? (
                            <p className="text-muted-foreground truncate text-xs">
                              {customer.primaryEmail}
                            </p>
                          ) : (
                            <p className="text-muted-foreground italic text-xs">No contact</p>
                          )}
                        </div>
                        <div>
                          <span className="text-[11px] text-muted-foreground block">
                            Total Spend
                          </span>
                          <p className="mt-0.5 font-mono font-bold tabular-nums text-foreground">
                            {formatWholeTaka(customer.totalSpend)}{' '}
                            <span className="text-xs font-normal text-muted-foreground">
                              ({customer.orderCount ?? 0})
                            </span>
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs text-muted-foreground pt-1 border-t border-border/40">
                      <span>
                        Joined{' '}
                        {new Intl.DateTimeFormat('en-BD', { dateStyle: 'short' }).format(
                          new Date(customer.createdAt),
                        )}
                      </span>
                      <div
                        className="flex items-center gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-[11px]"
                          render={<Link href={`/customers/${customer.id}`} />}
                          nativeButton={false}
                        >
                          Profile
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-[11px] text-primary border-primary/30 hover:bg-primary/10"
                          render={<Link href={`/orders/new?customerId=${customer.id}`} />}
                          nativeButton={false}
                        >
                          <Plus className="size-3 mr-0.5" /> Order
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </ListWorkspace>
    </TooltipProvider>
  );
}
