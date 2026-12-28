'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ExternalLink, Landmark, Mail, Phone, RefreshCw, Truck, User } from 'lucide-react';
import type { PaymentDetailDto } from '@maevelle/contracts';
import { AdminPage, PageHeader } from '@/components/ui/page-shell';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { StatusBadge } from '@/components/status-badge';
import { formatFinanceDate, formatMoney, humanizeFinanceCode } from '@/lib/finance/types';
import { usePaymentQuery, usePaymentPermission } from './use-payment-query';
import { CopyButton, PaymentMoney, PaymentNotice, PaymentQueryState } from './payment-ui';
import { ReceiptReconciliation } from './receipt-workspace';
import { CashSettlementPanel } from './cash-settlement-panel';
import { PaymentGuide } from './payment-guide';
import { FinancePostingDialog, type PaymentPostingTarget } from './finance-posting-dialog';
import { CreateRefundAction, RefundOperations } from './refund-operations';

export function PaymentDetail({ paymentId }: { readonly paymentId: string }) {
  const allowed = usePaymentPermission('payments.view');
  const canViewCustomer = usePaymentPermission('customers.view');
  const canRecordCash = usePaymentPermission('finance.cash.record_manual');
  const canViewAccounts = usePaymentPermission('finance.accounts.view');
  const canPostFinance = canRecordCash && canViewAccounts;

  const [postingTarget, setPostingTarget] = useState<PaymentPostingTarget | null>(null);

  const q = usePaymentQuery<PaymentDetailDto>(
    allowed ? `/admin/payments/${encodeURIComponent(paymentId)}` : null,
  );

  if (!allowed)
    return (
      <AdminPage>
        <PaymentNotice tone="warning">Payment viewing permission is required.</PaymentNotice>
      </AdminPage>
    );

  const p = q.data;

  return (
    <AdminPage>
      <PageHeader
        breadcrumbs={[
          { label: 'Customer payments', href: '/payments?tab=payments' },
          { label: p ? (p.displayReference ?? p.paymentNumber) : 'Payment details', current: true },
        ]}
        eyebrow="Payment Record"
        title={p ? (p.displayReference ?? p.paymentNumber) : 'Payment details'}
        badge={
          p ? (
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="font-semibold text-xs">
                {humanizeFinanceCode(p.method)}
              </Badge>
              <StatusBadge status={p.status} />
            </div>
          ) : null
        }
        description="Comprehensive audit of funds received, order balance, treasury ledger posting, and customer refund history."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {p && <CreateRefundAction payment={p} onRefresh={q.refresh} />}
            {p && (
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                render={<Link href={`/orders/${p.orderId}`} />}
              >
                View Order
                <ExternalLink className="size-3.5" />
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={q.refresh}>
              <RefreshCw className="size-3.5" />
              Refresh
            </Button>
            <PaymentGuide
              title="Payment Record Audit"
              description="Complete transaction audit trail of money collected for an order, including independent receipt verification, Finance treasury postings, and customer return refunds."
              steps={[
                'Audit Gross Received vs. Net Retained funds after completed customer refunds.',
                'Inspect the verified receipt evidence, external provider TxID, and verification timestamp.',
                'Verify that the transaction has posted to the appropriate authorized Treasury account in Finance.',
                'Use the Request Refund action to disburse funds back to the customer for returned merchandise.',
              ]}
              tips={[
                'Receipt-backed manual payments (bKash/Nagad) post atomically to Finance upon operator verification.',
                'Refunds cannot exceed the net retained balance on the original payment.',
              ]}
              relatedLinks={[
                ...(p?.orderId
                  ? [{ label: 'View Linked Order', href: `/orders/${p.orderId}` }]
                  : []),
                { label: 'Treasury Accounts', href: '/finance/accounts' },
                { label: 'Courier COD Settlements', href: '/finance/cod-settlements' },
              ]}
            />
          </div>
        }
      />

      <PaymentQueryState query={q}>
        {p ? (
          <div className="grid gap-6">
            {/* 4-Metric KPI Strip */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Card className="border-border bg-card shadow-2xs">
                <CardContent className="p-4 space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    Originally Received
                  </span>
                  <PaymentMoney value={p.amount} currency={p.currency} size="xl" />
                  <span className="block text-[11px] text-muted-foreground font-mono tabular-nums">
                    Gross collected funds
                  </span>
                </CardContent>
              </Card>

              <Card className="border-border bg-card shadow-2xs">
                <CardContent className="p-4 space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    Net Retained Funds
                  </span>
                  <PaymentMoney
                    value={p.net}
                    currency={p.currency}
                    size="xl"
                    className="text-emerald-600 dark:text-emerald-400 font-bold"
                  />
                  <span className="block text-[11px] text-muted-foreground font-mono tabular-nums">
                    Collected less refunds
                  </span>
                </CardContent>
              </Card>

              <Card className="border-border bg-card shadow-2xs">
                <CardContent className="p-4 space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    Completed Refunds
                  </span>
                  <PaymentMoney
                    value={p.refunded}
                    currency={p.currency}
                    size="xl"
                    className={Number(p.refunded) > 0 ? 'text-destructive font-bold' : ''}
                  />
                  <span className="block text-[11px] text-muted-foreground font-mono tabular-nums">
                    {p.refunds.length} refund requests
                  </span>
                </CardContent>
              </Card>

              <Card className="border-border bg-card shadow-2xs">
                <CardContent className="p-4 space-y-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    Order Balance Due
                  </span>
                  <PaymentMoney
                    value={p.order.outstanding}
                    currency={p.currency}
                    size="xl"
                    className={
                      Number(p.order.outstanding) > 0
                        ? 'text-rose-600 dark:text-rose-400 font-bold'
                        : 'text-emerald-600 dark:text-emerald-400 font-bold'
                    }
                  />
                  <span className="block text-[11px] text-muted-foreground font-mono tabular-nums">
                    Total: {formatMoney(p.order.total, p.order.currency)}
                  </span>
                </CardContent>
              </Card>
            </div>

            {/* Main Details Grid: 2 Columns */}
            <div className="grid gap-6 lg:grid-cols-2">
              {/* Card 1: Payment & Customer Provenance */}
              <Card className="border-border bg-card shadow-2xs">
                <CardContent className="grid gap-4 p-5">
                  <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground border-b border-border/70 pb-2.5">
                    Transaction & Order Information
                  </h3>

                  <div className="grid grid-cols-2 gap-3 text-xs sm:text-sm">
                    <div>
                      <span className="block text-xs text-muted-foreground">Payment Number</span>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className="font-mono font-bold text-foreground">
                          {p.displayReference ?? p.paymentNumber}
                        </span>
                        <CopyButton
                          value={p.displayReference ?? p.paymentNumber}
                          label="Payment Number"
                        />
                      </div>
                    </div>

                    <div>
                      <span className="block text-xs text-muted-foreground">Originating Order</span>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <Link
                          href={`/orders/${p.orderId}`}
                          className="font-mono font-bold text-primary hover:underline"
                        >
                          {p.orderNumber}
                        </Link>
                        <CopyButton value={p.orderNumber} label="Order Number" />
                      </div>
                    </div>

                    <div>
                      <span className="block text-xs text-muted-foreground">
                        Transaction Reference
                      </span>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        {p.externalReference ? (
                          <>
                            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs font-semibold text-foreground">
                              {p.externalReference}
                            </code>
                            <CopyButton value={p.externalReference} label="Reference" />
                          </>
                        ) : (
                          <span className="text-muted-foreground italic">None recorded</span>
                        )}
                      </div>
                    </div>

                    <div>
                      <span className="block text-xs text-muted-foreground">
                        Confirmed Timestamp
                      </span>
                      <span className="block font-mono text-xs text-foreground mt-0.5 tabular-nums">
                        {formatFinanceDate(p.confirmedAt, true)}
                      </span>
                    </div>
                  </div>

                  {/* Customer Information */}
                  {p.customer && (
                    <div className="rounded-lg border bg-muted/20 p-3 text-xs space-y-2 mt-1">
                      <div className="flex items-center gap-2 font-semibold text-foreground">
                        <User className="size-3.5 text-muted-foreground" />
                        <span className="min-w-0 break-words">
                          Order customer: {p.customer.name}
                        </span>
                        {p.customer.id && canViewCustomer ? (
                          <Link
                            href={`/customers/${p.customer.id}`}
                            className="text-primary hover:underline"
                          >
                            View profile
                          </Link>
                        ) : null}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-muted-foreground">
                        {p.customer.phone && (
                          <div className="flex items-center gap-1.5">
                            <Phone className="size-3" />
                            <a
                              href={`tel:${p.customer.phone}`}
                              className="font-mono text-foreground hover:text-primary hover:underline"
                            >
                              {p.customer.phone}
                            </a>
                            <CopyButton value={p.customer.phone} label="Phone" />
                          </div>
                        )}
                        {p.customer.email && (
                          <div className="flex items-center gap-1.5">
                            <Mail className="size-3" />
                            <a
                              href={`mailto:${p.customer.email}`}
                              className="text-foreground hover:text-primary hover:underline truncate"
                            >
                              {p.customer.email}
                            </a>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Collection Source Details */}
                  {p.source && (
                    <div className="rounded-lg border bg-muted/20 p-3 text-xs space-y-1.5">
                      <span className="font-semibold text-foreground">
                        {p.source.type === 'COD_COLLECTION'
                          ? 'Courier Delivery Collection'
                          : 'Manual Claim Submission'}
                      </span>
                      {p.source.type === 'COD_COLLECTION' ? (
                        <div className="grid grid-cols-2 gap-2 text-muted-foreground">
                          <div>
                            Delivery:{' '}
                            <strong className="text-foreground font-mono">
                              {p.source.deliveryNumber}
                            </strong>
                          </div>
                          <div>
                            Courier:{' '}
                            <strong className="text-foreground">
                              {p.source.carrierName ?? 'Manual'}
                            </strong>
                          </div>
                          {p.source.trackingReference && (
                            <div className="col-span-2 flex items-center gap-1.5">
                              <span>Tracking:</span>
                              <code className="font-mono text-foreground">
                                {p.source.trackingReference}
                              </code>
                              <CopyButton value={p.source.trackingReference} label="Tracking" />
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="text-muted-foreground">
                          Submission ID:{' '}
                          <code className="font-mono text-foreground">{p.source.id}</code>
                        </div>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Card 2: Financial Ledger & Treasury Posting */}
              <Card className="border-border bg-card shadow-2xs">
                <CardContent className="grid gap-4 p-5">
                  <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground border-b border-border/70 pb-2.5">
                    Treasury & Financial Ledger Status
                  </h3>

                  {p.financePosting ? (
                    <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/50 dark:border-emerald-900/60 dark:bg-emerald-950/20 p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Landmark className="size-4 text-emerald-600 dark:text-emerald-400" />
                          <span className="font-semibold text-emerald-900 dark:text-emerald-300">
                            Posted to Treasury Account
                          </span>
                        </div>
                        <StatusBadge status="POSTED" />
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-muted-foreground pt-1">
                        <div>
                          Account:{' '}
                          <strong className="text-foreground">
                            {canViewAccounts ? (
                              <Link
                                href={`/finance/accounts/${p.financePosting.accountId}`}
                                className="text-primary hover:underline"
                              >
                                {p.financePosting.accountName}
                              </Link>
                            ) : (
                              p.financePosting.accountName
                            )}
                          </strong>
                        </div>
                        <div>
                          Transaction:{' '}
                          <code className="font-mono text-foreground">
                            {p.financePosting.transactionNumber}
                          </code>
                        </div>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        This receipt has a treasury account entry.
                      </p>
                    </div>
                  ) : p.method === 'COD' ? (
                    <div className="rounded-lg border border-amber-200/80 bg-amber-50/50 dark:border-amber-900/60 dark:bg-amber-950/20 p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Truck className="size-4 text-amber-600 dark:text-amber-400" />
                          <span className="font-semibold text-amber-900 dark:text-amber-300">
                            Courier Holding (COD)
                          </span>
                        </div>
                        <StatusBadge status="PENDING" />
                      </div>
                      <p className="text-muted-foreground leading-relaxed">
                        Cash collected by courier upon delivery. Track courier batch remittances in{' '}
                        <Link
                          href="/finance/cod-settlements"
                          className="font-medium text-primary hover:underline"
                        >
                          Finance COD settlements →
                        </Link>
                      </p>
                      {canPostFinance && p.status === 'CONFIRMED' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setPostingTarget({ kind: 'payment', item: p })}
                        >
                          Record courier holding posting
                        </Button>
                      ) : null}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-border bg-muted/30 p-4 space-y-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-foreground">
                          Not Posted to Financial Ledger
                        </span>
                        <StatusBadge status="NOT_POSTED" />
                      </div>
                      <p className="text-muted-foreground">
                        This legacy or manual record has not been posted into an active treasury
                        cash/bank account.
                      </p>
                      {canPostFinance && p.status === 'CONFIRMED' && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 gap-1.5 text-xs font-semibold"
                          onClick={() => setPostingTarget({ kind: 'payment', item: p })}
                        >
                          <Landmark className="size-3.5" />
                          Record Treasury Posting
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Reconciliation / COD Settlement Section */}
            {p.method === 'COD' ? (
              <CashSettlementPanel orderId={p.orderId} />
            ) : (
              <ReceiptReconciliation payment={p} refresh={q.refresh} />
            )}

            {/* Refund History Table */}
            <Card className="border-border bg-card shadow-2xs">
              <CardContent className="grid gap-4 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-3">
                  <div>
                    <h3 className="text-base font-semibold text-foreground">Refund Obligations</h3>
                    <p className="text-xs text-muted-foreground">
                      Customer refund requests and payout tracking for this payment.
                    </p>
                  </div>
                </div>

                {p.refunds.length > 0 ? (
                  <>
                    {/* Mobile Cards (< 768px) */}
                    <div className="grid gap-3 md:hidden">
                      {p.refunds.map((refund) => (
                        <div
                          key={refund.id}
                          className="rounded-lg border bg-muted/20 p-3.5 text-xs space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="space-y-0.5">
                              <span className="font-mono font-bold text-foreground">
                                {refund.displayReference ?? refund.refundNumber}
                              </span>
                              <span className="block text-[11px] text-muted-foreground">
                                {humanizeFinanceCode(refund.reasonCode)}
                              </span>
                            </div>
                            <StatusBadge status={refund.status} />
                          </div>

                          <div className="flex items-baseline justify-between rounded-md bg-rose-50/50 dark:bg-rose-950/20 px-2.5 py-1.5 border border-rose-200/60 dark:border-rose-900/40">
                            <span className="text-[11px] text-muted-foreground">
                              Refund amount:
                            </span>
                            <span className="font-mono text-xs font-bold tabular-nums text-destructive">
                              -{formatMoney(refund.amount, refund.currency)}
                            </span>
                          </div>

                          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                            <span>Requested:</span>
                            <time dateTime={refund.requestedAt}>
                              {formatFinanceDate(refund.requestedAt, true)}
                            </time>
                          </div>

                          <RefundOperations refund={refund} onRefresh={q.refresh} />
                          {refund.status === 'COMPLETED' &&
                          !refund.financePosting &&
                          canPostFinance ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setPostingTarget({ kind: 'refund', item: refund })}
                            >
                              Record account
                            </Button>
                          ) : null}
                        </div>
                      ))}
                    </div>

                    {/* Desktop Table (>= 768px) */}
                    <div className="hidden md:block">
                      <Table density="compact">
                        <TableHeader>
                          <TableRow>
                            <TableHead className="w-[140px]">Refund</TableHead>
                            <TableHead className="text-right">Amount</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead>Reason</TableHead>
                            <TableHead>Reference</TableHead>
                            <TableHead>Funding account</TableHead>
                            <TableHead>Requested</TableHead>
                            <TableHead className="text-right">Action</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {p.refunds.map((refund) => (
                            <TableRow key={refund.id}>
                              <TableCell>
                                <div className="flex items-center gap-1 font-mono font-semibold text-foreground text-xs">
                                  <span>{refund.displayReference ?? refund.refundNumber}</span>
                                  <CopyButton
                                    value={refund.displayReference ?? refund.refundNumber}
                                    label="Refund Number"
                                  />
                                </div>
                              </TableCell>
                              <TableCell className="text-right font-mono font-semibold tabular-nums text-destructive">
                                -{formatMoney(refund.amount, refund.currency)}
                              </TableCell>
                              <TableCell>
                                <StatusBadge status={refund.status} />
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground">
                                {humanizeFinanceCode(refund.reasonCode)}
                              </TableCell>
                              <TableCell>
                                {refund.externalReference ? (
                                  <div className="flex items-center gap-1">
                                    <code className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-mono">
                                      {refund.externalReference}
                                    </code>
                                    <CopyButton
                                      value={refund.externalReference}
                                      label="Reference"
                                    />
                                  </div>
                                ) : (
                                  <span className="text-xs text-muted-foreground italic">
                                    Pending
                                  </span>
                                )}
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground">
                                {refund.financePosting ? (
                                  <span className="font-medium text-foreground">
                                    {refund.financePosting.accountName}
                                  </span>
                                ) : (
                                  <span>—</span>
                                )}
                              </TableCell>
                              <TableCell className="text-xs text-muted-foreground font-mono tabular-nums">
                                <time dateTime={refund.requestedAt}>
                                  {formatFinanceDate(refund.requestedAt)}
                                </time>
                              </TableCell>
                              <TableCell className="text-right">
                                <RefundOperations refund={refund} onRefresh={q.refresh} />
                                {refund.status === 'COMPLETED' &&
                                !refund.financePosting &&
                                canPostFinance ? (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-8 gap-1.5 text-xs font-medium"
                                    onClick={() =>
                                      setPostingTarget({ kind: 'refund', item: refund })
                                    }
                                  >
                                    <Landmark className="size-3.5" />
                                    Record account
                                  </Button>
                                ) : (
                                  <span className="text-xs text-muted-foreground">—</span>
                                )}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    No refund obligations or payouts recorded for this payment.
                  </p>
                )}
              </CardContent>
            </Card>

            {postingTarget && (
              <FinancePostingDialog
                target={postingTarget}
                onClose={() => setPostingTarget(null)}
                onRefresh={q.refresh}
              />
            )}
          </div>
        ) : null}
      </PaymentQueryState>
    </AdminPage>
  );
}
