'use client';

import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/status-badge';
import { EmptyState, ErrorState, PagePanel, PageSection } from '@/components/ui/page-shell';
import { IntegrityOverviewCoverage } from './overview-coverage';
import { IntegrityOverviewStatus } from './overview-status';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  canPreviewIntegrityRepair,
  resolveEntityLink,
  type IntegrityTab,
  type IntegrityOverviewDto,
  type IntegrityFindingListItemDto,
} from '@/lib/integrity/types';

interface OverviewTabProps {
  overview: IntegrityOverviewDto | null;
  loading: boolean;
  unavailable?: boolean;
  onRefresh: () => void;
  onSelectTab: (tab: IntegrityTab, filterParams?: Record<string, string>) => void;
  onOpenFinding: (finding: IntegrityFindingListItemDto) => void;
  onStartRepair?: (finding: IntegrityFindingListItemDto) => void;
  canRepair?: boolean;
}

export function OverviewTab({
  overview,
  loading,
  unavailable = false,
  onRefresh,
  onSelectTab,
  onOpenFinding,
  onStartRepair,
  canRepair = false,
}: OverviewTabProps) {
  if (loading && !overview) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-3 text-muted-foreground">
        <RefreshCw className="size-6 animate-spin text-primary" />
        <p className="text-sm font-medium">Assessing platform integrity condition...</p>
      </div>
    );
  }

  if (!overview) {
    return (
      <PagePanel className="p-8 text-center space-y-4 border-border bg-card">
        <ShieldAlert className="size-10 text-muted-foreground mx-auto" />
        <h3 className="text-lg font-semibold text-foreground">Integrity overview unavailable</h3>
        <p className="text-sm text-muted-foreground max-w-md mx-auto">
          Unable to retrieve the system integrity assessment. Please refresh or verify API
          connectivity.
        </p>
        <Button variant="outline" onClick={onRefresh} className="cursor-pointer">
          <RefreshCw className="size-4 mr-2" />
          Retry assessment
        </Button>
      </PagePanel>
    );
  }

  const { recentFindings, findingsCounts, modules, latestRun, queueHealth, checkCoverage } =
    overview;

  return (
    <div className="space-y-6">
      {unavailable ? (
        <ErrorState
          title="Could not refresh the overview"
          message="Showing the last loaded results."
          onRetry={onRefresh}
        />
      ) : null}
      <IntegrityOverviewStatus
        findingsCounts={findingsCounts}
        queueHealth={queueHealth}
        latestRun={latestRun}
        onViewFindings={() => onSelectTab('findings', { status: 'ACTIVE' })}
        onViewScans={() => onSelectTab('scans')}
      />

      {/* 3. Action Required / Recent Findings Section */}
      <PageSection
        title="Needs Attention"
        description="Active findings prioritized by severity. Operators can investigate evidence or trigger direct projection recovery."
        actions={
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onSelectTab('findings', { status: 'ACTIVE' })}
            className="text-xs font-semibold text-primary cursor-pointer"
          >
            View all open ({findingsCounts.totalOpen})
            <ArrowRight className="size-3.5 ml-1" />
          </Button>
        }
      >
        {recentFindings.length === 0 ? (
          <EmptyState
            title="No open findings requiring attention"
            description="No open findings are recorded. Review check coverage and freshness before assuming a domain has been assessed."
            icon={CheckCircle2}
            className="p-8 border border-border bg-card"
          />
        ) : (
          <div>
            {/* Desktop / Tablet Table View */}
            <div className="hidden sm:block overflow-hidden rounded-xl border border-border bg-card">
              <Table density="compact" stickyHeader>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="w-24 text-xs font-semibold">Severity</TableHead>
                    <TableHead className="text-xs font-semibold">Finding / Rule</TableHead>
                    <TableHead className="w-28 text-xs font-semibold">Module</TableHead>
                    <TableHead className="text-xs font-semibold">Affected Entity</TableHead>
                    <TableHead className="w-24 text-xs font-semibold text-center">
                      Occurrences
                    </TableHead>
                    <TableHead className="w-28 text-xs font-semibold text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recentFindings.map((finding) => {
                    const entity = resolveEntityLink(finding.entity_type, finding.entity_id, {
                      code: finding.code,
                    });
                    return (
                      <TableRow
                        key={finding.id}
                        className="hover:bg-muted/30 cursor-pointer transition-colors duration-150"
                        onClick={() => onOpenFinding(finding)}
                      >
                        <TableCell>
                          <StatusBadge status={finding.severity} />
                        </TableCell>
                        <TableCell className="max-w-md">
                          <div className="space-y-0.5">
                            <span className="text-xs font-semibold text-foreground line-clamp-1">
                              {finding.summary}
                            </span>
                            <span className="text-2xs font-mono text-muted-foreground block">
                              {finding.code}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <span className="text-xs font-mono px-2 py-0.5 rounded bg-muted text-muted-foreground">
                            {finding.domain}
                          </span>
                        </TableCell>
                        <TableCell>
                          {entity ? (
                            entity.href ? (
                              <Link
                                href={entity.href}
                                onClick={(e) => e.stopPropagation()}
                                className="text-xs text-primary hover:underline flex items-center gap-1 font-mono"
                              >
                                {entity.label}
                                <ExternalLink className="size-2.5 opacity-70" />
                              </Link>
                            ) : (
                              <span className="text-xs text-muted-foreground font-mono">
                                {entity.label}
                              </span>
                            )
                          ) : (
                            <span className="text-xs text-muted-foreground italic">
                              None specified
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-center font-mono text-xs tabular-nums">
                          {finding.occurrence_count > 1 ? (
                            <span className="px-1.5 py-0.5 rounded-full bg-warning/15 text-warning font-semibold">
                              {finding.occurrence_count}×
                            </span>
                          ) : (
                            <span className="text-muted-foreground">1×</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1.5">
                            {canRepair && canPreviewIntegrityRepair(finding) && onStartRepair && (
                              <Button
                                size="xs"
                                variant="default"
                                className="cursor-pointer"
                                onClick={() => onStartRepair(finding)}
                              >
                                <Wrench className="size-3 mr-1" />
                                Preview rebuild
                              </Button>
                            )}
                            <Button
                              variant="outline"
                              size="xs"
                              className="cursor-pointer"
                              onClick={() => onOpenFinding(finding)}
                            >
                              Investigate
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* Mobile Touch-Optimized Cards View (< 640px) */}
            <div className="sm:hidden space-y-2.5">
              {recentFindings.map((finding) => {
                const entity = resolveEntityLink(finding.entity_type, finding.entity_id, {
                  code: finding.code,
                });
                const isRepairable = finding.repairability === 'REBUILDABLE_PROJECTION';

                return (
                  <div
                    key={finding.id}
                    onClick={() => onOpenFinding(finding)}
                    className="p-4 rounded-xl border border-border bg-card space-y-2.5 hover:border-primary/40 transition-colors duration-150 cursor-pointer active:bg-muted/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <StatusBadge status={finding.severity} />
                        <span className="text-2xs font-mono px-2 py-0.5 rounded bg-muted text-muted-foreground">
                          {finding.domain}
                        </span>
                      </div>
                      {finding.occurrence_count > 1 && (
                        <span className="text-2xs font-mono font-semibold px-1.5 py-0.5 rounded-full bg-warning/15 text-warning">
                          {finding.occurrence_count}× seen
                        </span>
                      )}
                    </div>

                    <div>
                      <h4 className="text-sm font-semibold text-foreground leading-snug">
                        {finding.summary}
                      </h4>
                      <p className="text-2xs font-mono text-muted-foreground mt-0.5">
                        Code: {finding.code}
                      </p>
                    </div>

                    {entity && (
                      <div className="text-xs text-muted-foreground">
                        <span className="font-mono">{entity.label}</span>
                      </div>
                    )}

                    <div
                      className="pt-2 border-t border-border/60 flex items-center justify-between gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {isRepairable ? (
                        <span className="text-2xs px-1.5 py-0.5 rounded bg-primary-subtle text-primary font-medium flex items-center gap-1">
                          <Wrench className="size-2.5" />
                          Repairable
                        </span>
                      ) : (
                        <span className="text-2xs text-muted-foreground">Diagnosis only</span>
                      )}

                      <div className="flex items-center gap-2">
                        {canRepair && canPreviewIntegrityRepair(finding) && onStartRepair && (
                          <Button
                            size="sm"
                            variant="default"
                            className="h-8 text-xs cursor-pointer"
                            onClick={() => onStartRepair(finding)}
                          >
                            <Wrench className="size-3 mr-1" />
                            Preview rebuild
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs cursor-pointer"
                          onClick={() => onOpenFinding(finding)}
                        >
                          Investigate
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </PageSection>

      <IntegrityOverviewCoverage
        checks={checkCoverage}
        onOpenCatalog={() => onSelectTab('checks')}
      />

      <PageSection title="Findings by domain">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {modules.map((module) => (
            <PagePanel
              key={module.module}
              className="flex flex-wrap items-center justify-between gap-2 p-3"
            >
              <div>
                <h3 className="text-sm font-medium">{module.module}</h3>
                <p className="font-mono text-xs tabular-nums text-muted-foreground">
                  {module.openFindingsCount} open · {module.criticalCount} critical
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onSelectTab('findings', { module: module.module, status: 'ACTIVE' })}
              >
                View findings
              </Button>
            </PagePanel>
          ))}
        </div>
      </PageSection>
    </div>
  );
}
