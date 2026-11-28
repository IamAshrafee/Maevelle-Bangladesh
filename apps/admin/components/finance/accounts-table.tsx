'use client';

import {
  Activity,
  AlertCircle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  ArrowUpDown,
  Banknote,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  Landmark,
  Layers,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Scale,
  Smartphone,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import type { FinanceAccountDirectoryDto, FinancialAccountDto } from '@maevelle/contracts';
import { fetchApiData } from '@/lib/api';
import { CollectionPagination } from '@/components/collection-pagination';
import { ErrorState, LoadingState } from '@/components/ui/page-shell';

import { OperationalEmptyState } from '@/components/operational-worklist';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { NativeSelect } from '@/components/ui/native-select';
import { SearchInput } from '@/components/ui/search-input';
import { Stats, StatsCard, StatsDescription, StatsTitle, StatsValue } from '@/components/ui/stats';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatMoney, humanizeFinanceCode } from '@/lib/finance/types';
import { cn } from '@/lib/utils';

export interface AccountsTableProps {
  readonly organizationId?: string;
  readonly revision?: number;
  readonly initialData?: FinanceAccountDirectoryDto;
  readonly onTransfer?: ((account: FinancialAccountDto) => void) | undefined;
  readonly onViewActivity?: ((account: FinancialAccountDto) => void) | undefined;
  readonly onReconcile?: ((account: FinancialAccountDto) => void) | undefined;
  readonly onCreateAccount?: (() => void) | undefined;
}

type AccountTypeFilter = 'ALL' | 'BANK' | 'MOBILE_WALLET' | 'CASH' | 'OTHER';
type StatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';
type SortField = 'balance' | 'name' | 'activity';
type SortOrder = 'asc' | 'desc';

function getAccountVisual(type: string) {
  switch (type.toUpperCase()) {
    case 'BANK':
      return {
        icon: Landmark,
        iconBoxClass: 'bg-info/10 text-info dark:bg-info/50 dark:text-info ring-1 ring-info/20',
        badgeClass: 'bg-info/10 text-info border-info/20',
        label: 'Bank Account',
      };
    case 'MOBILE_WALLET':
      return {
        icon: Smartphone,
        iconBoxClass:
          'bg-primary/10 text-primary dark:bg-primary/50 dark:text-primary ring-1 ring-primary/20',
        badgeClass: 'bg-primary/10 text-primary border-primary/20',
        label: 'Mobile Wallet',
      };
    case 'CASH':
      return {
        icon: Banknote,
        iconBoxClass:
          'bg-success/10 text-success dark:bg-success/50 dark:text-success ring-1 ring-success/20',
        badgeClass: 'bg-success/10 text-success border-success/20',
        label: 'Cash Drawer',
      };
    default:
      return {
        icon: Layers,
        iconBoxClass:
          'bg-warning/10 text-warning dark:bg-warning/50 dark:text-warning ring-1 ring-warning/20',
        badgeClass: 'bg-muted text-muted-foreground border-border',
        label: humanizeFinanceCode(type),
      };
  }
}

function formatMovementTime(
  isoDate: string | null | undefined,
): { date: string; time: string } | null {
  if (!isoDate) return null;
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return null;

  return {
    date: new Intl.DateTimeFormat('en-BD', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(d),
    time: new Intl.DateTimeFormat('en-BD', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(d),
  };
}

export function AccountsTable({
  organizationId,
  revision,
  initialData,
  onTransfer,
  onViewActivity,
  onReconcile,
  onCreateAccount,
}: AccountsTableProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<AccountTypeFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [sortField, setSortField] = useState<SortField>('balance');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [page, setPage] = useState(1);
  const [directory, setDirectory] = useState(initialData);
  const [busy, setBusy] = useState(!initialData);
  const [loadError, setLoadError] = useState('');
  const [retry, setRetry] = useState(0);
  const [copyError, setCopyError] = useState('');

  useEffect(() => {
    if (!organizationId) return;
    const controller = new AbortController();
    const parameters = new URLSearchParams({
      q: searchQuery.trim(),
      page: String(page),
      sort: sortField,
      order: sortOrder,
    });
    if (typeFilter !== 'ALL') parameters.set('type', typeFilter);
    if (statusFilter !== 'ALL') parameters.set('status', statusFilter);

    setBusy(true);
    setLoadError('');
    const timer = setTimeout(() => {
      void fetchApiData<FinanceAccountDirectoryDto>(
        `/admin/finance/accounts/directory?${parameters}`,
        {
          signal: controller.signal,
          headers: { 'x-organization-id': organizationId },
          cache: 'no-store',
        },
        { requireData: true },
      )
        .then((result) => {
          if (controller.signal.aborted) return;
          const lastPage = Math.max(1, result.pagination.totalPages);
          if (page > lastPage) {
            setPage(lastPage);
            return;
          }
          setDirectory(result);
          setBusy(false);
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          setLoadError(
            error instanceof Error ? error.message : 'The account directory could not be loaded.',
          );
          setBusy(false);
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    organizationId,
    page,
    revision,
    retry,
    searchQuery,
    sortField,
    sortOrder,
    statusFilter,
    typeFilter,
  ]);

  const kpis = directory?.summary;
  const rows = directory?.items ?? [];

  const hasActiveFilters = searchQuery !== '' || typeFilter !== 'ALL' || statusFilter !== 'ALL';

  const resetFilters = () => {
    setPage(1);
    setSearchQuery('');
    setTypeFilter('ALL');
    setStatusFilter('ALL');
  };

  const handleCopyCode = async (code: string, id: string) => {
    setCopyError('');
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setCopyError('Could not copy the account code. Select the code in the table to copy it.');
    }
  };

  if (kpis?.totalCount === 0 && !busy && !loadError) {
    return (
      <OperationalEmptyState
        title="No financial accounts"
        description="Create Cash, Bank, mobile-wallet, or courier holding accounts before recording account-backed money movement."
        action={
          onCreateAccount ? (
            <Button onClick={onCreateAccount}>
              <Plus className="size-4" /> Create first account
            </Button>
          ) : undefined
        }
      />
    );
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 sm:gap-5">
      {kpis ? (
        <Stats
          aria-label="Financial accounts summary"
          className="grid-cols-1 sm:grid-cols-2 md:grid-cols-2 2xl:grid-cols-4"
        >
          <StatsCard>
            <StatsTitle>Active account balances</StatsTitle>
            <StatsValue className="font-mono tabular-nums whitespace-normal break-all overflow-visible text-clip text-lg">
              {kpis.balances.map(({ currency, total }) => (
                <span key={currency} className="block">
                  {formatMoney(total, currency)}
                </span>
              ))}
              {kpis.balances.length === 0 ? 'No active accounts' : null}
            </StatsValue>
            <StatsDescription>Across all active accounts</StatsDescription>
          </StatsCard>
          <StatsCard>
            <StatsTitle>Commercial Banks</StatsTitle>
            <StatsValue className="font-mono tabular-nums whitespace-normal break-all overflow-visible text-clip text-lg">
              {kpis.balances.map(({ currency, bank }) => (
                <span key={currency} className="block">
                  {formatMoney(bank, currency)}
                </span>
              ))}
            </StatsValue>
            <StatsDescription>Operating bank holdings</StatsDescription>
          </StatsCard>
          <StatsCard>
            <StatsTitle>Cash & Mobile Money</StatsTitle>
            <StatsValue className="font-mono tabular-nums whitespace-normal break-all overflow-visible text-clip text-lg">
              {kpis.balances.map(({ currency, cash_and_wallet }) => (
                <span key={currency} className="block">
                  {formatMoney(cash_and_wallet, currency)}
                </span>
              ))}
            </StatsValue>
            <StatsDescription>Immediate operating liquidity</StatsDescription>
          </StatsCard>
          <StatsCard>
            <StatsTitle>Active Accounts</StatsTitle>
            <StatsValue>
              {kpis.activeCount}{' '}
              <span className="text-xs font-normal text-muted-foreground">/ {kpis.totalCount}</span>
            </StatsValue>
            <StatsDescription>
              {kpis.totalCount - kpis.activeCount > 0
                ? `${kpis.totalCount - kpis.activeCount} inactive/frozen`
                : 'All accounts operational'}
            </StatsDescription>
          </StatsCard>
        </Stats>
      ) : null}

      {/* 2. Compact Search, Filter & Sort Toolbar */}
      <div className="flex flex-col gap-2.5 rounded-lg border bg-card p-2.5 sm:p-3 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
          <div className="w-full sm:max-w-xs">
            <SearchInput
              value={searchQuery}
              onChange={(value) => {
                setPage(1);
                setSearchQuery(value);
              }}
              onClear={() => {
                setPage(1);
                setSearchQuery('');
              }}
              placeholder="Search by name, code, or label..."
              maxLength={120}
              shortcut="/"
              label="Search accounts"
              className="h-8 text-xs"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <NativeSelect
              size="sm"
              value={typeFilter}
              onChange={(e) => {
                setPage(1);
                setTypeFilter(e.target.value as AccountTypeFilter);
              }}
              aria-label="Filter by account type"
              className="w-full sm:w-40 text-xs"
            >
              <option value="ALL">All account types</option>
              <option value="BANK">Banks</option>
              <option value="MOBILE_WALLET">Mobile wallets</option>
              <option value="CASH">Cash drawers</option>
              <option value="OTHER">Other / Clearing</option>
            </NativeSelect>

            <NativeSelect
              size="sm"
              value={statusFilter}
              onChange={(e) => {
                setPage(1);
                setStatusFilter(e.target.value as StatusFilter);
              }}
              aria-label="Filter by account status"
              className="w-full sm:w-32 text-xs"
            >
              <option value="ALL">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </NativeSelect>

            {hasActiveFilters ? (
              <Button
                size="xs"
                variant="ghost"
                onClick={resetFilters}
                className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="size-3" /> Reset
              </Button>
            ) : null}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2.5 border-t pt-2 lg:border-t-0 lg:pt-0">
          <span className="text-[11px] text-muted-foreground whitespace-nowrap">
            {directory ? `${directory.pagination.totalItems} matching accounts` : null}
          </span>

          <div className="flex items-center gap-1.5">
            <span className="hidden text-[11px] text-muted-foreground sm:inline">Sort:</span>
            <NativeSelect
              size="sm"
              value={`${sortField}-${sortOrder}`}
              onChange={(e) => {
                const [field, order] = e.target.value.split('-') as [SortField, SortOrder];
                setPage(1);
                setSortField(field);
                setSortOrder(order);
              }}
              aria-label="Sort accounts"
              className="text-xs"
            >
              <option value="balance-desc">Balance: Highest first</option>
              <option value="balance-asc">Balance: Lowest first</option>
              <option value="name-asc">Name: A to Z</option>
              <option value="name-desc">Name: Z to A</option>
              <option value="activity-desc">Activity: Most recent</option>
            </NativeSelect>

            {onCreateAccount ? (
              <Button size="sm" onClick={onCreateAccount} className="h-8 gap-1 text-xs">
                <Plus className="size-3.5" /> Add account
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      {/* 3. The Accounts Table / Filtered Empty State */}
      {copyError ? (
        <p role="alert" className="text-sm text-destructive">
          {copyError}
        </p>
      ) : null}
      {loadError ? (
        <ErrorState
          title="Accounts could not be loaded"
          message={loadError}
          onRetry={() => setRetry((n) => n + 1)}
        />
      ) : busy ? (
        <LoadingState message="Loading accounts..." />
      ) : rows.length === 0 ? (
        <Empty className="py-10 border rounded-xl bg-card/40">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Landmark className="size-4" />
            </EmptyMedia>
            <EmptyTitle>No accounts match your filters</EmptyTitle>
            <EmptyDescription>
              Try adjusting your search query or changing the type or status filter.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" variant="outline" onClick={resetFilters} className="gap-1.5">
              <RotateCcw className="size-3.5" /> Clear filters
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card shadow-2xs">
          <Table stickyHeader density="compact">
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="min-w-[220px] py-2 px-3.5">
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      if (sortField === 'name') {
                        setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
                      } else {
                        setSortField('name');
                        setSortOrder('asc');
                      }
                    }}
                    className="-ml-2 h-7 px-2 text-[11px] font-semibold tracking-wider uppercase text-muted-foreground hover:text-foreground hover:bg-muted/70 gap-1.5"
                  >
                    <span>Account</span>
                    {sortField === 'name' ? (
                      sortOrder === 'asc' ? (
                        <ArrowUp className="size-3 text-primary" />
                      ) : (
                        <ArrowDown className="size-3 text-primary" />
                      )
                    ) : (
                      <ArrowUpDown className="size-3 text-muted-foreground/40" />
                    )}
                  </Button>
                </TableHead>
                <TableHead className="w-[140px] hidden sm:table-cell py-2 px-3 text-[11px] font-semibold tracking-wider uppercase text-muted-foreground">
                  Type
                </TableHead>
                <TableHead className="w-[100px] py-2 px-3 text-[11px] font-semibold tracking-wider uppercase text-muted-foreground">
                  Status
                </TableHead>
                <TableHead className="min-w-[150px] text-right py-2 px-3.5">
                  <div className="flex justify-end">
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setPage(1);
                        if (sortField === 'balance') {
                          setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
                        } else {
                          setSortField('balance');
                          setSortOrder('desc');
                        }
                      }}
                      className="-mr-2 h-7 px-2 text-[11px] font-semibold tracking-wider uppercase text-muted-foreground hover:text-foreground hover:bg-muted/70 gap-1.5"
                    >
                      <span>Ledger balance</span>
                      {sortField === 'balance' ? (
                        sortOrder === 'asc' ? (
                          <ArrowUp className="size-3 text-primary" />
                        ) : (
                          <ArrowDown className="size-3 text-primary" />
                        )
                      ) : (
                        <ArrowUpDown className="size-3 text-muted-foreground/40" />
                      )}
                    </Button>
                  </div>
                </TableHead>
                <TableHead className="min-w-[130px] hidden md:table-cell py-2 px-3 text-[11px] font-semibold tracking-wider uppercase text-muted-foreground">
                  Last movement
                </TableHead>
                <TableHead className="w-[160px] text-right py-2 px-3.5 text-[11px] font-semibold tracking-wider uppercase text-muted-foreground">
                  Actions
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((account) => {
                const visual = getAccountVisual(account.account_type);
                const Icon = visual.icon;
                const isNegative = account.ledger_balance.startsWith('-');
                const isCopied = copiedId === account.id;
                const movement = formatMovementTime(account.last_movement_at);

                return (
                  <TableRow
                    key={account.id}
                    className="group/row hover:bg-muted/40 transition-colors border-b border-border/70"
                  >
                    {/* 1. Account details */}
                    <TableCell className="py-2.5 px-3.5">
                      <div className="flex items-center gap-3">
                        <div
                          className={cn(
                            'flex size-8 shrink-0 items-center justify-center rounded-lg transition-transform group-hover/row:scale-105',
                            visual.iconBoxClass,
                          )}
                        >
                          <Icon className="size-4" />
                        </div>
                        <div className="min-w-0">
                          <Link
                            href={`/finance/accounts/${account.id}`}
                            className="block truncate text-xs sm:text-sm font-semibold text-foreground hover:text-primary transition-colors"
                          >
                            {account.name}
                          </Link>
                          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground mt-0.5">
                            <span className="font-mono tracking-tight font-medium text-foreground/80">
                              {account.account_number}
                            </span>
                            <button
                              type="button"
                              data-slot="button"
                              onClick={() => handleCopyCode(account.account_number, account.id)}
                              title="Copy account number"
                              className="inline-flex size-4 items-center justify-center rounded text-muted-foreground/60 hover:text-foreground hover:bg-muted transition"
                            >
                              {isCopied ? (
                                <Check className="size-3 text-success animate-in zoom-in-50 duration-150" />
                              ) : (
                                <Copy className="size-2.5 opacity-0 group-hover/row:opacity-100 transition-opacity" />
                              )}
                            </button>
                            {account.reference_label ? (
                              <>
                                <span className="text-muted-foreground/40">·</span>
                                <span className="truncate max-w-[130px] text-[10px] text-muted-foreground">
                                  {account.reference_label}
                                </span>
                              </>
                            ) : null}
                          </div>
                          {/* Mobile-only type inline badge */}
                          <div className="mt-1 sm:hidden">
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-medium border',
                                visual.badgeClass,
                              )}
                            >
                              <Icon className="size-2.5" />
                              {visual.label}
                            </span>
                          </div>
                        </div>
                      </div>
                    </TableCell>

                    {/* 2. Account Type (Tablet & Desktop) */}
                    <TableCell className="hidden sm:table-cell py-2.5 px-3">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium',
                          visual.badgeClass,
                        )}
                      >
                        <Icon className="size-3 shrink-0 opacity-80" />
                        <span>{visual.label}</span>
                      </span>
                    </TableCell>

                    {/* 3. Status */}
                    <TableCell className="py-2.5 px-3">
                      <StatusBadge status={account.status} className="text-[11px] px-2 py-0" />
                    </TableCell>

                    {/* 4. Ledger Balance */}
                    <TableCell className="py-2.5 px-3.5 text-right">
                      <div className="flex flex-col items-end">
                        <span
                          className={cn(
                            'font-mono text-xs sm:text-sm font-semibold tabular-nums',
                            isNegative
                              ? 'text-destructive flex items-center gap-1'
                              : 'text-foreground',
                          )}
                        >
                          {isNegative ? (
                            <AlertCircle className="size-3.5 inline text-destructive" />
                          ) : null}
                          {formatMoney(account.ledger_balance, account.currency_code)}
                        </span>
                        <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground/70">
                          {account.currency_code || 'BDT'}
                        </span>
                      </div>
                    </TableCell>

                    {/* 5. Last Movement (Desktop) */}
                    <TableCell className="hidden md:table-cell py-2.5 px-3">
                      {movement ? (
                        <div className="flex flex-col">
                          <span className="text-xs font-medium text-foreground">
                            {movement.date}
                          </span>
                          <span className="text-[10px] text-muted-foreground font-mono">
                            {movement.time}
                          </span>
                        </div>
                      ) : (
                        <span className="text-[11px] italic text-muted-foreground">
                          No movements
                        </span>
                      )}
                    </TableCell>

                    {/* 6. Single-line Actions (No wrapping) */}
                    <TableCell className="py-2.5 px-3.5 text-right">
                      <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                        {onTransfer && account.status === 'ACTIVE' ? (
                          <Button
                            size="xs"
                            variant="outline"
                            className="h-7 gap-1.5 px-2.5 text-xs font-medium text-foreground hover:bg-muted shadow-2xs"
                            onClick={() => onTransfer(account)}
                          >
                            <ArrowLeftRight className="size-3 text-muted-foreground" />
                            <span>Transfer</span>
                          </Button>
                        ) : null}

                        {onViewActivity ? (
                          <Button
                            size="xs"
                            variant="ghost"
                            className="hidden xl:inline-flex h-7 gap-1 px-2 text-xs font-medium text-muted-foreground hover:text-foreground"
                            onClick={() => onViewActivity(account)}
                          >
                            <Activity className="size-3" />
                            <span>Activity</span>
                          </Button>
                        ) : null}

                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button
                                size="icon-xs"
                                variant="ghost"
                                className="size-7 text-muted-foreground hover:text-foreground"
                                title="More account actions"
                              />
                            }
                          >
                            <MoreHorizontal className="size-3.5" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48">
                            {onViewActivity ? (
                              <DropdownMenuItem onClick={() => onViewActivity(account)}>
                                <Activity className="size-3.5 mr-2 text-muted-foreground" />
                                <span>View activity</span>
                              </DropdownMenuItem>
                            ) : null}
                            {onReconcile && account.status === 'ACTIVE' ? (
                              <DropdownMenuItem onClick={() => onReconcile(account)}>
                                <Scale className="size-3.5 mr-2 text-muted-foreground" />
                                <span>Reconcile balance</span>
                              </DropdownMenuItem>
                            ) : null}
                            <DropdownMenuItem
                              onClick={() => handleCopyCode(account.account_number, account.id)}
                            >
                              <Copy className="size-3.5 mr-2 text-muted-foreground" />
                              <span>Copy account code</span>
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              render={<Link href={`/finance/accounts/${account.id}`} />}
                            >
                              <ExternalLink className="size-3.5 mr-2 text-muted-foreground" />
                              <span>Account details</span>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>

                        <Button
                          size="icon-xs"
                          variant="ghost"
                          className="size-7 text-muted-foreground/60 hover:text-foreground"
                          render={<Link href={`/finance/accounts/${account.id}`} />}
                          title="View Account Details & Provenance"
                        >
                          <ChevronRight className="size-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
      {!busy && !loadError && directory && directory.pagination.totalPages > 1 ? (
        <CollectionPagination
          pagination={directory.pagination}
          onPageChange={setPage}
          label="accounts"
        />
      ) : null}
    </div>
  );
}
