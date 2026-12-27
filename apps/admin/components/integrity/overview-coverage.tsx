import { Button } from '@/components/ui/button';
import { ErrorState, PagePanel, PageSection } from '@/components/ui/page-shell';
import { StatusBadge } from '@/components/status-badge';
import type { IntegrityCheckCoverageDto } from '@/lib/integrity/types';

const coverageLabels = {
  FAILED: { label: 'Failed', tone: 'danger' },
  INTERRUPTED: { label: 'Interrupted', tone: 'warning' },
  OUTDATED: { label: 'Older check version', tone: 'warning' },
  STALE: { label: 'Stale', tone: 'warning' },
  NOT_RUN: { label: 'Not run', tone: 'neutral' },
  CURRENT: { label: 'Current', tone: 'success' },
} as const;

const dateTime = new Intl.DateTimeFormat('en-BD', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Dhaka',
});

export function IntegrityOverviewCoverage({
  checks,
  onOpenCatalog,
}: {
  checks: readonly IntegrityCheckCoverageDto[] | undefined;
  onOpenCatalog: () => void;
}) {
  const statuses = Object.keys(coverageLabels) as IntegrityCheckCoverageDto['status'][];
  const sorted = statuses.flatMap(
    (status) => checks?.filter((check) => check.status === status) ?? [],
  );
  const current = sorted.filter((check) => check.status === 'CURRENT').length;

  return (
    <PageSection
      title="Check coverage"
      description="Last successful checks are shown in Bangladesh time."
      actions={
        <Button variant="outline" onClick={onOpenCatalog}>
          Checks Catalog
        </Button>
      }
    >
      {checks ? (
        <PagePanel className="space-y-3 p-4">
          <p className="text-sm text-muted-foreground">
            <strong className="inline-block min-w-[7ch] font-mono tabular-nums text-foreground">
              {current} of {checks.length}
            </strong>{' '}
            checks current
          </p>
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {sorted.map((check) => {
              const { label, tone } = coverageLabels[check.status];
              return (
                <li
                  key={check.checkId}
                  className="min-w-0 space-y-1 rounded-lg border border-border px-3 py-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
                    <h3 className="min-w-0 text-sm font-medium">{check.name}</h3>
                    <StatusBadge status={label} tone={tone} />
                  </div>
                  <p className="text-xs text-muted-foreground">{check.module}</p>
                  {check.lastSuccessfulAt ? (
                    <p className="text-xs text-muted-foreground">
                      Last success{' '}
                      <time className="font-mono tabular-nums" dateTime={check.lastSuccessfulAt}>
                        {dateTime.format(new Date(check.lastSuccessfulAt))}
                      </time>
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">No successful run recorded</p>
                  )}
                </li>
              );
            })}
          </ul>
        </PagePanel>
      ) : (
        <ErrorState title="Check coverage unavailable" />
      )}
    </PageSection>
  );
}
