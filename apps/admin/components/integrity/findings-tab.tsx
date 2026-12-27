'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Wrench,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { StatusBadge } from '@/components/status-badge';
import { EmptyState, PagePanel } from '@/components/ui/page-shell';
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
  type IntegrityCheckDto,
  type IntegrityFindingListItemDto,
} from '@/lib/integrity/types';

export interface FindingsTabProps {
  findings: readonly IntegrityFindingListItemDto[];
  totalItems: number;
  totalPages: number;
  currentPage: number;
  loading: boolean;
  checks: readonly IntegrityCheckDto[];
  filters: {
    status: string;
    severity: string;
    module: string;
    checkId: string;
    repairableOnly: boolean;
    q: string;
  };
  onFilterChange: <K extends keyof FindingsTabProps['filters']>(
    key: K,
    value: FindingsTabProps['filters'][K],
  ) => void;
  onPageChange: (page: number) => void;
  onResetFilters: () => void;
  onOpenFinding: (finding: IntegrityFindingListItemDto) => void;
  onStartRepair?: (finding: IntegrityFindingListItemDto) => void;
  canRepair?: boolean;
}

export function FindingsTab({
  findings,
  totalItems,
  totalPages,
  currentPage,
  loading,
  checks,
  filters,
  onFilterChange,
  onPageChange,
  onResetFilters,
  onOpenFinding,
  onStartRepair,
  canRepair = false,
}: FindingsTabProps) {
  // Extract unique modules from checks
  const modules = React.useMemo(() => {
    const set = new Set(checks.map((c) => c.module));
    return Array.from(set).sort();
  }, [checks]);

  const hasActiveFilters =
    filters.status !== 'ALL' ||
    filters.severity !== 'ALL' ||
    filters.module !== 'ALL' ||
    filters.checkId !== 'ALL' ||
    filters.repairableOnly ||
    Boolean(filters.q.trim());

  const activeFilterCount = [
    filters.status !== 'ALL',
    filters.severity !== 'ALL',
    filters.module !== 'ALL',
    filters.checkId !== 'ALL',
    filters.repairableOnly,
    Boolean(filters.q.trim()),
  ].filter(Boolean).length;

  return (
    <div className="space-y-4">
      {/* 1. Filter and Search Controls */}
      <PagePanel className="p-4 space-y-3 border-border bg-card">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          {/* Search bar */}
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground pointer-events-none" />
            <Input
              value={filters.q}
              onChange={(e) => onFilterChange('q', e.target.value)}
              placeholder="Search by summary, code, or entity reference…"
              className="pl-9 pr-8 h-9 text-xs"
            />
            {filters.q && (
              <button
                type="button"
                onClick={() => onFilterChange('q', '')}
                className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground cursor-pointer"
                aria-label="Clear search query"
              >
                <X className="size-4" />
              </button>
            )}
          </div>

          {/* Quick Filter Selects */}
          <div className="flex flex-wrap items-center gap-2">
            <NativeSelect
              value={filters.severity}
              onChange={(e) => onFilterChange('severity', e.target.value)}
              className="h-9 text-xs w-32"
              aria-label="Filter by severity"
            >
              <option value="ALL">All Severities</option>
              <option value="CRITICAL">Critical</option>
              <option value="ERROR">Error</option>
              <option value="WARNING">Warning</option>
              <option value="INFO">Info</option>
            </NativeSelect>

            <NativeSelect
              value={filters.status}
              onChange={(e) => onFilterChange('status', e.target.value)}
              className="h-9 text-xs w-36"
              aria-label="Filter by status"
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">All active</option>
              <option value="OPEN">Open</option>
              <option value="INVESTIGATING">Investigating</option>
              <option value="REPAIR_PENDING">Repair Pending</option>
              <option value="REPAIRING">Repairing</option>
              <option value="ACCEPTED">Accepted</option>
              <option value="RESOLVED">Resolved</option>
            </NativeSelect>

            <NativeSelect
              value={filters.module}
              onChange={(e) => onFilterChange('module', e.target.value)}
              className="h-9 text-xs w-32"
              aria-label="Filter by domain module"
            >
              <option value="ALL">All Modules</option>
              {modules.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </NativeSelect>

            {hasActiveFilters && (
              <Button
                variant="ghost"
                size="sm"
                onClick={onResetFilters}
                className="h-9 px-2.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="size-3.5 mr-1" />
                Reset ({activeFilterCount})
              </Button>
            )}
          </div>
        </div>

        {/* Quick Filter Pills Row */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
          <span className="text-muted-foreground font-semibold mr-1 flex items-center gap-1">
            <SlidersHorizontal className="size-3" /> Quick views:
          </span>
          <button
            type="button"
            onClick={() => onFilterChange('status', 'OPEN')}
            className={`px-2.5 py-1 rounded-md border text-xs font-medium cursor-pointer transition-colors duration-150 ${
              filters.status === 'OPEN' && filters.severity === 'ALL' && !filters.repairableOnly
                ? 'bg-primary-subtle text-primary border-primary/30 font-semibold'
                : 'bg-muted/50 border-border text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            All Open
          </button>
          <button
            type="button"
            onClick={() => {
              onFilterChange('status', 'OPEN');
              onFilterChange('severity', 'CRITICAL');
            }}
            className={`px-2.5 py-1 rounded-md border text-xs font-medium cursor-pointer transition-colors duration-150 ${
              filters.severity === 'CRITICAL' && filters.status === 'OPEN'
                ? 'bg-destructive text-destructive-foreground border-destructive font-semibold'
                : 'bg-muted/50 border-border text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            Critical Issues
          </button>
          <button
            type="button"
            onClick={() => onFilterChange('repairableOnly', !filters.repairableOnly)}
            className={`px-2.5 py-1 rounded-md border text-xs font-medium cursor-pointer transition-colors duration-150 flex items-center gap-1 ${
              filters.repairableOnly
                ? 'bg-primary text-foreground dark:text-primary-foreground border-primary font-semibold'
                : 'bg-muted/50 border-border text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            <Wrench className="size-3" />
            Repairable Projections
          </button>
          <button
            type="button"
            onClick={() => onFilterChange('status', 'ACCEPTED')}
            className={`px-2.5 py-1 rounded-md border text-xs font-medium cursor-pointer transition-colors duration-150 ${
              filters.status === 'ACCEPTED'
                ? 'bg-warning text-warning-foreground border-warning font-semibold'
                : 'bg-muted/50 border-border text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            Accepted Tolerances
          </button>
          <button
            type="button"
            onClick={() => onFilterChange('status', 'RESOLVED')}
            className={`px-2.5 py-1 rounded-md border text-xs font-medium cursor-pointer transition-colors duration-150 ${
              filters.status === 'RESOLVED'
                ? 'bg-success text-success-foreground border-success font-semibold'
                : 'bg-muted/50 border-border text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            Resolved History
          </button>
        </div>
      </PagePanel>

      {/* 2. Findings List / Table */}
      <PagePanel className="p-0 overflow-hidden border border-border bg-card">
        {loading ? (
          <div className="flex h-64 flex-col items-center justify-center gap-3 text-muted-foreground">
            <RefreshCw className="size-6 animate-spin text-primary" />
            <p className="text-sm font-medium">Loading integrity findings…</p>
          </div>
        ) : findings.length === 0 ? (
          <EmptyState
            title="No integrity findings match the criteria"
            description={
              hasActiveFilters
                ? 'Try adjusting your search criteria, severity, or domain module filter.'
                : 'No discrepancies have been recorded in completed scans.'
            }
            icon={CheckCircle2}
            className="p-12"
            action={
              hasActiveFilters ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onResetFilters}
                  className="cursor-pointer"
                >
                  Clear active filters
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div>
            {/* Desktop / Tablet Table View (hidden on small mobile) */}
            <div className="hidden sm:block">
              <Table density="compact" stickyHeader>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="w-24 text-xs font-semibold">Severity</TableHead>
                    <TableHead className="text-xs font-semibold">Finding / Summary</TableHead>
                    <TableHead className="w-28 text-xs font-semibold">Module</TableHead>
                    <TableHead className="text-xs font-semibold">Affected Entity</TableHead>
                    <TableHead className="w-24 text-xs font-semibold text-center">
                      Occurrences
                    </TableHead>
                    <TableHead className="w-28 text-xs font-semibold">Status</TableHead>
                    <TableHead className="w-32 text-xs font-semibold">Recovery</TableHead>
                    <TableHead className="w-32 text-xs font-semibold text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {findings.map((finding) => {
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
                            <p className="text-xs font-semibold text-foreground line-clamp-1">
                              {finding.summary}
                            </p>
                            <p className="text-2xs text-muted-foreground font-mono">
                              {finding.code}
                            </p>
                          </div>
                        </TableCell>
                        <TableCell>
                          <span className="text-xs font-medium px-2 py-0.5 rounded bg-muted text-muted-foreground font-mono">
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
                        <TableCell>
                          <StatusBadge status={finding.status} />
                        </TableCell>
                        <TableCell>
                          {isRepairable ? (
                            <span className="inline-flex items-center gap-1 text-2xs px-2 py-0.5 rounded bg-primary-subtle text-primary font-medium">
                              <Wrench className="size-2.5" />
                              Rebuildable
                            </span>
                          ) : (
                            <span className="text-2xs text-muted-foreground">Diagnosis only</span>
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

            {/* Mobile Touch-Optimized Table Card View (< 640px) */}
            <div className="sm:hidden divide-y divide-border/60">
              {findings.map((finding) => {
                const entity = resolveEntityLink(finding.entity_type, finding.entity_id, {
                  code: finding.code,
                });
                const isRepairable = finding.repairability === 'REBUILDABLE_PROJECTION';

                return (
                  <div
                    key={finding.id}
                    onClick={() => onOpenFinding(finding)}
                    className="p-4 space-y-2.5 hover:bg-muted/20 active:bg-muted/40 transition-colors duration-150 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <StatusBadge status={finding.severity} />
                        <StatusBadge status={finding.status} />
                      </div>
                      <span className="text-2xs font-mono px-2 py-0.5 rounded bg-muted text-muted-foreground">
                        {finding.domain}
                      </span>
                    </div>

                    <div>
                      <h4 className="text-sm font-semibold text-foreground leading-snug">
                        {finding.summary}
                      </h4>
                      <p className="text-2xs font-mono text-muted-foreground mt-0.5">
                        Code: {finding.code}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {entity && (
                        <span>
                          Target:{' '}
                          <strong className="font-mono text-foreground">{entity.label}</strong>
                        </span>
                      )}
                      <span>
                        Occurrences:{' '}
                        <strong className="font-mono text-foreground tabular-nums">
                          {finding.occurrence_count}×
                        </strong>
                      </span>
                    </div>

                    <div
                      className="pt-2 border-t border-border/50 flex items-center justify-between gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {isRepairable ? (
                        <span className="inline-flex items-center gap-1 text-2xs px-2 py-0.5 rounded bg-primary-subtle text-primary font-medium">
                          <Wrench className="size-2.5" />
                          Rebuildable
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

        {/* 3. Pagination Footer */}
        {totalPages > 1 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-4 border-t border-border bg-card">
            <p className="text-xs text-muted-foreground">
              Showing page{' '}
              <span className="font-mono font-medium text-foreground">{currentPage}</span> of{' '}
              <span className="font-mono font-medium text-foreground">{totalPages}</span> (
              <span className="font-mono font-medium text-foreground">{totalItems}</span> total
              findings)
            </p>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => onPageChange(currentPage - 1)}
                disabled={currentPage <= 1 || loading}
                className="h-8 text-xs cursor-pointer"
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => onPageChange(currentPage + 1)}
                disabled={currentPage >= totalPages || loading}
                className="h-8 text-xs cursor-pointer"
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </PagePanel>
    </div>
  );
}
