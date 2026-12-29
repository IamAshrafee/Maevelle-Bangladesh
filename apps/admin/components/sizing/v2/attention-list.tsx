'use client';

import { AlertTriangle, ArrowRight, CheckCircle2 } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { SizingAttentionItemV2Dto } from '@maevelle/contracts/sizing';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  AdminPage,
  EmptyState,
  ErrorState,
  PageHeader,
  PagePanel,
} from '@/components/ui/page-shell';
import { RefreshButton } from '@/components/ui/refresh-button';
import { CardSkeletonStack } from '@/components/ui/table-skeleton';
import { SizingHowToButton } from './sizing-help';
import { fetchSizingAttentionV2 } from '@/lib/sizing/v2-api';

export function SizingAttentionV2() {
  const [items, setItems] = useState<readonly SizingAttentionItemV2Dto[]>([]);
  const [totalPages, setTotalPages] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await fetchSizingAttentionV2({ page, pageSize: 25 });
      setItems(result.items);
      setTotalPages(result.pagination.totalPages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load sizing attention list.');
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    void load();
  }, [load]);

  const blockingCount = items.filter((item) => item.severity === 'BLOCKING').length;
  const warningCount = items.filter((item) => item.severity === 'WARNING').length;

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Sizing & Fit"
        title="Needs Attention"
        description="Actionable sizing issues only — products in categories that expect a guide, unmatched sizes, ambiguous matches, and unpublished draft edits."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SizingHowToButton />
            <RefreshButton loading={loading} onRefresh={() => void load()} tooltip="Refresh attention list" />
          </div>
        }
      />

      {error ? (
        <ErrorState title="Could not load attention items" message={error} onRetry={() => void load()} />
      ) : null}

      {loading && items.length === 0 ? (
        <CardSkeletonStack count={4} />
      ) : !loading && items.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title="Everything looks good"
          description="No missing guides, unmatched sizes, or pending draft changes need attention."
        />
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {blockingCount > 0 ? (
              <Badge variant="secondary" className="bg-destructive/15 font-mono tabular-nums text-destructive">
                {blockingCount} blocking
              </Badge>
            ) : null}
            {warningCount > 0 ? (
              <Badge variant="secondary" className="bg-warning/15 font-mono tabular-nums text-warning">
                {warningCount} warning{warningCount === 1 ? '' : 's'}
              </Badge>
            ) : null}
          </div>
          {items.map((item) => (
            <PagePanel key={item.id} className="p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    className={`mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg ${
                      item.severity === 'BLOCKING'
                        ? 'bg-destructive/10 text-destructive'
                        : 'bg-warning/10 text-warning'
                    }`}
                  >
                    <AlertTriangle className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold text-foreground">{item.resourceLabel}</h2>
                      <Badge
                        variant="secondary"
                        className={
                          item.severity === 'BLOCKING'
                            ? 'bg-destructive/15 text-destructive text-[10px]'
                            : 'bg-warning/15 text-warning text-[10px]'
                        }
                      >
                        {item.code.replaceAll('_', ' ')}
                      </Badge>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">{item.message}</p>
                  </div>
                </div>
                <Button variant="outline" size="sm" render={<Link href={item.actionHref} />}>
                  {item.actionLabel} <ArrowRight className="size-3.5" />
                </Button>
              </div>
            </PagePanel>
          ))}

          {totalPages > 1 ? (
            <div className="flex items-center justify-between border-t border-border pt-4 text-xs text-muted-foreground">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <span className="font-mono tabular-nums">
                Page {page} of {totalPages}
              </span>
              <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </AdminPage>
  );
}
