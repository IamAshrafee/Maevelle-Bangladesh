'use client';

import Link from 'next/link';
import { useState } from 'react';

import type { InventoryValuationDetailDto, PostedInventoryValuationDto } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { useAdminCapability } from '@/components/admin-capabilities';
import { InventoryConditionBadge } from '@/components/inventory/inventory-page-ui';
import {
  AdminPage,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  PagePanel,
  PageSection,
} from '@/components/ui/page-shell';
import { formatSupplyDate, formatSupplyNumber } from '@/lib/supply/api';
import { useValuationRead } from './use-valuation-read';
import { ValuationHelp } from './valuation-help';
import { ValuationCorrectionForm } from './valuation-correction-form';
import { HistoricalPostDialog } from './historical-post-dialog';
import { HistoricalReviewDialog } from './historical-review-dialog';
import { ValuationPostForm } from './valuation-post-form';
import {
  RetryValuationVerification,
  useUnconfirmedValuationPost,
  ValuationPostRecovery,
} from './valuation-post-recovery';

export function ValuationPosition({
  positionId,
  queueQuery,
}: {
  positionId: string;
  queueQuery: string;
}) {
  const canViewInventory = useAdminCapability('inventory.view');
  const canPost = useAdminCapability('costing.valuation.post');
  const canCorrect = useAdminCapability('costing.valuation.correct');
  const canReviewHistory = useAdminCapability('costing.valuation.review');
  const canPostReviewedCost = useAdminCapability('costing.valuation.review.post');
  const [posted, setPosted] = useState<PostedInventoryValuationDto>();
  const [abandoned, setAbandoned] = useState(false);
  const recovery = useUnconfirmedValuationPost(positionId);
  const { result, retry } = useValuationRead<InventoryValuationDetailDto>(
    `/admin/costing/valuation-queue/${encodeURIComponent(positionId)}`,
  );
  const detail = result?.data;
  const position = detail?.position;
  const eligibleSources =
    detail?.sources.filter((source) => Number(source.tracedOnHandQuantity) > 0) ?? [];

  function confirmPosting(record: PostedInventoryValuationDto) {
    recovery.remember(null);
    setAbandoned(false);
    setPosted(record);
    retry();
  }

  return (
    <AdminPage variant="standard">
      <PageHeader
        title="Stock valuation evidence"
        actions={<ValuationHelp page="position" />}
        {...(position ? { description: position.productTitle } : {})}
        breadcrumbs={[
          {
            label:
              new URLSearchParams(queueQuery).get('historical') === 'true'
                ? 'Valuation history and review'
                : 'Needs valuation',
            href: `/costing/needs-valuation${queueQuery ? `?${queueQuery}` : ''}`,
          },
          { label: 'Stock valuation evidence', current: true },
        ]}
      />
      {posted && (
        <p role="status" className="rounded-lg border border-border bg-card p-4 text-sm">
          Valuation posted for{' '}
          <span className="font-mono tabular-nums">{formatSupplyNumber(posted.quantity)}</span>{' '}
          units.{' '}
          {posted.verificationStatus === 'SUCCEEDED'
            ? 'Integrity verification is complete.'
            : 'See valuation history for the verification status.'}
        </p>
      )}
      {abandoned && (
        <p role="status" className="rounded-lg border border-border bg-card p-4 text-sm">
          The posting attempt is closed. You can start a new review.
        </p>
      )}
      {canPost && recovery.idempotencyKey && (
        <ValuationPostRecovery
          positionId={positionId}
          requestKey={recovery.idempotencyKey}
          onPosted={confirmPosting}
          onAbandoned={() => {
            recovery.remember(null);
            setPosted(undefined);
            setAbandoned(true);
            retry();
          }}
        />
      )}
      {!result && <LoadingState message="Loading valuation evidence…" />}
      {result?.error && (
        <ErrorState title="Valuation evidence unavailable" message={result.error} onRetry={retry} />
      )}
      {detail && position && (
        <>
          <PagePanel className="space-y-4 p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {canViewInventory ? (
                <Link
                  className="font-mono text-primary tabular-nums underline"
                  href={`/inventory/stock/${position.inventoryItemId}`}
                >
                  {position.sku}
                </Link>
              ) : (
                <span className="font-mono tabular-nums">{position.sku}</span>
              )}
              <span>{position.locationName}</span>
              <InventoryConditionBadge condition={position.condition} />
            </div>
            <dl className="grid gap-3 min-[400px]:grid-cols-3">
              {[
                { label: 'On hand', value: position.onHandQuantity },
                { label: 'Valued', value: position.valuedQuantity },
                { label: 'Unvalued', value: position.unvaluedQuantity },
              ].map(({ label, value }) => (
                <div key={label}>
                  <dt className="text-sm text-muted-foreground">{label}</dt>
                  <dd className="font-mono text-lg tabular-nums">{formatSupplyNumber(value)}</dd>
                </div>
              ))}
            </dl>
            {Number(position.excessValuedQuantity) > 0 && (
              <p className="text-sm text-destructive" role="alert">
                Cost layer quantity exceeds on-hand stock by{' '}
                <span className="font-mono tabular-nums">
                  {formatSupplyNumber(position.excessValuedQuantity)}
                </span>
                .
              </p>
            )}
          </PagePanel>
          {canPost && eligibleSources.length > 0 && Number(position.unvaluedQuantity) > 0 && (
            <ValuationPostForm
              positionId={positionId}
              sources={eligibleSources}
              onPosted={confirmPosting}
              onPosting={(key) => {
                setAbandoned(false);
                recovery.remember(key);
              }}
              unconfirmed={recovery.idempotencyKey !== null}
            />
          )}
          {detail.postings.length > 0 && (
            <PageSection
              title="Valuation history"
              actions={
                <Button type="button" variant="outline" onClick={retry}>
                  Refresh status
                </Button>
              }
            >
              <PagePanel>
                <ul className="divide-y divide-border">
                  {detail.postings.map((record) => (
                    <li
                      key={record.id}
                      className="flex flex-wrap justify-between gap-2 p-4 text-sm"
                    >
                      <div className="min-w-0 break-words">
                        <p>{record.evidenceReference}</p>
                        <p className="font-mono text-xs text-muted-foreground tabular-nums">
                          {formatSupplyDate(record.postedAt)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono tabular-nums">
                          {formatSupplyNumber(record.quantity)} units · {record.totalCost}{' '}
                          {record.currency}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {record.verificationStatus === 'SUCCEEDED'
                            ? 'Integrity check complete'
                            : ['QUEUED', 'RUNNING'].includes(record.verificationStatus)
                              ? 'Verification pending'
                              : 'Verification needs attention'}
                        </p>
                      </div>
                      {canPost &&
                        ['FAILED', 'INTERRUPTED', 'PARTIAL'].includes(
                          record.verificationStatus,
                        ) && (
                          <RetryValuationVerification valuationId={record.id} onQueued={retry} />
                        )}
                      {canCorrect && record.correctionEligible && (
                        <div className="w-full">
                          <ValuationCorrectionForm record={record} onCorrected={retry} />
                        </div>
                      )}
                      {canCorrect &&
                        !record.correctionEligible &&
                        !detail.historicalReviews.some(
                          (review) => review.valuationId === record.id && review.status === 'OPEN',
                        ) && (
                          <div className="w-full">
                            <HistoricalReviewDialog
                              action={{ positionId, valuationId: record.id }}
                              onSaved={retry}
                            />
                          </div>
                        )}
                      {(record.corrections?.length ?? 0) > 0 && (
                        <ul className="w-full divide-y divide-border border-t border-border">
                          {record.corrections?.map((correction) => (
                            <li className="py-2" key={correction.id}>
                              <p>
                                Corrected to{' '}
                                <span className="font-mono tabular-nums">
                                  {correction.correctedTotal} {correction.currency}
                                </span>
                              </p>
                              <p className="text-muted-foreground">
                                {correction.reason} · {correction.evidenceReference}
                              </p>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              </PagePanel>
            </PageSection>
          )}
          {(detail.historicalSources.length > 0 || detail.historicalReviews.length > 0) && (
            <PageSection
              title="Historical cost and Finance review"
              description="Review costs across remaining stock, transfers, sales, and losses. Finance can post the reviewed effects against the original evidence."
            >
              <PagePanel>
                <ul className="divide-y divide-border">
                  {detail.historicalSources.map((source) => (
                    <li
                      key={source.sourceId}
                      className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm"
                    >
                      <div>
                        <p>
                          <span className="font-mono tabular-nums">
                            {formatSupplyNumber(source.soldQuantity)}
                          </span>{' '}
                          sold ·{' '}
                          <span className="font-mono tabular-nums">
                            {formatSupplyNumber(source.writtenOffQuantity)}
                          </span>{' '}
                          written off
                        </p>
                        <p className="font-mono text-xs tabular-nums">
                          {source.pendingSourceQuantity} units in the unresolved source
                        </p>
                        <p className="break-all font-mono text-xs text-muted-foreground tabular-nums">
                          {source.transactionId}
                        </p>
                      </div>
                      {canPost &&
                        !detail.historicalReviews.some(
                          (review) =>
                            review.sourceId === source.sourceId &&
                            (review.status === 'OPEN' || !!review.postingId),
                        ) && (
                          <HistoricalReviewDialog
                            action={{ positionId, sourceId: source.sourceId }}
                            onSaved={retry}
                          />
                        )}
                    </li>
                  ))}
                  {detail.historicalReviews.map((review) => (
                    <li
                      key={review.id}
                      className="flex flex-wrap items-start justify-between gap-3 p-4 text-sm"
                    >
                      <div className="min-w-0 break-words">
                        <p className="font-medium">
                          {review.status === 'OPEN'
                            ? 'Awaiting Finance review'
                            : review.status === 'DISMISSED'
                              ? 'Dismissed'
                              : review.postingId
                                ? 'Posted in Maevelle'
                                : 'External accounting entry recorded'}
                        </p>
                        <p>
                          {review.evidenceReference} ·{' '}
                          <span className="font-mono tabular-nums">
                            {review.proposedTotal} {review.currency}
                          </span>
                        </p>
                        <p className="text-muted-foreground">{review.reason}</p>
                        {'soldQuantity' in review.evidenceSnapshot ? (
                          <p className="text-muted-foreground">
                            At submission,{' '}
                            <span className="font-mono tabular-nums">
                              {formatSupplyNumber(review.evidenceSnapshot.soldQuantity)}
                            </span>{' '}
                            sold and{' '}
                            <span className="font-mono tabular-nums">
                              {formatSupplyNumber(review.evidenceSnapshot.writtenOffQuantity)}
                            </span>{' '}
                            written off.
                          </p>
                        ) : (
                          <p className="text-muted-foreground">
                            Original valuation covered{' '}
                            <span className="font-mono tabular-nums">
                              {formatSupplyNumber(review.evidenceSnapshot.originalQuantity)}
                            </span>{' '}
                            units.
                          </p>
                        )}
                        {review.accountingReference && (
                          <p className="text-muted-foreground">
                            {review.accountingReference} · {review.accountingPeriod}
                          </p>
                        )}
                        {review.decisionNote && (
                          <p className="text-muted-foreground">{review.decisionNote}</p>
                        )}
                      </div>
                      {canCorrect &&
                        review.postingId &&
                        review.sourceId &&
                        !detail.historicalReviews.some(
                          (other) =>
                            other.historicalPostingId === review.postingId &&
                            other.status === 'OPEN',
                        ) && (
                          <HistoricalReviewDialog
                            action={{ positionId, historicalPostingId: review.postingId }}
                            onSaved={retry}
                          />
                        )}
                      {canReviewHistory && review.status === 'OPEN' && (
                        <div className="flex flex-wrap gap-2">
                          {canPostReviewedCost && (
                            <HistoricalPostDialog
                              reviewId={review.id}
                              zeroValue={!/[1-9]/.test(review.proposedTotal)}
                              onSaved={retry}
                            />
                          )}
                          <HistoricalReviewDialog
                            action={{ reviewId: review.id }}
                            onSaved={retry}
                          />
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </PagePanel>
            </PageSection>
          )}
          <PageSection
            title="Pending cost sources"
            description="Review original additions and how much traced stock remains at this warehouse and condition."
          >
            <PagePanel className="flex flex-wrap gap-x-6 gap-y-2 p-4 text-sm">
              <span>
                <strong className="font-mono tabular-nums">
                  {formatSupplyNumber(detail.tracedPendingQuantity)}
                </strong>{' '}
                traced to an addition
              </span>
              {Number(detail.unattributedPendingQuantity) > 0 && (
                <span>
                  <strong className="font-mono tabular-nums">
                    {formatSupplyNumber(detail.unattributedPendingQuantity)}
                  </strong>{' '}
                  need source investigation
                </span>
              )}
            </PagePanel>
            {detail.sources.length === 0 ? (
              <EmptyState
                title={
                  Number(detail.tracedPendingQuantity) > 0
                    ? 'Source details are outside your location access'
                    : 'No unvalued additions recorded here'
                }
                description={
                  canViewInventory
                    ? 'Open the inventory item to review receipts, transfers, and other stock movements.'
                    : 'Ask someone with Inventory access to review the stock movements.'
                }
              />
            ) : (
              <PagePanel>
                <ul className="divide-y divide-border">
                  {detail.sources.map((source) => (
                    <li className="flex flex-wrap justify-between gap-2 px-4 py-3" key={source.id}>
                      <div className="text-sm">
                        <p className="font-medium first-letter:uppercase">
                          {source.reasonCode.toLowerCase().replaceAll('_', ' ')}
                        </p>
                        <p className="font-mono text-xs text-muted-foreground tabular-nums">
                          {source.transactionNumber ?? source.transactionId}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {source.originalLocationName}
                        </p>
                      </div>
                      <div className="text-sm sm:text-right">
                        <p>
                          <span className="font-mono tabular-nums">
                            {formatSupplyNumber(source.originalQuantity)}
                          </span>{' '}
                          originally added
                        </p>
                        {source.tracedOnHandQuantity !== null && (
                          <p>
                            <span className="font-mono tabular-nums">
                              {formatSupplyNumber(source.tracedOnHandQuantity)}
                            </span>{' '}
                            traced here
                          </p>
                        )}
                        <p className="font-mono text-xs text-muted-foreground tabular-nums">
                          {formatSupplyDate(source.occurredAt)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
                {detail.sourceCount > detail.sources.length && (
                  <p className="border-t border-border px-4 py-3 text-sm text-muted-foreground">
                    Showing the latest{' '}
                    <span className="font-mono tabular-nums">{detail.sources.length}</span> of{' '}
                    <span className="font-mono tabular-nums">{detail.sourceCount}</span> additions.
                  </p>
                )}
              </PagePanel>
            )}
          </PageSection>
        </>
      )}
    </AdminPage>
  );
}
