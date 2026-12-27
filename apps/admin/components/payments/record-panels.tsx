'use client';

import { useState, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { PaymentRecordControls } from './payment-record-controls';
import Link from 'next/link';
import type {
  PaginatedResultDto,
  PaymentDto,
  RefundDto,
  PendingCodCollectionDto,
  PendingCodCollectionPageDto,
  PaymentMethodDto,
} from '@maevelle/contracts';
import { EmptyState } from '@/components/ui/page-shell';
import { Button } from '@/components/ui/button';
import { PaymentMoney, PaymentNotice, PaymentQueryState, PaymentField } from './payment-ui';
import { usePaymentQuery, usePaymentPermission } from './use-payment-query';
import { PaymentsTable, RefundsTable } from './payment-record-tables';
import { CodCollectionQueue } from './payment-queue-tables';
import { FinancePostingDialog, type PaymentPostingTarget } from './finance-posting-dialog';
import { PaymentCommand } from './payment-command';

export function PaymentRecords({ kind }: { kind: 'payments' | 'refunds' }) {
  const view = usePaymentPermission(kind === 'payments' ? 'payments.view' : 'refunds.view');
  const canRecordCash = usePaymentPermission('finance.cash.record_manual');
  const canViewAccounts = usePaymentPermission('finance.accounts.view');
  const canPostFinance = canRecordCash && canViewAccounts;
  const params = useSearchParams();

  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState(params.get('q') ?? '');
  const [query, setQuery] = useState(params.get('q') ?? '');
  const [status, setStatus] = useState(params.get('status') ?? 'ALL');
  const [method, setMethod] = useState(params.get('method') ?? 'ALL');
  const [posting, setPosting] = useState(params.get('posting') ?? 'ALL');
  const [from, setFrom] = useState(params.get('from') ?? '');
  const [to, setTo] = useState(params.get('to') ?? '');

  // Command dialog targets
  const [postingTarget, setPostingTarget] = useState<PaymentPostingTarget | null>(null);

  const methods = usePaymentQuery<readonly PaymentMethodDto[]>(
    view && kind === 'payments' ? '/admin/payments/methods' : null,
  );

  const search = new URLSearchParams({ page: String(page), pageSize: '25', q: query, posting });
  const linkedFilters =
    kind === 'refunds' ? ['refundId', 'orderId', 'customerId'] : ['orderId', 'customerId'];
  for (const key of linkedFilters) {
    const value = params.get(key);
    if (value) search.set(key, value);
  }
  const scope = linkedFilters.find((key) => search.has(key));
  if (kind === 'refunds' && status !== 'ALL') search.set('status', status);
  if (kind === 'payments' && method !== 'ALL') search.set('method', method);
  if (/^\d{4}-\d{2}-\d{2}$/.test(from))
    search.set('from', new Date(`${from}T00:00:00+06:00`).toISOString());
  if (/^\d{4}-\d{2}-\d{2}$/.test(to))
    search.set('to', new Date(`${to}T23:59:59.999+06:00`).toISOString());

  const q = usePaymentQuery<PaginatedResultDto<PaymentDto | RefundDto>>(
    view ? `/admin/${kind}?${search}` : null,
  );

  useEffect(() => {
    if (q.data && !q.data.items.length && page > 1)
      setPage(Math.max(1, q.data.pagination.totalPages));
  }, [q.data, page]);

  if (!view)
    return (
      <PaymentNotice>
        {kind === 'payments' ? 'Payment' : 'Refund'} viewing permission is required.
      </PaymentNotice>
    );

  return (
    <div className="grid gap-4">
      {scope ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-muted-foreground">
            {scope === 'customerId'
              ? 'Filtered to this customer'
              : scope === 'orderId'
                ? 'Filtered to this order'
                : 'Filtered to the linked refund'}
          </p>
          <Button
            variant="link"
            size="sm"
            nativeButton={false}
            render={<Link href={`/payments?tab=${kind}`} />}
          >
            Clear linked filter
          </Button>
        </div>
      ) : null}
      <PaymentRecordControls
        kind={kind}
        methods={methods.data ?? []}
        query={filter}
        method={method}
        refundStatus={status}
        posting={posting}
        from={from}
        to={to}
        loading={q.loading}
        pagination={q.data?.pagination ?? { page, pageSize: 25, totalItems: 0, totalPages: 1 }}
        onQueryChange={setFilter}
        onMethodChange={(value) => {
          setMethod(value);
          setPage(1);
        }}
        onRefundStatusChange={(value) => {
          setStatus(value);
          setPage(1);
        }}
        onPostingChange={(value) => {
          setPosting(value);
          setPage(1);
        }}
        onFromChange={(value) => {
          setFrom(value);
          setPage(1);
        }}
        onToChange={(value) => {
          setTo(value);
          setPage(1);
        }}
        onApply={(e) => {
          e.preventDefault();
          setQuery(filter);
          setPage(1);
          q.refresh();
        }}
        onReset={() => {
          setFilter('');
          setQuery('');
          setStatus('ALL');
          setMethod('ALL');
          setPosting('ALL');
          setFrom('');
          setTo('');
          setPage(1);
        }}
        onPageChange={setPage}
      />

      <PaymentQueryState query={q}>
        {q.data?.items.length ? (
          kind === 'payments' ? (
            <PaymentsTable
              payments={q.data.items as PaymentDto[]}
              canPostFinance={canPostFinance}
              onRefresh={q.refresh}
              onPost={(payment) => setPostingTarget({ kind: 'payment', item: payment })}
            />
          ) : (
            <RefundsTable
              refunds={q.data.items as RefundDto[]}
              canPostFinance={canPostFinance}
              onRefresh={q.refresh}
              onPost={(refund) => setPostingTarget({ kind: 'refund', item: refund })}
            />
          )
        ) : (
          <EmptyState
            title={
              kind === 'payments' ? 'No payments match this view' : 'No customer refunds match'
            }
            description={
              scope ||
              query ||
              status !== 'ALL' ||
              method !== 'ALL' ||
              posting !== 'ALL' ||
              from ||
              to
                ? 'Try a different search query or clear the active filters to see all records.'
                : kind === 'payments'
                  ? 'All customer payments (verified bKash/Nagad receipts, card payments, and delivered COD collections) will appear here in the master ledger.'
                  : 'Customer refunds created for returned merchandise or cancelled orders will appear here for payout tracking and completion.'
            }
          />
        )}
      </PaymentQueryState>

      {postingTarget && (
        <FinancePostingDialog
          target={postingTarget}
          onClose={() => setPostingTarget(null)}
          onRefresh={q.refresh}
        />
      )}
    </div>
  );
}

export function CodOperations() {
  const allowed = usePaymentPermission('payments.verify');
  const [selected, select] = useState<PendingCodCollectionDto>();
  const [page, setPage] = useState(1);
  const q = usePaymentQuery<PendingCodCollectionPageDto>(
    allowed ? `/admin/payments/cod-collections/queue?page=${page}` : null,
  );

  useEffect(() => {
    if (q.data && !q.data.items.length && page > 1) setPage(page - 1);
  }, [q.data, page]);

  if (!allowed)
    return (
      <PaymentNotice>
        Actual COD collection recording requires payments verification permission.
      </PaymentNotice>
    );

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Delivered cash on delivery parcels awaiting confirmed courier handoff.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={q.refresh}>
            Refresh collections
          </Button>
          <Button variant="outline" size="sm" render={<Link href="/finance/cod-settlements" />}>
            Courier settlements in Finance
          </Button>
        </div>
      </div>
      <PaymentQueryState query={q}>
        {q.data ? (
          <>
            <CodCollectionQueue collections={q.data.items} busy={false} onCollect={select} />
            {(page > 1 || q.data.hasNext) && (
              <nav
                aria-label="COD collection pages"
                className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3"
              >
                <span className="text-sm font-mono tabular-nums text-muted-foreground">
                  Page {q.data.page}
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage(page - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!q.data.hasNext}
                    onClick={() => setPage(page + 1)}
                  >
                    Next
                  </Button>
                </div>
              </nav>
            )}
          </>
        ) : null}
      </PaymentQueryState>
      {selected ? (
        <PaymentCommand
          title="Record actual courier COD collection"
          path="/admin/payments/cod-collections"
          consequence="Record only cash actually collected for this delivery. Collection does not establish merchant settlement."
          onClose={() => select(undefined)}
          onSuccess={() => {
            select(undefined);
            q.refresh();
          }}
          build={(f) => ({
            deliveryId: selected.deliveryId,
            amount: String(f.get('amount')),
            externalReference: String(f.get('externalReference')),
            note: String(f.get('note')),
          })}
        >
          <PaymentMoney
            label="Order outstanding"
            value={selected.outstandingAmount}
            currency={selected.currency}
          />
          <PaymentField
            label={`Actual collected amount (${selected.currency})`}
            name="amount"
            defaultValue={selected.expectedAmount}
            pattern="[0-9]{1,16}(\.[0-9]{1,4})?"
          />
          <PaymentField
            label="Courier collection reference"
            name="externalReference"
            defaultValue={selected.trackingReference ?? ''}
            maxLength={128}
          />
          <PaymentField label="Collection note" name="note" type="textarea" required={false} />
        </PaymentCommand>
      ) : null}
    </div>
  );
}
