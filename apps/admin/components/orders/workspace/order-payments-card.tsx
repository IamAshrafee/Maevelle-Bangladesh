'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Loader2,
  XCircle,
} from 'lucide-react';

import type { OrderWorkspaceDto, OrderWorkspacePaymentAttempt } from '@maevelle/contracts';

import { CopyReference } from '@/components/copy-reference';
import { StatusBadge } from '@/components/status-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toast';
import { fetchApiData } from '@/lib/api';

import {
  formatOrderDateTime,
  formatOrderMoney,
  paymentMethodLabel,
} from './order-formatters';
import { InfoHint } from './info-hint';

interface OrderPaymentsCardProps {
  readonly order: OrderWorkspaceDto;
  readonly onUpdated: () => void;
  readonly rejectTarget: OrderWorkspacePaymentAttempt | null;
  readonly onRejectTargetChange: (attempt: OrderWorkspacePaymentAttempt | null) => void;
}

const REJECT_REASONS = [
  { code: 'NOT_FOUND', label: 'Transaction not found in account' },
  { code: 'AMOUNT_MISMATCH', label: 'Amount does not match order total' },
  { code: 'DUPLICATE_REFERENCE', label: 'Duplicate transaction reference' },
  { code: 'INVALID_REFERENCE', label: 'Invalid or incomplete TrxID' },
  { code: 'OTHER', label: 'Other reason' },
];

export function OrderPaymentsCard({
  order,
  onUpdated,
  rejectTarget,
  onRejectTargetChange,
}: OrderPaymentsCardProps) {
  const { payments, permissions } = order;
  const [rejectReason, setRejectReason] = useState('NOT_FOUND');
  const [rejectNote, setRejectNote] = useState('');
  const [rejecting, setRejecting] = useState(false);

  const expectedNum = Number(payments.expectedAmount);
  const collectedNum = Number(payments.collectedAmount);
  const progressPct =
    expectedNum > 0 ? Math.min(100, Math.round((collectedNum / expectedNum) * 100)) : 0;

  const pendingAttempts = payments.attempts.filter((a) => a.status === 'PENDING_VERIFICATION');
  const resolvedAttempts = payments.attempts.filter((a) => a.status !== 'PENDING_VERIFICATION');

  async function handleRejectAttempt() {
    if (!rejectTarget) return;
    setRejecting(true);
    try {
      await fetchApiData(
        `/admin/payments/attempts/${encodeURIComponent(rejectTarget.id)}/reject`,
        {
          method: 'POST',
          body: JSON.stringify({
            reasonCode: rejectReason,
            ...(rejectNote.trim() ? { note: rejectNote.trim() } : {}),
          }),
        },
      );
      toast.add({ title: 'Payment claim rejected', type: 'success' });
      onRejectTargetChange(null);
      setRejectNote('');
      onUpdated();
    } catch (caught) {
      toast.add({
        title: 'Could not reject claim',
        description: caught instanceof Error ? caught.message : 'Please try again.',
        type: 'error',
      });
    } finally {
      setRejecting(false);
    }
  }

  return (
    <section
      id="section-payments"
      className="scroll-mt-32 rounded-2xl border border-border bg-card shadow-2xs"
      aria-labelledby="payments-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <CreditCard className="size-4 text-muted-foreground" aria-hidden="true" />
          <h2 id="payments-heading" className="text-base font-semibold text-foreground">
            Payment & Settlement Ledger
          </h2>
          <StatusBadge status={payments.status} />
          <Badge variant="outline" className="font-normal">
            {paymentMethodLabel(payments.method, order.deliveryMethod)}
          </Badge>
        </div>

        <Link
          href="/payments"
          className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
        >
          Open Payments
          <ExternalLink className="size-3" aria-hidden="true" />
        </Link>
      </div>

      <div className="space-y-5 p-5 sm:p-6">
        {/* Progress bar & 4-figure summary */}
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Expected</p>
              <p className="font-mono text-sm font-bold tabular-nums text-foreground">
                {formatOrderMoney(payments.expectedAmount, order.currency)}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Collected</p>
              <p className="font-mono text-sm font-bold tabular-nums text-success">
                {formatOrderMoney(payments.collectedAmount, order.currency)}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Refunded</p>
              <p className="font-mono text-sm font-bold tabular-nums text-foreground">
                {formatOrderMoney(payments.refundedAmount, order.currency)}
              </p>
            </div>
            <div>
              <p className="flex items-center gap-1 text-[11px] uppercase tracking-wider text-muted-foreground">
                Balance Due
                <InfoHint text="Remaining amount to collect (Expected total minus confirmed payments)." />
              </p>
              <p
                className={`font-mono text-sm font-bold tabular-nums ${
                  Number(payments.outstandingAmount) > 0 ? 'text-warning' : 'text-foreground'
                }`}
              >
                {formatOrderMoney(payments.outstandingAmount, order.currency)}
              </p>
            </div>
          </div>

          <div
            className="h-2 w-full overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Payment collection progress"
          >
            <div
              className="h-full rounded-full bg-success transition-[width] duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Cash shortfalls */}
        {payments.cashShortfalls.length > 0 ? (
          <div className="space-y-1.5">
            {payments.cashShortfalls.map((s) => (
              <div
                key={s.id}
                className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs"
              >
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
                <div>
                  <span className="font-semibold text-foreground">
                    Cash shortfall:{' '}
                    <span className="font-mono tabular-nums">
                      {formatOrderMoney(s.amount, order.currency)}
                    </span>
                  </span>
                  <p className="text-muted-foreground">{s.reason}</p>
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {/* Pending Verification Attempts */}
        {pendingAttempts.length > 0 ? (
          <div className="space-y-2.5">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-info">
              <Clock className="size-3.5" aria-hidden="true" />
              Pending Verification ({pendingAttempts.length})
            </h3>
            <ul className="space-y-2.5">
              {pendingAttempts.map((attempt) => (
                <li
                  key={attempt.id}
                  className="flex flex-col gap-3 rounded-xl border border-info/30 bg-info/5 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="border-info/40 text-info">
                        {attempt.paymentMethodName}
                      </Badge>
                      <span className="font-mono text-sm font-bold tabular-nums text-foreground">
                        {formatOrderMoney(attempt.claimedAmount, order.currency)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        TrxID:
                        <CopyReference value={attempt.customerReference} label="transaction ID" />
                      </span>
                      {attempt.payerReference ? (
                        <span className="font-mono tabular-nums">
                          From: {attempt.payerReference}
                        </span>
                      ) : null}
                      <span className="font-mono tabular-nums">
                        {formatOrderDateTime(attempt.submittedAt)}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {permissions.canVerifyPayments ? (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          nativeButton={false}
                          render={<Link href="/payments?tab=queue&subtab=claims" />}
                        >
                          <CheckCircle2 className="mr-1.5 size-3.5" aria-hidden="true" />
                          Verify with Evidence
                        </Button>
                        <InfoHint text="Verifying wallet claims opens Payments → Wallet Claims so independent TrxID statement proof is recorded before confirming funds." />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="text-destructive hover:text-destructive"
                          onClick={() => onRejectTargetChange(attempt)}
                        >
                          <XCircle className="mr-1.5 size-3.5" aria-hidden="true" />
                          Reject
                        </Button>
                      </>
                    ) : (
                      <Badge variant="secondary">Awaiting verifier</Badge>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {/* Confirmed Payments */}
        {payments.confirmedPayments.length > 0 ? (
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Confirmed Payments ({payments.confirmedPayments.length})
            </h3>
            <ul className="divide-y divide-border rounded-xl border border-border">
              {payments.confirmedPayments.map((payment) => (
                <li
                  key={payment.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link
                        href={`/payments/${encodeURIComponent(payment.id)}`}
                        className="font-mono font-semibold text-primary hover:underline"
                      >
                        {payment.displayReference ?? payment.paymentNumber}
                      </Link>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="size-6"
                        aria-label="Copy payment reference"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(
                              payment.displayReference ?? payment.paymentNumber,
                            );
                            toast.add({ title: 'Payment reference copied', type: 'success' });
                          } catch {
                            toast.add({ title: 'Clipboard unavailable', type: 'error' });
                          }
                        }}
                      >
                        <Copy className="size-3" aria-hidden="true" />
                      </Button>
                      <Badge variant="outline">{payment.paymentMethodName}</Badge>
                      <StatusBadge status={payment.status} />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
                      {payment.externalReference ? (
                        <span className="font-mono">Ref: {payment.externalReference}</span>
                      ) : null}
                      <span className="font-mono tabular-nums">
                        {formatOrderDateTime(payment.confirmedAt ?? payment.createdAt)}
                      </span>
                    </div>
                  </div>
                  <span className="font-mono text-sm font-bold tabular-nums text-success">
                    {formatOrderMoney(payment.allocatedAmount, order.currency)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : pendingAttempts.length === 0 ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-dashed border-border px-4 py-3.5 text-xs text-muted-foreground">
            <Banknote className="size-4 shrink-0" aria-hidden="true" />
            <span>
              {payments.method === 'COD'
                ? order.deliveryMethod === 'CUSTOMER_PICKUP'
                  ? 'No advance payment recorded. Collect cash at pickup counter during handover.'
                  : 'Cash on Delivery — payment will be recorded when the courier collects and remits cash.'
                : 'No payment attempts submitted yet for this order.'}
            </span>
          </div>
        ) : null}

        {/* COD Settlements */}
        {payments.codSettlements.length > 0 ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                COD Remittance Settlements
                <InfoHint text="Cash collected by couriers and reconciled into a bank/cash treasury account." />
              </h3>
              <Link
                href="/finance/cod-settlements"
                className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
              >
                Settlements
                <ExternalLink className="size-3" aria-hidden="true" />
              </Link>
            </div>
            <ul className="divide-y divide-border rounded-xl border border-border">
              {payments.codSettlements.map((s) => (
                <li
                  key={`${s.settlementId}-${s.remittanceReference}`}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-medium text-foreground">
                      <span className="font-mono">{s.settlementNumber}</span> · {s.carrierName}
                    </p>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      Remittance: {s.remittanceReference} · {formatOrderDateTime(s.settledAt)}
                    </p>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-foreground">
                    {formatOrderMoney(s.allocatedAmount, order.currency)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {/* Rejected / Past Attempts */}
        {resolvedAttempts.length > 0 ? (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Previous Attempts ({resolvedAttempts.length})
            </h3>
            <ul className="space-y-1.5 text-xs text-muted-foreground">
              {resolvedAttempts.slice(0, 5).map((attempt) => (
                <li
                  key={attempt.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/30 px-3 py-2"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={attempt.status} />
                    <span className="font-mono">{attempt.customerReference}</span>
                    {attempt.rejectionReasonCode ? (
                      <span>· {attempt.rejectionReasonCode.replaceAll('_', ' ')}</span>
                    ) : null}
                  </div>
                  <span className="font-mono tabular-nums">
                    {formatOrderMoney(attempt.claimedAmount, order.currency)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      {/* Reject Claim Dialog */}
      <Dialog
        open={Boolean(rejectTarget)}
        onOpenChange={(open) => {
          if (!open) onRejectTargetChange(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reject Payment Claim</DialogTitle>
            <DialogDescription>
              {rejectTarget
                ? `Reject ${rejectTarget.paymentMethodName} claim ${rejectTarget.customerReference} (${formatOrderMoney(rejectTarget.claimedAmount, order.currency)}).`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="reject-reason-code">Reason</Label>
              <NativeSelect
                id="reject-reason-code"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
              >
                {REJECT_REASONS.map((reason) => (
                  <option key={reason.code} value={reason.code}>
                    {reason.label}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reject-note">Operator note (optional)</Label>
              <Textarea
                id="reject-note"
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
                rows={3}
                placeholder="Explain what did not match in the statement or screenshot..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onRejectTargetChange(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={rejecting}
              onClick={() => void handleRejectAttempt()}
            >
              {rejecting ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : null}
              Reject Claim
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
