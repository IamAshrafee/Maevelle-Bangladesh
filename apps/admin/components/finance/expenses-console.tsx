'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import { Download, Layers, Plus, RefreshCw } from 'lucide-react';
import type {
  CapitalContributorDto,
  FinanceExpenseDto,
  FinanceExpensesSummaryDto,
  FinancialAccountDto,
  PaginatedResultDto,
} from '@maevelle/contracts';
import { useAdminCapability } from '@/components/admin-capabilities';
import { OperationalFeedback } from '@/components/operational-worklist';
import { Button } from '@/components/ui/button';
import { AdminPage, PageHeader } from '@/components/ui/page-shell';
import { Skeleton } from '@/components/ui/skeleton';
import { fetchApiData } from '@/lib/api';
import type { ExpenseCategoryDto } from '@/lib/finance/types';
import { useQueryParamsSync } from '@/lib/navigation/use-query-params-sync';

import { ExpensesMetrics } from './expenses/expenses-metrics';
import { ExpensesFilterBar } from './expenses/expenses-filter-bar';
import { ExpensesTable } from './expenses/expenses-table';
import { RecordExpenseSheet } from './expenses/record-expense-sheet';
import { PayExpenseDialog } from './expenses/pay-expense-dialog';
import { BatchSettlementDialog } from './expenses/batch-settlement-dialog';
import { ManageCategoriesDialog } from './expenses/manage-categories-dialog';
import { ExpenseAdjustmentSheet } from './expenses/expense-adjustment-sheet';
import { CancelExpenseDialog } from './expenses/cancel-expense-dialog';
import { EditExpenseDialog } from './expenses/edit-expense-dialog';
import type {
  ExpenseDialogState,
  ExpenseFilterPaymentState,
  ExpenseFilterStatus,
  ExpensesWorkspaceData,
} from './expenses/types';

const emptyPagination = { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 };

export function ExpensesConsole() {
  const searchParams = useSearchParams();
  const { setParams } = useQueryParamsSync();

  // Capabilities
  const canViewExpenses = useAdminCapability('finance.expenses.view');
  const canCreateExpenses = useAdminCapability('finance.expenses.create');
  const canPayExpenses = useAdminCapability('finance.expenses.pay');
  const canManageCategories = useAdminCapability('finance.categories.manage');
  const canViewAccounts = useAdminCapability('finance.accounts.view');
  const canViewCapital = useAdminCapability('finance.capital.view');
  const canManageCapital = useAdminCapability('finance.capital.manage');

  // Filter state initialized from URL query params
  const query = searchParams.get('q') || '';
  const status = (searchParams.get('status') as ExpenseFilterStatus) || 'ALL';
  const paymentState = (searchParams.get('paymentState') as ExpenseFilterPaymentState) || 'ALL';
  const categoryId = searchParams.get('categoryId') || '';
  const accountId = searchParams.get('accountId') || '';
  const from = searchParams.get('from') || '';
  const to = searchParams.get('to') || '';
  const sourceDomain = searchParams.get('sourceDomain') || '';
  const sourceId = searchParams.get('sourceId') || '';
  const page = Math.max(1, Number(searchParams.get('page') || '1'));

  // Data & UI states
  const [data, setData] = React.useState<ExpensesWorkspaceData>({
    expenses: [],
    pagination: emptyPagination,
    summary: null,
    categories: [],
    accounts: [],
    contributors: [],
  });

  const [state, setState] = React.useState<'loading' | 'ready' | 'error'>('loading');
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [messageTone, setMessageTone] = React.useState<'success' | 'warning' | 'danger'>('success');
  const [dialogState, setDialogState] = React.useState<ExpenseDialogState | null>(null);
  const [selectedIds, setSelectedIds] = React.useState<readonly string[]>([]);

  // Load workspace data
  const loadData = React.useCallback(async () => {
    if (!canViewExpenses) {
      setState('ready');
      return;
    }

    setState('loading');
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: '25',
      });
      if (query.trim()) params.set('q', query.trim());
      if (status !== 'ALL') params.set('status', status);
      if (paymentState !== 'ALL') params.set('paymentState', paymentState);
      if (categoryId) params.set('categoryId', categoryId);
      if (accountId) params.set('accountId', accountId);
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      if (sourceDomain) params.set('sourceDomain', sourceDomain);
      if (sourceId) params.set('sourceId', sourceId);

      const [expensesResult, summaryResult, categoriesResult, accountsResult, contributorsResult] =
        await Promise.all([
          fetchApiData<PaginatedResultDto<FinanceExpenseDto>>(
            `/admin/finance/expenses?${params.toString()}`,
          ).catch(() => ({ items: [], pagination: emptyPagination })),
          fetchApiData<FinanceExpensesSummaryDto>('/admin/finance/expenses/summary').catch(() => null),
          fetchApiData<readonly ExpenseCategoryDto[]>('/admin/finance/categories').catch(() => []),
          canViewAccounts
            ? fetchApiData<readonly FinancialAccountDto[]>('/admin/finance/accounts').catch(() => [])
            : Promise.resolve([]),
          canViewCapital
            ? fetchApiData<readonly CapitalContributorDto[]>('/admin/finance/capital/contributors').catch(
                () => [],
              )
            : Promise.resolve([]),
        ]);

      setData({
        expenses: expensesResult.items,
        pagination: expensesResult.pagination,
        summary: summaryResult,
        categories: categoriesResult,
        accounts: accountsResult,
        contributors: contributorsResult,
      });
      setState('ready');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to load expense records.');
      setMessageTone('danger');
      setState('error');
    }
  }, [
    canViewExpenses,
    canViewAccounts,
    canViewCapital,
    page,
    query,
    status,
    paymentState,
    categoryId,
    accountId,
    from,
    to,
    sourceDomain,
    sourceId,
  ]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  // Clean up selected items when expenses change
  React.useEffect(() => {
    setSelectedIds((prev) => {
      const existing = new Set(data.expenses.map((e) => e.id));
      return prev.filter((id) => existing.has(id));
    });
  }, [data.expenses]);

  // URL query param updates
  const updateFilters = (newParams: Record<string, string | number | undefined>) => {
    setParams({
      ...newParams,
      page: newParams.page !== undefined ? newParams.page : 1, // reset page to 1 on filter changes unless explicit
    });
  };

  const handleQueryChange = (newQuery: string) => {
    updateFilters({ q: newQuery.trim() || undefined });
  };

  const handleStatusChange = (newStatus: ExpenseFilterStatus) => {
    updateFilters({ status: newStatus === 'ALL' ? undefined : newStatus });
  };

  const handlePaymentStateChange = (newState: ExpenseFilterPaymentState) => {
    updateFilters({ paymentState: newState === 'ALL' ? undefined : newState });
  };

  const handleCategoryChange = (newCatId: string) => {
    updateFilters({ categoryId: newCatId || undefined });
  };

  const handleAccountChange = (newAccountId: string) => {
    updateFilters({ accountId: newAccountId || undefined });
  };

  const handleDateRangeChange = (newFrom: string, newTo: string) => {
    updateFilters({
      from: newFrom || undefined,
      to: newTo || undefined,
    });
  };

  const handleResetFilters = () => {
    setParams({
      q: undefined,
      status: undefined,
      paymentState: undefined,
      categoryId: undefined,
      accountId: undefined,
      from: undefined,
      to: undefined,
      sourceDomain: undefined,
      sourceId: undefined,
      page: undefined,
    });
  };

  const handlePageChange = (newPage: number) => {
    setParams({ page: newPage });
  };

  // Selection handlers
  const handleToggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id],
    );
  };

  const payableExpenses = React.useMemo(
    () => data.expenses.filter((e) => e.status === 'RECORDED' && Number(e.outstanding) > 0),
    [data.expenses],
  );

  const handleToggleSelectAll = () => {
    const allPayableIds = payableExpenses.map((e) => e.id);
    const areAllSelected = allPayableIds.every((id) => selectedIds.includes(id));
    if (areAllSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(allPayableIds);
    }
  };

  // Dialog action execution
  const handleRecordExpense = async (payload: {
    categoryId: string;
    amount: string;
    currencyCode: string;
    description: string;
    expenseDate: string;
    payeeName?: string | undefined;
    externalReference?: string | undefined;
    notes?: string | undefined;
    accountId?: string | undefined;
    capitalContributorId?: string | undefined;
    paymentReference?: string | undefined;
  }) => {
    setBusy(true);
    setMessage('');
    try {
      await fetchApiData('/admin/finance/expenses', {
        method: 'POST',
        body: JSON.stringify({
          ...payload,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      setDialogState(null);
      setMessage('Expense recorded successfully. Financial balances refreshed.');
      setMessageTone('success');
      await loadData();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Expense recording was rejected.');
      setMessageTone('danger');
    } finally {
      setBusy(false);
    }
  };

  const handlePayExpense = async (payload: {
    expenseId: string;
    accountId: string;
    amount: string;
    reference?: string | undefined;
  }) => {
    setBusy(true);
    setMessage('');
    try {
      await fetchApiData(`/admin/finance/expenses/${payload.expenseId}/pay`, {
        method: 'POST',
        body: JSON.stringify({
          accountId: payload.accountId,
          amount: payload.amount,
          reference: payload.reference,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      setDialogState(null);
      setMessage('Payment recorded. Account balance and ledger updated.');
      setMessageTone('success');
      await loadData();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Expense payment was rejected.');
      setMessageTone('danger');
    } finally {
      setBusy(false);
    }
  };

  const handleBatchSettlement = async (payload: {
    accountId: string;
    allocations: readonly { expenseId: string; amount: string }[];
    reference?: string | undefined;
  }) => {
    setBusy(true);
    setMessage('');
    try {
      await fetchApiData('/admin/finance/expense-settlements', {
        method: 'POST',
        body: JSON.stringify({
          accountId: payload.accountId,
          allocations: payload.allocations,
          reference: payload.reference,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      setDialogState(null);
      setSelectedIds([]);
      setMessage(
        `Grouped settlement of ${payload.allocations.length} expenses completed successfully.`,
      );
      setMessageTone('success');
      await loadData();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Grouped settlement was rejected.');
      setMessageTone('danger');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCategory = async (payload: {
    code: string;
    name: string;
    classification: string;
  }) => {
    setBusy(true);
    setMessage('');
    try {
      await fetchApiData('/admin/finance/categories', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setMessage(`Category "${payload.name}" created successfully.`);
      setMessageTone('success');
      await loadData();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Category creation failed.');
      setMessageTone('danger');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateCategory = async (
    id: string,
    payload: { name?: string; status?: 'ACTIVE' | 'INACTIVE'; classification?: string },
  ) => {
    setBusy(true);
    setMessage('');
    try {
      await fetchApiData(`/admin/finance/categories/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setMessage('Category updated successfully.');
      setMessageTone('success');
      await loadData();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Category update failed.');
      setMessageTone('danger');
    } finally {
      setBusy(false);
    }
  };

  const handleAdjustExpense = async (payload: {
    expenseId: string;
    expectedVersion: number;
    adjustmentType: string;
    amount: string;
    reason: string;
  }) => {
    setBusy(true);
    setMessage('');
    try {
      await fetchApiData(`/admin/finance/expenses/${payload.expenseId}/adjustments`, {
        method: 'POST',
        body: JSON.stringify({
          adjustmentType: payload.adjustmentType,
          amount: payload.amount,
          reason: payload.reason,
          expectedVersion: payload.expectedVersion,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      setDialogState(null);
      setMessage('Adjustment recorded without altering historical amount.');
      setMessageTone('success');
      await loadData();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Expense adjustment was rejected.');
      setMessageTone('danger');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelExpense = async (payload: {
    expenseId: string;
    expectedVersion: number;
    reason: string;
  }) => {
    setBusy(true);
    setMessage('');
    try {
      await fetchApiData(`/admin/finance/expenses/${payload.expenseId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({
          expectedVersion: payload.expectedVersion,
          reason: payload.reason,
        }),
      });
      setDialogState(null);
      setMessage('Unpaid expense cancelled. Audit record preserved.');
      setMessageTone('success');
      await loadData();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Expense cancellation was rejected.');
      setMessageTone('danger');
    } finally {
      setBusy(false);
    }
  };

  const handleEditExpense = async (payload: {
    expenseId: string;
    payeeName?: string | null | undefined;
    externalReference?: string | null | undefined;
    notes?: string | null | undefined;
  }) => {
    setBusy(true);
    setMessage('');
    try {
      await fetchApiData(`/admin/finance/expenses/${payload.expenseId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setDialogState(null);
      setMessage('Expense details updated.');
      setMessageTone('success');
      await loadData();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to update expense details.');
      setMessageTone('danger');
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    if (!data.expenses.length) return;
    const headers = [
      'Expense Number',
      'Description',
      'Category',
      'Payee / Vendor',
      'Expense Date',
      'Currency',
      'Total Amount',
      'Paid Amount',
      'Outstanding Due',
      'Status',
      'External Reference',
      'Notes',
    ];

    const rows = data.expenses.map((e) => [
      `"${e.expense_number}"`,
      `"${(e.description || '').replace(/"/g, '""')}"`,
      `"${(e.category_name || '').replace(/"/g, '""')}"`,
      `"${(e.payee_name || '').replace(/"/g, '""')}"`,
      `"${e.expense_date.slice(0, 10)}"`,
      `"${e.currency_code}"`,
      `"${e.amount}"`,
      `"${e.paid}"`,
      `"${e.outstanding}"`,
      `"${e.status}"`,
      `"${(e.external_reference || '').replace(/"/g, '""')}"`,
      `"${(e.notes || '').replace(/"/g, '""')}"`,
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute(
      'download',
      `expenses-export-${new Date().toISOString().slice(0, 10)}.csv`,
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Header Actions
  const headerActions = (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        className="gap-1.5 h-9"
        onClick={handleExportCsv}
        disabled={data.expenses.length === 0}
        title={data.expenses.length === 0 ? 'No expenses to export' : 'Export current expenses to CSV'}
      >
        <Download className="size-4" />
        <span className="hidden sm:inline">Export CSV</span>
      </Button>

      {canManageCategories ? (
        <Button
          variant="outline"
          className="gap-1.5 h-9"
          onClick={() => setDialogState({ kind: 'manage-categories' })}
        >
          <Layers className="size-4" />
          <span>Categories</span>
        </Button>
      ) : null}

      {canCreateExpenses ? (
        <Button
          className="gap-1.5 h-9"
          onClick={() => setDialogState({ kind: 'record-expense' })}
        >
          <Plus className="size-4" />
          <span>Record Expense</span>
        </Button>
      ) : null}
    </div>
  );

  return (
    <AdminPage variant="wide">
      <div className="flex flex-col gap-6">
        <PageHeader
          eyebrow="Payments & Finance"
          title="Business Expenses"
          description="Record operating obligations, connect supply costs, and pay expenses from real business accounts."
          actions={headerActions}
        />

        {message ? (
          <OperationalFeedback tone={messageTone}>{message}</OperationalFeedback>
        ) : null}

        {/* Executive Metric Cards */}
        {state === 'ready' && data.summary ? (
          <ExpensesMetrics
            summary={data.summary}
            onFilterOutstanding={() => {
              handleStatusChange('RECORDED');
              handlePaymentStateChange('OUTSTANDING');
            }}
            onFilterPaid={() => {
              handleStatusChange('RECORDED');
              handlePaymentStateChange('PAID');
            }}
          />
        ) : state === 'loading' ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-28 rounded-2xl" />
            ))}
          </div>
        ) : null}

        {/* Search, Status Pills & Filter Drawer */}
        <ExpensesFilterBar
          query={query}
          status={status}
          paymentState={paymentState}
          categoryId={categoryId}
          accountId={accountId}
          from={from}
          to={to}
          sourceDomain={sourceDomain}
          sourceId={sourceId}
          categories={data.categories}
          accounts={data.accounts}
          loading={state === 'loading'}
          onQueryChange={handleQueryChange}
          onStatusChange={handleStatusChange}
          onPaymentStateChange={handlePaymentStateChange}
          onCategoryChange={handleCategoryChange}
          onAccountChange={handleAccountChange}
          onDateRangeChange={handleDateRangeChange}
          onClearSource={() => updateFilters({ sourceDomain: undefined, sourceId: undefined })}
          onReset={handleResetFilters}
        />

        {/* Error State */}
        {state === 'error' ? (
          <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-5">
            <p className="font-medium text-foreground">Expense data is temporarily unavailable.</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Please check your connection and retry. Ledger integrity is guaranteed.
            </p>
            <Button className="mt-4 gap-1.5" variant="outline" onClick={() => void loadData()}>
              <RefreshCw className="size-4" /> Try Again
            </Button>
          </div>
        ) : null}

        {/* Table & Mobile Cards */}
        {state === 'ready' ? (
          <ExpensesTable
            expenses={data.expenses}
            pagination={data.pagination}
            selectedIds={selectedIds}
            canPay={canPayExpenses}
            canCreate={canCreateExpenses}
            loading={busy}
            onToggleSelectOne={handleToggleSelectOne}
            onToggleSelectAll={handleToggleSelectAll}
            onPayOne={(expense) => setDialogState({ kind: 'pay-expense', expense })}
            onBatchSettle={() => {
              const selectedExpenses = data.expenses.filter((e) => selectedIds.includes(e.id));
              setDialogState({ kind: 'batch-settlement', expenses: selectedExpenses });
            }}
            onAdjust={(expense) => setDialogState({ kind: 'adjust-expense', expense })}
            onCancel={(expense) => setDialogState({ kind: 'cancel-expense', expense })}
            onEdit={(expense) => setDialogState({ kind: 'edit-expense', expense })}
            onPageChange={handlePageChange}
          />
        ) : state === 'loading' ? (
          <div className="space-y-3">
            <Skeleton className="h-12 w-full rounded-xl" />
            <Skeleton className="h-64 w-full rounded-xl" />
          </div>
        ) : null}
      </div>

      {/* Dialogs and Sheets */}
      <RecordExpenseSheet
        open={dialogState?.kind === 'record-expense'}
        categories={data.categories}
        accounts={data.accounts}
        contributors={data.contributors}
        canManageCapital={canManageCapital}
        busy={busy}
        onOpenChange={(open) => {
          if (!open) setDialogState(null);
        }}
        onOpenCategoryDialog={() => setDialogState({ kind: 'manage-categories' })}
        onSubmit={handleRecordExpense}
      />

      <PayExpenseDialog
        open={dialogState?.kind === 'pay-expense'}
        expense={dialogState?.kind === 'pay-expense' ? dialogState.expense : null}
        accounts={data.accounts}
        busy={busy}
        onOpenChange={(open) => {
          if (!open) setDialogState(null);
        }}
        onPay={handlePayExpense}
      />

      <BatchSettlementDialog
        open={dialogState?.kind === 'batch-settlement'}
        expenses={dialogState?.kind === 'batch-settlement' ? dialogState.expenses : []}
        accounts={data.accounts}
        busy={busy}
        onOpenChange={(open) => {
          if (!open) setDialogState(null);
        }}
        onSettle={handleBatchSettlement}
      />

      <ManageCategoriesDialog
        open={dialogState?.kind === 'manage-categories'}
        categories={data.categories}
        busy={busy}
        onOpenChange={(open) => {
          if (!open) setDialogState(null);
        }}
        onCreateCategory={handleCreateCategory}
        onUpdateCategory={handleUpdateCategory}
      />

      <ExpenseAdjustmentSheet
        open={dialogState?.kind === 'adjust-expense'}
        expense={dialogState?.kind === 'adjust-expense' ? dialogState.expense : null}
        busy={busy}
        onOpenChange={(open) => {
          if (!open) setDialogState(null);
        }}
        onAdjust={handleAdjustExpense}
      />

      <CancelExpenseDialog
        open={dialogState?.kind === 'cancel-expense'}
        expense={dialogState?.kind === 'cancel-expense' ? dialogState.expense : null}
        busy={busy}
        onOpenChange={(open) => {
          if (!open) setDialogState(null);
        }}
        onCancel={handleCancelExpense}
      />

      <EditExpenseDialog
        open={dialogState?.kind === 'edit-expense'}
        expense={dialogState?.kind === 'edit-expense' ? dialogState.expense : null}
        busy={busy}
        onOpenChange={(open) => {
          if (!open) setDialogState(null);
        }}
        onSave={handleEditExpense}
      />
    </AdminPage>
  );
}
