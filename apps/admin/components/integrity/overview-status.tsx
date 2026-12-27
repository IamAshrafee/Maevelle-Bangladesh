import { Button } from '@/components/ui/button';
import { PagePanel, PageSection } from '@/components/ui/page-shell';
import { StatusBadge } from '@/components/status-badge';
import type { IntegrityOverviewDto } from '@/lib/integrity/types';

export function IntegrityOverviewStatus({
  findingsCounts,
  queueHealth,
  latestRun,
  onViewFindings,
  onViewScans,
}: Pick<IntegrityOverviewDto, 'findingsCounts' | 'queueHealth' | 'latestRun'> & {
  onViewFindings: () => void;
  onViewScans: () => void;
}) {
  const { critical, totalOpen } = findingsCounts;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <PageSection title="Data health">
        <PagePanel className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="space-y-1">
            {critical > 0 ? (
              <StatusBadge status="Critical findings" tone="danger" />
            ) : totalOpen > 0 ? (
              <StatusBadge status="Open findings" tone="warning" />
            ) : (
              <p className="text-sm font-medium">No open findings recorded</p>
            )}
            <p className="min-w-[18ch] font-mono text-sm tabular-nums text-muted-foreground">
              {critical} critical · {totalOpen} open
            </p>
          </div>
          <Button variant="outline" onClick={onViewFindings}>
            View open findings
          </Button>
        </PagePanel>
      </PageSection>
      <PageSection title="Scan status">
        <PagePanel className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="space-y-1">
            <p className="min-w-[22ch] font-mono text-sm font-medium tabular-nums">
              {queueHealth.runningRuns} running · {queueHealth.queuedRuns} queued
            </p>
            {latestRun ? (
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                <span>Last finished scan</span>
                <StatusBadge status={latestRun.status} />
                <span className="font-mono tabular-nums">
                  {latestRun.checks_completed}/{latestRun.checks_total} checks completed
                </span>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">No finished scans</p>
            )}
          </div>
          <Button variant="outline" onClick={onViewScans}>
            View scan history
          </Button>
        </PagePanel>
      </PageSection>
    </div>
  );
}
