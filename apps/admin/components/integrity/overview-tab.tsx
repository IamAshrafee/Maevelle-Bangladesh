'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Layers,
  Play,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/status-badge';
import { EmptyState, PagePanel, PageSection } from '@/components/ui/page-shell';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  resolveEntityLink,
  type IntegrityTab,
  type IntegrityOverviewDto,
  type IntegrityFindingListItemDto,
} from '@/lib/integrity/types';

interface OverviewTabProps {
  overview: IntegrityOverviewDto | null;
  loading: boolean;
  onRefresh: () => void;
  onSelectTab: (tab: IntegrityTab, filterParams?: Record<string, string>) => void;
  onOpenFinding: (finding: IntegrityFindingListItemDto) => void;
  onStartRepair?: (finding: IntegrityFindingListItemDto) => void;
  onOpenLauncher: () => void;
  canRunChecks: boolean;
  canRepair?: boolean;
}

export function OverviewTab({
  overview,
  loading,
  onRefresh,
  onSelectTab,
  onOpenFinding,
  onStartRepair,
  onOpenLauncher,
  canRunChecks,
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

  const {
    overallStatus,
    latestRun,
    activeRun,
    checksSummary,
    findingsCounts,
    modules,
    recentFindings,
  } = overview;

  // Status configuration mapping using strict semantic tokens
  const statusConfig = {
    HEALTHY_IN_COMPLETED_CHECKS: {
      badgeText: 'Verified Consistent in Completed Checks',
      tone: 'success' as const,
      icon: ShieldCheck,
      headline: 'No discrepancies detected in completed checks',
      description: latestRun
        ? `The last scan evaluated ${latestRun.checks_completed} checks across ${latestRun.records_inspected} records with zero findings.`
        : 'All completed checks have passed without recorded discrepancies.',
      containerClass: 'border-success/30 bg-success/10 text-success-foreground dark:bg-success/15',
      iconBoxClass: 'bg-background/90 text-success shadow-2xs',
    },
    CRITICAL_ISSUES_DETECTED: {
      badgeText: 'Critical Inconsistencies Detected',
      tone: 'danger' as const,
      icon: ShieldAlert,
      headline: `${findingsCounts.critical} critical ${findingsCounts.critical === 1 ? 'issue requires' : 'issues require'} immediate attention`,
      description:
        'Authoritative business invariants have reported discrepancies affecting financial, commerce, or transactional integrity.',
      containerClass:
        'border-destructive/30 bg-destructive/10 text-destructive-foreground dark:bg-destructive/15',
      iconBoxClass: 'bg-background/90 text-destructive shadow-2xs',
    },
    ATTENTION_REQUIRED: {
      badgeText: 'Attention Required',
      tone: 'warning' as const,
      icon: AlertTriangle,
      headline: `${findingsCounts.totalOpen} open ${findingsCounts.totalOpen === 1 ? 'finding' : 'findings'} detected`,
      description:
        'One or more checks identified discrepancies or projection drift that should be investigated.',
      containerClass: 'border-warning/30 bg-warning/10 text-warning-foreground dark:bg-warning/15',
      iconBoxClass: 'bg-background/90 text-warning shadow-2xs',
    },
    CHECKS_INCOMPLETE: {
      badgeText: 'Checks Incomplete',
      tone: 'warning' as const,
      icon: AlertCircle,
      headline: 'Last scan did not fully complete',
      description: latestRun?.error_summary
        ? `The scan concluded with partial coverage: ${latestRun.error_summary}`
        : 'Some integrity checks failed or were interrupted during execution. Full platform health cannot be guaranteed.',
      containerClass: 'border-warning/30 bg-warning/10 text-warning-foreground dark:bg-warning/15',
      iconBoxClass: 'bg-background/90 text-warning shadow-2xs',
    },
    SCAN_IN_PROGRESS: {
      badgeText: 'Scan In Progress',
      tone: 'info' as const,
      icon: RefreshCw,
      headline: 'An integrity scan is actively executing',
      description:
        'A scheduled or manual integrity scan is currently processing platform records. Results will refresh upon completion.',
      containerClass: 'border-info/30 bg-info/10 text-info-foreground dark:bg-info/15',
      iconBoxClass: 'bg-background/90 text-info shadow-2xs',
    },
    NOT_ASSESSED: {
      badgeText: 'Not Yet Assessed',
      tone: 'neutral' as const,
      icon: Shield,
      headline: 'No historical scans recorded',
      description:
        'Integrity checks have not yet completed for this organization. Run an initial scan to assess platform state.',
      containerClass: 'border-border bg-card text-foreground',
      iconBoxClass: 'bg-muted text-muted-foreground',
    },
  }[overallStatus];

  const StatusIcon = statusConfig.icon;

  return (
    <div className="space-y-6">
      {/* 1. Authoritative Assessed State Banner */}
      <div
        className={`rounded-xl border p-5 sm:p-6 transition-colors duration-150 ${statusConfig.containerClass}`}
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className={`rounded-lg p-2.5 shrink-0 ${statusConfig.iconBoxClass}`}>
              <StatusIcon className="size-6" />
            </div>
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={statusConfig.badgeText} tone={statusConfig.tone} />
                {latestRun?.completed_at ? (
                  <span className="text-xs text-muted-foreground tabular-nums font-mono">
                    Last evaluated: {new Date(latestRun.completed_at).toLocaleString('en-BD')}
                  </span>
                ) : null}
              </div>
              <h2 className="text-lg sm:text-xl font-bold tracking-tight text-foreground">
                {statusConfig.headline}
              </h2>
              <p className="text-xs sm:text-sm max-w-2xl leading-relaxed text-muted-foreground">
                {statusConfig.description}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 self-end sm:self-start">
            <Button
              variant="outline"
              size="sm"
              onClick={onRefresh}
              disabled={loading}
              className="bg-card hover:bg-muted cursor-pointer"
            >
              <RefreshCw className={`size-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            {canRunChecks && (
              <Button size="sm" onClick={onOpenLauncher} className="cursor-pointer">
                <Play className="size-3.5 mr-1.5" />
                Run Integrity Scan
              </Button>
            )}
          </div>
        </div>

        {/* Active Scan progress callout if running */}
        {activeRun && (
          <div className="mt-4 pt-4 border-t border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-foreground font-medium">
              <RefreshCw className="size-3.5 animate-spin text-primary shrink-0" />
              <span>
                Active scan:{' '}
                {activeRun.scope_module ? `Module: ${activeRun.scope_module}` : 'Full organization'}
              </span>
              <span className="font-mono text-muted-foreground">({activeRun.status})</span>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs text-primary cursor-pointer self-start sm:self-auto"
              onClick={() => onSelectTab('scans')}
            >
              Monitor live progress
              <ArrowRight className="size-3 ml-1" />
            </Button>
          </div>
        )}
      </div>

      {/* 2. Interactive KPI Cards (Level 2 Raised Cards with direct tab navigation) */}
      <TooltipProvider delay={150}>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {/* Card 1: Open Findings */}
          <Tooltip>
            <TooltipTrigger
              render={
                <PagePanel
                  onClick={() => onSelectTab('findings', { status: 'OPEN' })}
                  className="p-4 sm:p-5 space-y-1.5 border border-border bg-card shadow-2xs hover:border-primary/50 cursor-pointer transition-colors duration-150 group"
                >
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span className="text-xs font-semibold group-hover:text-primary transition-colors duration-150">
                      Open Findings
                    </span>
                    <AlertCircle className="size-4 text-warning" />
                  </div>
                  <p className="text-2xl sm:text-3xl font-bold tracking-tight font-mono tabular-nums text-foreground">
                    {findingsCounts.totalOpen}
                  </p>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    {findingsCounts.critical > 0 ? (
                      <span className="text-destructive font-semibold">
                        {findingsCounts.critical} critical
                      </span>
                    ) : (
                      <span>0 critical</span>
                    )}
                    <span>·</span>
                    <span>{findingsCounts.error} errors</span>
                  </div>
                </PagePanel>
              }
            />
            <TooltipContent side="bottom">
              View open discrepancies in Findings Worklist
            </TooltipContent>
          </Tooltip>

          {/* Card 2: Checks Catalog */}
          <Tooltip>
            <TooltipTrigger
              render={
                <PagePanel
                  onClick={() => onSelectTab('checks')}
                  className="p-4 sm:p-5 space-y-1.5 border border-border bg-card shadow-2xs hover:border-primary/50 cursor-pointer transition-colors duration-150 group"
                >
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span className="text-xs font-semibold group-hover:text-primary transition-colors duration-150">
                      Checks Catalog
                    </span>
                    <Layers className="size-4 text-primary" />
                  </div>
                  <p className="text-2xl sm:text-3xl font-bold tracking-tight font-mono tabular-nums text-foreground">
                    {checksSummary.total}
                  </p>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span>{checksSummary.nightlyCount} nightly</span>
                    <span>·</span>
                    <span>{checksSummary.frequentCount} hourly</span>
                  </div>
                </PagePanel>
              }
            />
            <TooltipContent side="bottom">
              Explore invariant rules and trigger single checks
            </TooltipContent>
          </Tooltip>

          {/* Card 3: Last Scan Coverage */}
          <Tooltip>
            <TooltipTrigger
              render={
                <PagePanel
                  onClick={() => onSelectTab('scans')}
                  className="p-4 sm:p-5 space-y-1.5 border border-border bg-card shadow-2xs hover:border-primary/50 cursor-pointer transition-colors duration-150 group"
                >
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span className="text-xs font-semibold group-hover:text-primary transition-colors duration-150">
                      Last Scan Coverage
                    </span>
                    <Activity className="size-4 text-info" />
                  </div>
                  <p className="text-2xl sm:text-3xl font-bold tracking-tight font-mono tabular-nums text-foreground">
                    {latestRun ? `${latestRun.checks_completed}/${latestRun.checks_total}` : '0/0'}
                  </p>
                  <div className="text-xs text-muted-foreground truncate font-mono">
                    {latestRun
                      ? `${latestRun.records_inspected} records evaluated`
                      : 'No execution records'}
                  </div>
                </PagePanel>
              }
            />
            <TooltipContent side="bottom">Inspect execution history and scan logs</TooltipContent>
          </Tooltip>

          {/* Card 4: Resolution History */}
          <Tooltip>
            <TooltipTrigger
              render={
                <PagePanel
                  onClick={() => onSelectTab('recovery')}
                  className="p-4 sm:p-5 space-y-1.5 border border-border bg-card shadow-2xs hover:border-primary/50 cursor-pointer transition-colors duration-150 group"
                >
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span className="text-xs font-semibold group-hover:text-primary transition-colors duration-150">
                      Recovery & Resolved
                    </span>
                    <CheckCircle2 className="size-4 text-success" />
                  </div>
                  <p className="text-2xl sm:text-3xl font-bold tracking-tight font-mono tabular-nums text-foreground">
                    {findingsCounts.resolved}
                  </p>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span>{findingsCounts.accepted} accepted</span>
                    <span>·</span>
                    <span className="text-primary font-semibold">
                      {checksSummary.repairableCount} repairable
                    </span>
                  </div>
                </PagePanel>
              }
            />
            <TooltipContent side="bottom">
              Manage self-healing projections and resolved audit history
            </TooltipContent>
          </Tooltip>
        </div>
      </TooltipProvider>

      {/* 3. Action Required / Recent Findings Section */}
      <PageSection
        title="Needs Attention"
        description="Active findings prioritized by severity. Operators can investigate evidence or trigger direct projection recovery."
        actions={
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onSelectTab('findings')}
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
                    const isRepairable = finding.repairability === 'REBUILDABLE_PROJECTION';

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
                            {isRepairable && canRepair && onStartRepair && (
                              <Button
                                size="xs"
                                variant="default"
                                className="cursor-pointer"
                                onClick={() => onStartRepair(finding)}
                              >
                                <Wrench className="size-3 mr-1" />
                                Rebuild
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
                        {isRepairable && canRepair && onStartRepair && (
                          <Button
                            size="sm"
                            variant="default"
                            className="h-8 text-xs cursor-pointer"
                            onClick={() => onStartRepair(finding)}
                          >
                            <Wrench className="size-3 mr-1" />
                            Rebuild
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

      {/* 4. Domain / Module Integrity Grid */}
      <PageSection
        title="Domain Coverage & Module Health"
        description="Integrity status broken down by business domain. Click any module to filter its findings or run targeted checks."
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
          {modules.map((mod) => {
            const hasIssues = mod.openFindingsCount > 0;
            const isCritical = mod.criticalCount > 0;

            return (
              <div
                key={mod.module}
                onClick={() => onSelectTab('findings', { module: mod.module })}
                className="group flex flex-col justify-between p-4 rounded-xl border border-border bg-card hover:border-primary/40 hover:bg-muted/15 transition-colors duration-150 cursor-pointer"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-foreground group-hover:text-primary transition-colors duration-150">
                      {mod.module}
                    </span>
                    <StatusBadge
                      status={
                        mod.status === 'HEALTHY'
                          ? 'Completed clean'
                          : mod.status === 'CRITICAL_ISSUES'
                            ? 'CRITICAL'
                            : mod.status === 'ATTENTION_REQUIRED'
                              ? 'ATTENTION'
                              : 'NOT_RUN'
                      }
                      tone={
                        mod.status === 'HEALTHY'
                          ? 'success'
                          : mod.status === 'CRITICAL_ISSUES'
                            ? 'danger'
                            : mod.status === 'ATTENTION_REQUIRED'
                              ? 'warning'
                              : 'neutral'
                      }
                    />
                  </div>
                  <div className="space-y-1 text-xs text-muted-foreground">
                    <div className="flex items-center justify-between">
                      <span>Registered checks:</span>
                      <span className="font-mono font-medium text-foreground">
                        {mod.checkCount}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Open findings:</span>
                      <span
                        className={`font-mono font-bold ${
                          isCritical
                            ? 'text-destructive'
                            : hasIssues
                              ? 'text-warning'
                              : 'text-foreground'
                        }`}
                      >
                        {mod.openFindingsCount}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-border/60 flex items-center justify-between text-2xs text-muted-foreground">
                  <span className="truncate">
                    {mod.lastDetectedAt
                      ? `Last: ${new Date(mod.lastDetectedAt).toLocaleDateString()}`
                      : 'No recorded findings'}
                  </span>
                  <span className="text-primary font-semibold group-hover:translate-x-0.5 transition-transform duration-150 flex items-center shrink-0">
                    Explore
                    <ArrowRight className="size-2.5 ml-0.5" />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </PageSection>
    </div>
  );
}
