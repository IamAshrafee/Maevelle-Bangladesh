'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { InventoryValuationDetailDto, PostedInventoryValuationDto } from '@maevelle/contracts';
import { useAdminCapability } from '@/components/admin-capabilities';
import { Button } from '@/components/ui/button';
import {
  AdminPage,
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  PagePanel,
} from '@/components/ui/page-shell';
import { formatSupplyNumber } from '@/lib/supply/api';
import { useValuationRead } from './use-valuation-read';
import { ValuationPostForm } from './valuation-post-form';
import { useUnconfirmedValuationPost, ValuationPostRecovery } from './valuation-post-recovery';

function BatchPosition({ positionId }: { positionId: string }) {
  const { result, retry } = useValuationRead<InventoryValuationDetailDto>(
    `/admin/costing/valuation-queue/${positionId}`,
  );
  const recovery = useUnconfirmedValuationPost(positionId);
  const [receipt, setReceipt] = useState<PostedInventoryValuationDto>();
  const detail = result?.data;
  function posted(value: PostedInventoryValuationDto) {
    recovery.remember(null);
    setReceipt(value);
    retry();
  }
  return (
    <>
      {recovery.idempotencyKey && (
        <ValuationPostRecovery
          positionId={positionId}
          requestKey={recovery.idempotencyKey}
          onPosted={posted}
          onAbandoned={() => {
            recovery.remember(null);
            retry();
          }}
        />
      )}
      {!result && <LoadingState message="Loading the selected stock position…" />}
      {result?.error && (
        <ErrorState title="This position is unavailable" message={result.error} onRetry={retry} />
      )}
      {receipt && (
        <PagePanel className="p-4 text-sm" role="status">
          Posted{' '}
          <span className="font-mono tabular-nums">{formatSupplyNumber(receipt.quantity)}</span>{' '}
          units. Verification is queued; select the next position when ready.
        </PagePanel>
      )}
      {detail && (
        <>
          <PagePanel className="grid gap-2 p-4">
            <h2 className="font-semibold">{detail.position.productTitle}</h2>
            <p className="text-sm">
              <span className="font-mono tabular-nums">{detail.position.sku}</span> ·{' '}
              {detail.position.locationName} · {detail.position.condition.toLowerCase()}
            </p>
            <p className="text-sm">
              <span className="font-mono tabular-nums">
                {formatSupplyNumber(detail.position.unvaluedQuantity)}
              </span>{' '}
              units still need valuation here.
            </p>
            <Link
              className="text-sm text-primary underline"
              href={`/costing/needs-valuation/${positionId}`}
            >
              Open evidence, Finance review, and posting history
            </Link>
          </PagePanel>
          {Number(detail.position.unvaluedQuantity) > 0 &&
          detail.sources.some((source) => Number(source.tracedOnHandQuantity) > 0) ? (
            <ValuationPostForm
              positionId={positionId}
              sources={detail.sources.filter((source) => Number(source.tracedOnHandQuantity) > 0)}
              onPosted={posted}
              onPosting={recovery.remember}
              unconfirmed={!!recovery.idempotencyKey}
            />
          ) : (
            <EmptyState
              title={
                Number(detail.position.unvaluedQuantity) > 0
                  ? 'Investigate this source before posting'
                  : 'This position has no remaining on-hand valuation gap'
              }
              description="Use the evidence page for historical stock costs or a correction, or continue to the next selected position."
            />
          )}
        </>
      )}
    </>
  );
}

export function ValuationBatch({
  positions,
  step,
}: {
  positions: readonly string[];
  step: number;
}) {
  const router = useRouter();
  const canPost = useAdminCapability('costing.valuation.post');
  const current = Math.max(0, Math.min(positions.length - 1, step));
  function go(next: number) {
    router.replace(
      `/costing/needs-valuation/batch?${new URLSearchParams({ positions: positions.join(','), step: String(next) })}`,
    );
  }
  return (
    <AdminPage variant="standard">
      <PageHeader
        title="Review selected stock"
        description="Review each source and enter its own evidence and amount. Every position uses the same preview, posting, and recovery controls."
        breadcrumbs={[
          { label: 'Needs valuation', href: '/costing/needs-valuation' },
          { label: 'Review selected stock', current: true },
        ]}
      />
      {!canPost ? (
        <EmptyState title="Posting access is required" />
      ) : positions.length === 0 ? (
        <EmptyState
          title="Select stock positions first"
          description="Return to Needs valuation and select up to 50 positions."
        />
      ) : (
        <>
          <PagePanel className="flex flex-wrap items-center justify-between gap-3 p-4">
            <p className="font-mono text-sm tabular-nums">
              Position {current + 1} of {positions.length}
            </p>
            <nav aria-label="Selected stock positions" className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={current === 0} onClick={() => go(current - 1)}>
                Previous
              </Button>
              {current < positions.length - 1 ? (
                <Button variant="outline" onClick={() => go(current + 1)}>
                  Next position
                </Button>
              ) : (
                <Button render={<Link href="/costing/needs-valuation" />} nativeButton={false}>
                  Return to worklist
                </Button>
              )}
            </nav>
            <p className="w-full text-xs text-muted-foreground">
              You can skip a position that needs investigation. Reloading keeps this selection and
              step; an unconfirmed posting can be recovered before starting another review.
            </p>
          </PagePanel>
          <BatchPosition key={positions[current]} positionId={positions[current]!} />
        </>
      )}
    </AdminPage>
  );
}
