'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { CostingJournalDto } from '@maevelle/contracts';
import { useAdminCapability } from '@/components/admin-capabilities';
import { InventoryPager } from '@/components/inventory/inventory-page-ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import {
  AdminPage,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  PagePanel,
} from '@/components/ui/page-shell';
import { formatSupplyDate, formatSupplyMoney, formatSupplyNumber } from '@/lib/supply/api';
import { RetryCostVerification } from './valuation-post-recovery';
import { useValuationRead } from './use-valuation-read';

const effectLabels = {
  ON_HAND: 'On-hand value',
  IN_TRANSIT: 'In-transit value',
  DISPATCHED: 'Dispatched cost',
  DELIVERED: 'Cost of sales',
  WRITTEN_OFF: 'Loss cost',
};

export function CostingJournal() {
  const [kind, setKind] = useState('POSTINGS');
  const [period, setPeriod] = useState('');
  const [page, setPage] = useState(1);
  const canReview = useAdminCapability('costing.valuation.review');
  const canPost = useAdminCapability('costing.valuation.post');
  const params = new URLSearchParams({ kind, page: String(page) });
  if (period) params.set('reportingPeriod', period);
  const { result, retry } = useValuationRead<CostingJournalDto>(`/admin/costing/journal?${params}`);
  const entries = result?.data;
  return (
    <AdminPage variant="standard">
      <PageHeader
        title="Cost adjustments and inventory losses"
        description="Review posted cost changes, approved reporting months, and physical loss costs. Entries preserve their original source and posting history."
        breadcrumbs={[
          { label: 'Costing', href: '/costing' },
          { label: 'Cost adjustments and losses', current: true },
        ]}
      />
      <PagePanel className="grid gap-3 p-4 sm:grid-cols-2">
        <label className="grid gap-1.5 text-sm">
          Entry type
          <NativeSelect
            value={kind}
            onChange={(event) => {
              setKind(event.target.value);
              setPage(1);
            }}
          >
            <NativeSelectOption value="POSTINGS">Valuations and corrections</NativeSelectOption>
            <NativeSelectOption value="LOSSES">Inventory loss entries</NativeSelectOption>
          </NativeSelect>
        </label>
        <label className="grid gap-1.5 text-sm">
          Reporting month
          <Input
            type="month"
            value={period}
            onChange={(event) => {
              setPeriod(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <p className="text-xs text-muted-foreground sm:col-span-2">
          Historical postings include their loss effects. The loss view shows those entries and
          later physical losses separately; adding both views together would count those loss
          effects twice.
        </p>
        {period && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setPeriod('');
              setPage(1);
            }}
          >
            Show all months
          </Button>
        )}
      </PagePanel>
      {!result && <LoadingState message="Loading cost entries…" />}
      {result?.error && (
        <ErrorState title="Cost entries are unavailable" message={result.error} onRetry={retry} />
      )}
      {entries?.items.length === 0 && (
        <EmptyState
          title="No cost entries on this page"
          description="Try another reporting month or return to the first page."
        />
      )}
      {entries && entries.items.length > 0 && (
        <PagePanel>
          <ul className="divide-y divide-border">
            {entries.items.map((entry) => (
              <li key={entry.id} className="grid gap-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link
                      className="font-mono text-sm text-primary tabular-nums underline"
                      href={`/costing/needs-valuation/${entry.positionId}`}
                    >
                      {entry.sku}
                    </Link>
                    <p className="text-sm">{entry.description}</p>
                    <p className="break-words text-xs text-muted-foreground">{entry.reference}</p>
                  </div>
                  <div className="sm:text-right">
                    <p className="font-mono tabular-nums">
                      {formatSupplyMoney(entry.amount, entry.currency)}
                    </p>
                    <p className="font-mono text-xs text-muted-foreground tabular-nums">
                      Period {entry.period}
                    </p>
                  </div>
                </div>
                {entry.effects.length > 0 && (
                  <dl className="grid gap-2 text-xs sm:grid-cols-2">
                    {entry.effects.map((effect) => (
                      <div
                        key={effect.category}
                        className="flex flex-wrap justify-between gap-2 rounded-md bg-muted p-2"
                      >
                        <dt>
                          {effectLabels[effect.category]} ·{' '}
                          <span className="font-mono tabular-nums">
                            {formatSupplyNumber(effect.quantity)}
                          </span>
                        </dt>
                        <dd className="font-mono tabular-nums">
                          {formatSupplyMoney(effect.amount, entry.currency)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
                <p className="text-xs text-muted-foreground">
                  Recorded{' '}
                  <span className="font-mono tabular-nums">
                    {formatSupplyDate(entry.occurredAt)}
                  </span>
                  {entry.verificationStatus
                    ? ` · Verification ${entry.verificationStatus.toLowerCase()}`
                    : ''}
                </p>
                {(entry.verificationTarget?.kind === 'VALUATION' ? canPost : canReview) &&
                  entry.verificationStatus &&
                  ['FAILED', 'INTERRUPTED', 'PARTIAL'].includes(entry.verificationStatus) && (
                    <RetryCostVerification
                      path={
                        entry.verificationTarget?.kind === 'VALUATION'
                          ? `/admin/costing/existing-valuations/${entry.verificationTarget.id}/retry-verification`
                          : `/admin/costing/historical-postings/${entry.id}/retry-verification`
                      }
                      onQueued={retry}
                    />
                  )}
              </li>
            ))}
          </ul>
        </PagePanel>
      )}
      {entries && entries.totalCount > 0 && (
        <InventoryPager
          page={page}
          hasNext={page * entries.pageSize < entries.totalCount}
          onPageChange={setPage}
        />
      )}
    </AdminPage>
  );
}
