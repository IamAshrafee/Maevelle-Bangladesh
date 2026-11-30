'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Ban,
  BriefcaseBusiness,
  Check,
  Copy,
  CreditCard,
  ExternalLink,
  HandCoins,
  Pencil,
  PencilLine,
  ReceiptText,
} from 'lucide-react';
import type { FinanceExpenseDetailDto, FinancialAccountDto } from '@maevelle/contracts';
import { useAdminCapability } from '@/components/admin-capabilities';
import { OperationalFeedback } from '@/components/operational-worklist';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AdminPage, PageHeader } from '@/components/ui/page-shell';
import { Skeleton } from '@/components/ui/skeleton';
import { Stats, StatsCard, StatsDescription, StatsTitle, StatsValue } from '@/components/ui/stats';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { fetchApiData } from '@/lib/api';
import { formatFinanceDate, formatMoney, humanizeFinanceCode } from '@/lib/finance/types';

import { CancelExpenseDialog } from './expenses/cancel-expense-dialog';
import { EditExpenseDialog } from './expenses/edit-expense-dialog';
import { ExpenseAdjustmentSheet } from './expenses/expense-adjustment-sheet';
import { PayExpenseDialog } from './expenses/pay-expense-dialog';

export function ExpenseDetail({ expenseId }: { readonly expenseId: string }) {
  const canPay = useAdminCapability('finance.expenses.pay');
  const canCreate = useAdminCapability('finance.expenses.create');
  const canViewAccounts = useAdminCapability('finance.accounts.view');
  const canManageCapital = useAdminCapability('finance.capital.manage');
  const canManageAssets = useAdminCapability('assets.manage');

  const [expense, setExpense] = React.useState<FinanceExpenseDetailDto>();
  const [accounts, setAccounts] = React.useState<readonly FinancialAccountDto[]>([]);
  const [state, setState] = React.useState<'loading' | 'ready' | 'error'>('loading');
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [tone, setTone] = React.useState<'success' | 'danger'>('success');
  const [copied, setCopied] = React.useState(false);

  // Dialog states
  const [payOpen, setPayOpen] = React.useState(false);
  const [adjustOpen, setAdjustOpen] = React.useState(false);
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [editOpen, setEditOpen] = React.useState(false);

  const load = React.useCallback(async () => {
    setState('loading');
    try {
      const [detail, financialAccounts] = await Promise.all([
        fetchApiData<FinanceExpenseDetailDto>(`/admin/finance/expenses/${expenseId}`),
        canViewAccounts
          ? fetchApiData<readonly FinancialAccountDto[]>('/admin/finance/accounts').catch(() => [])
          : Promise.resolve([]),
      ]);
      setExpense(detail);
      setAccounts(financialAccounts);
      setState('ready');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Expense could not be loaded.');
      setTone('danger');
      setState('error');
    }
  }, [canViewAccounts, expenseId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const handleCopyExpenseNumber = () => {
    if (!expense) return;
    void navigator.clipboard.writeText(expense.expense_number);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handlePay = async (payload: {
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
      setPayOpen(false);
      setMessage('Payment recorded. Account balance and ledger updated.');
      setTone('success');
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Expense payment was rejected.');
      setTone('danger');
    } finally {
      setBusy(false);
    }
  };

  const handleAdjust = async (payload: {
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
      setAdjustOpen(false);
      setMessage('Adjustment recorded without altering historical amount.');
      setTone('success');
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Expense adjustment was rejected.');
      setTone('danger');
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async (payload: {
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
      setCancelOpen(false);
      setMessage('Unpaid expense cancelled. Audit record preserved.');
      setTone('success');
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Expense cancellation was rejected.');
      setTone('danger');
    } finally {
      setBusy(false);
    }
  };

  const handleEdit = async (payload: {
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
      setEditOpen(false);
      setMessage('Expense details updated.');
      setTone('success');
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Failed to update expense details.');
      setTone('danger');
    } finally {
      setBusy(false);
    }
  };

  if (state === 'loading' && !expense) {
    return (
      <AdminPage variant="wide">
        <Skeleton className="h-24 rounded-2xl" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
        <div className="grid gap-5 lg:grid-cols-2">
          <Skeleton className="h-64 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      </AdminPage>
    );
  }

  if (!expense) {
    return (
      <AdminPage variant="wide">
        <OperationalFeedback tone="danger">
          {message || 'Expense record was not found.'}
        </OperationalFeedback>
        <div>
          <Button variant="outline" render={<Link href="/finance/expenses" />}>
            <ArrowLeft className="size-4 mr-2" /> Back to expenses
          </Button>
        </div>
      </AdminPage>
    );
  }

  const isOutstanding = Number(expense.outstanding) > 0;
  const isPaid = Number(expense.outstanding) === 0 && expense.status !== 'CANCELLED';
  const effectiveStatus =
    expense.status === 'CANCELLED'
      ? 'CANCELLED'
      : isPaid
        ? 'PAID'
        : Number(expense.paid) > 0
          ? 'PARTIALLY_PAID'
          : 'OUTSTANDING';

  const canCancelCurrent = canCreate && expense.status === 'RECORDED' && Number(expense.paid) === 0;

  const headerActions = (
    <div className="flex flex-wrap items-center gap-2">
      {canCreate && expense.status === 'RECORDED' ? (
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5 h-9"
          onClick={() => setEditOpen(true)}
        >
          <Pencil className="size-3.5" /> Edit Details
        </Button>
      ) : null}

      {canCreate && expense.status === 'RECORDED' ? (
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5 h-9"
          onClick={() => setAdjustOpen(true)}
        >
          <PencilLine className="size-3.5" /> Adjust Amount
        </Button>
      ) : null}

      {canManageAssets &&
      expense.status === 'RECORDED' &&
      (!expense.linkedAssets || expense.linkedAssets.length === 0) ? (
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5 h-9"
          render={
            <Link
              href={`/assets?create=asset&source=EXPENSE&expenseId=${expense.id}&cost=${expense.amount}&currency=${expense.currency_code}&description=${encodeURIComponent(expense.description)}`}
            />
          }
        >
          <BriefcaseBusiness className="size-3.5" /> Register as Asset
        </Button>
      ) : null}

      {canCancelCurrent ? (
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5 h-9 text-destructive hover:text-destructive"
          onClick={() => setCancelOpen(true)}
        >
          <Ban className="size-3.5" /> Cancel Expense
        </Button>
      ) : null}

      {canPay && expense.status === 'RECORDED' && isOutstanding ? (
        <Button size="sm" className="gap-1.5 h-9" onClick={() => setPayOpen(true)}>
          <CreditCard className="size-3.5" /> Pay Expense
        </Button>
      ) : null}

      {canManageCapital && expense.status === 'RECORDED' && isOutstanding ? (
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5 h-9"
          render={<Link href={`/finance/capital?expenseId=${expense.id}`} />}
        >
          <HandCoins className="size-3.5" /> Paid Personally
        </Button>
      ) : null}
    </div>
  );

  return (
    <TooltipProvider delay={200}>
      <AdminPage variant="wide">
        <div className="flex flex-col gap-6">
          <PageHeader
            breadcrumbs={[
              { label: 'Finance', href: '/finance' },
              { label: 'Expenses', href: '/finance/expenses' },
              { label: expense.expense_number, current: true },
            ]}
            eyebrow="Business Expense"
            title={expense.description}
            badge={<StatusBadge status={effectiveStatus} />}
            description={`${expense.category_name} · Recorded on ${formatFinanceDate(expense.expense_date)}`}
            actions={headerActions}
          />

          {message ? <OperationalFeedback tone={tone}>{message}</OperationalFeedback> : null}

          {/* Quick Copy Badge & Details Banner */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-card p-3 shadow-2xs">
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">Expense Identifier:</span>
              <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                {expense.expense_number}
              </span>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      onClick={handleCopyExpenseNumber}
                      className="inline-flex size-6 items-center justify-center rounded-md hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                      aria-label="Copy expense number"
                    >
                      {copied ? (
                        <Check className="size-3 text-success" />
                      ) : (
                        <Copy className="size-3" />
                      )}
                    </button>
                  }
                />
                <TooltipContent>{copied ? 'Copied!' : 'Copy expense ID'}</TooltipContent>
              </Tooltip>
            </div>

            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span>
                Payee:{' '}
                <strong className="text-foreground">{expense.payee_name || 'Not recorded'}</strong>
              </span>
              <span>·</span>
              <span>
                Reference:{' '}
                <strong className="font-mono text-foreground">
                  {expense.external_reference || 'None'}
                </strong>
              </span>
            </div>
          </div>

          {/* 4 Financial Figures using Stats Component */}
          <Stats className="grid-cols-2 lg:grid-cols-4">
            <StatsCard>
              <StatsTitle>Original Amount</StatsTitle>
              <StatsValue>{formatMoney(expense.amount, expense.currency_code)}</StatsValue>
              <StatsDescription className="text-xs text-muted-foreground">
                Obligation recorded on {formatFinanceDate(expense.expense_date)}
              </StatsDescription>
            </StatsCard>

            <StatsCard>
              <StatsTitle className="text-success">Paid to Date</StatsTitle>
              <StatsValue className="text-success">
                {formatMoney(expense.paid, expense.currency_code)}
              </StatsValue>
              <StatsDescription className="text-xs text-muted-foreground">
                {expense.payments.length} disbursement{expense.payments.length !== 1 ? 's' : ''}{' '}
                recorded
              </StatsDescription>
            </StatsCard>

            <StatsCard>
              <StatsTitle>Adjustments</StatsTitle>
              <StatsValue>{formatMoney(expense.adjustments, expense.currency_code)}</StatsValue>
              <StatsDescription className="text-xs text-muted-foreground">
                {expense.adjustmentHistory.length} adjustment
                {expense.adjustmentHistory.length !== 1 ? 's' : ''} recorded
              </StatsDescription>
            </StatsCard>

            <StatsCard className={isOutstanding ? 'bg-warning/5' : undefined}>
              <StatsTitle className={isOutstanding ? 'text-warning' : undefined}>
                Remaining Outstanding
              </StatsTitle>
              <StatsValue className={isOutstanding ? 'text-warning' : undefined}>
                {formatMoney(expense.outstanding, expense.currency_code)}
              </StatsValue>
              <StatsDescription className="text-xs text-muted-foreground">
                {isOutstanding ? 'Payable balance due' : 'Fully settled'}
              </StatsDescription>
            </StatsCard>
          </Stats>

          {/* 2-Column Grid: Context & Payments */}
          <div className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
            {/* Expense Context */}
            <Card className="border-border bg-card shadow-2xs">
              <CardHeader className="pb-3 border-b border-border/60">
                <CardTitle className="text-base font-semibold">Expense Information</CardTitle>
                <CardDescription>
                  Merchant-facing context, classification, and related operations.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 pt-4 text-sm sm:grid-cols-2">
                <div>
                  <span className="text-xs text-muted-foreground">Category</span>
                  <p className="mt-0.5 font-medium text-foreground">
                    {expense.category_name} · {humanizeFinanceCode(expense.category_classification)}
                  </p>
                </div>

                <div>
                  <span className="text-xs text-muted-foreground">Payee / Vendor</span>
                  <p className="mt-0.5 font-medium text-foreground">
                    {expense.payee_name ?? 'Not recorded'}
                  </p>
                </div>

                <div>
                  <span className="text-xs text-muted-foreground">Invoice / Receipt Ref</span>
                  <p className="mt-0.5 font-mono text-foreground font-medium">
                    {expense.external_reference ?? 'Not recorded'}
                  </p>
                </div>

                <div>
                  <span className="text-xs text-muted-foreground">Creation Timestamp</span>
                  <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                    {formatFinanceDate(expense.created_at, true)}
                  </p>
                </div>

                {expense.source_domain === 'procurement.purchase' && expense.source_id ? (
                  <div className="sm:col-span-2 rounded-lg border border-primary/20 bg-primary/5 p-3">
                    <span className="text-xs font-semibold text-primary">Connected Purchase</span>
                    <Link
                      className="mt-1 flex items-center gap-1.5 font-medium text-primary hover:underline text-sm"
                      href={`/purchases/${expense.source_id}`}
                    >
                      <span className="font-mono tabular-nums">
                        {expense.source_reference ?? 'Purchase'}
                      </span>
                      {expense.source_counterparty ? ` · ${expense.source_counterparty}` : ''}
                      <ExternalLink className="size-3.5" />
                    </Link>
                  </div>
                ) : null}

                {expense.notes ? (
                  <div className="sm:col-span-2">
                    <span className="text-xs text-muted-foreground">Notes</span>
                    <p className="mt-0.5 text-xs text-foreground bg-muted/40 p-2.5 rounded-lg whitespace-pre-wrap">
                      {expense.notes}
                    </p>
                  </div>
                ) : null}

                {expense.linkedAssets && expense.linkedAssets.length > 0 ? (
                  <div className="sm:col-span-2 rounded-lg border border-primary/20 bg-primary/5 p-3">
                    <span className="text-xs font-semibold text-primary">
                      Connected Business Asset
                    </span>
                    <div className="mt-2 space-y-1.5">
                      {expense.linkedAssets.map((asset) => (
                        <div key={asset.id} className="flex items-center justify-between text-sm">
                          <Link
                            href={`/assets/${asset.id}`}
                            className="flex items-center gap-1.5 font-medium text-primary hover:underline"
                          >
                            <BriefcaseBusiness className="size-3.5" />
                            <span className="font-mono tabular-nums">{asset.assetCode}</span> ·{' '}
                            <span>{asset.name}</span>
                            <ExternalLink className="size-3" />
                          </Link>
                          <span className="text-xs text-muted-foreground">
                            {asset.linkType === 'ACQUISITION'
                              ? 'Acquired property'
                              : 'Maintenance expense'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </CardContent>
            </Card>

            {/* Payment History */}
            <Card className="border-border bg-card shadow-2xs">
              <CardHeader className="pb-3 border-b border-border/60">
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-base font-semibold">Payment History</CardTitle>
                    <CardDescription>
                      Settled disbursements from business accounts or owner capital.
                    </CardDescription>
                  </div>
                  {canPay && isOutstanding ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1 text-xs"
                      onClick={() => setPayOpen(true)}
                    >
                      <CreditCard className="size-3.5" /> Record Payment
                    </Button>
                  ) : null}
                </div>
              </CardHeader>
              <CardContent className="grid gap-2.5 pt-4">
                {expense.payments.length ? (
                  expense.payments.map((payment) => (
                    <div
                      key={payment.id}
                      className="rounded-xl border border-border bg-card p-3 text-xs space-y-1"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          {payment.accountId && payment.accountName ? (
                            <Link
                              className="font-semibold text-primary hover:underline text-sm"
                              href={`/finance/accounts/${payment.accountId}`}
                            >
                              {payment.accountName}
                            </Link>
                          ) : (
                            <Link
                              className="font-semibold text-primary hover:underline text-sm"
                              href={
                                payment.contributorId
                                  ? `/finance/capital?contributorId=${payment.contributorId}`
                                  : '/finance/capital'
                              }
                            >
                              {payment.paymentSource === 'REVERSAL'
                                ? `Reversal · ${payment.contributorName ?? 'capital contributor'}`
                                : `Paid personally · ${payment.contributorName ?? 'capital contributor'}`}
                            </Link>
                          )}
                          <span className="block font-mono text-[11px] text-muted-foreground mt-0.5">
                            Txn #{payment.transactionNumber} ·{' '}
                            {formatFinanceDate(payment.paidAt, true)}
                          </span>
                        </div>
                        <strong className="font-mono tabular-nums text-sm font-semibold text-foreground">
                          {formatMoney(payment.amount, expense.currency_code)}
                        </strong>
                      </div>
                      {payment.reference ? (
                        <p className="text-[11px] font-mono text-muted-foreground pt-1 border-t border-border/40">
                          Ref: {payment.reference}
                        </p>
                      ) : null}
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-muted-foreground py-4 text-center">
                    No payment has been disbursed yet.
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          {/* 2-Column Grid: Adjustments & Activity Audit */}
          <div className="grid gap-5 lg:grid-cols-2">
            {/* Adjustments */}
            <Card className="border-border bg-card shadow-2xs">
              <CardHeader className="pb-3 border-b border-border/60">
                <CardTitle className="text-base font-semibold">Traceable Adjustments</CardTitle>
                <CardDescription>
                  Vendor credits, discounts, or corrections without rewriting history.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-2 pt-4">
                {expense.adjustmentHistory.length ? (
                  expense.adjustmentHistory.map((adj) => (
                    <div
                      key={adj.id}
                      className="flex items-start justify-between gap-2 rounded-xl border border-border p-3 text-xs"
                    >
                      <div>
                        <strong className="block font-semibold text-foreground">
                          {humanizeFinanceCode(adj.type)}
                        </strong>
                        <p className="text-muted-foreground mt-0.5">{adj.reason}</p>
                        <span className="block font-mono text-[10px] text-muted-foreground/80 mt-1">
                          {formatFinanceDate(adj.createdAt, true)}
                        </span>
                      </div>
                      <strong className="font-mono tabular-nums text-xs font-semibold">
                        {formatMoney(adj.amount, expense.currency_code)}
                      </strong>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-muted-foreground py-4 text-center">
                    No adjustments recorded.
                  </p>
                )}
              </CardContent>
            </Card>

            {/* Lifecycle Activity */}
            <Card className="border-border bg-card shadow-2xs">
              <CardHeader className="pb-3 border-b border-border/60">
                <CardTitle className="flex items-center gap-2 text-base font-semibold">
                  <ReceiptText className="size-4 text-primary" /> Audit Trail
                </CardTitle>
                <CardDescription>
                  Immutable lifecycle events recorded in system audit log.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-2 pt-4">
                {expense.activity.map((event) => (
                  <div
                    key={event.id}
                    className="rounded-xl border border-border p-3 text-xs space-y-0.5"
                  >
                    <div className="flex items-center justify-between">
                      <strong className="font-semibold text-foreground">
                        {humanizeFinanceCode(event.action.replace('finance.expense.', ''))}
                      </strong>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {formatFinanceDate(event.occurredAt, true)}
                      </span>
                    </div>
                    {event.reason ? (
                      <p className="text-muted-foreground pt-0.5">{event.reason}</p>
                    ) : null}
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Dialogs */}
        <PayExpenseDialog
          open={payOpen}
          expense={expense}
          accounts={accounts}
          busy={busy}
          onOpenChange={setPayOpen}
          onPay={handlePay}
        />

        <ExpenseAdjustmentSheet
          open={adjustOpen}
          expense={expense}
          busy={busy}
          onOpenChange={setAdjustOpen}
          onAdjust={handleAdjust}
        />

        <CancelExpenseDialog
          open={cancelOpen}
          expense={expense}
          busy={busy}
          onOpenChange={setCancelOpen}
          onCancel={handleCancel}
        />

        <EditExpenseDialog
          open={editOpen}
          expense={expense}
          busy={busy}
          onOpenChange={setEditOpen}
          onSave={handleEdit}
        />
      </AdminPage>
    </TooltipProvider>
  );
}
