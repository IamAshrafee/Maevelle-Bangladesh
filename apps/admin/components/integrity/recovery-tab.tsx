'use client';

import * as React from 'react';
import Link from 'next/link';
import { CheckCircle2, ExternalLink, Info, RefreshCw, ShieldCheck, Wrench } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { RefreshButton } from '@/components/ui/refresh-button';
import { StatusBadge } from '@/components/status-badge';
import { EmptyState, PagePanel, PageSection } from '@/components/ui/page-shell';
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
  type IntegrityFindingDetailDto,
  type IntegrityFindingListItemDto,
} from '@/lib/integrity/types';

interface RecoveryTabProps {
  repairableFindings: readonly IntegrityFindingListItemDto[];
  loading: boolean;
  onRefresh: () => void;
  onStartRepair: (finding: IntegrityFindingDetailDto) => void;
  onStartRepairFromListItem?: (finding: IntegrityFindingListItemDto) => void;
  onOpenFinding: (finding: IntegrityFindingListItemDto) => void;
  canRepair?: boolean;
}

export function RecoveryTab({
  repairableFindings,
  loading,
  onRefresh,
  onStartRepairFromListItem,
  onOpenFinding,
  canRepair = false,
}: RecoveryTabProps) {
  return (
    <div className="space-y-6">
      {/* 1. Recovery Safety Policy Banner */}
      <div className="rounded-xl border border-primary/30 bg-primary-subtle p-5 text-xs space-y-2">
        <div className="flex items-center gap-2 font-bold text-foreground text-sm">
          <ShieldCheck className="size-4 text-primary" />
          Authoritative Recovery Boundaries
        </div>
        <p className="text-muted-foreground leading-relaxed max-w-3xl">
          System Integrity recovery workflows are strictly restricted to{' '}
          <strong>allow-listed, deterministic read projections</strong> (such as Product review
          rating aggregates and Organization analytics fact projections). Invariant violations in
          Orders, Inventory, Payments, and Finance require operator investigation via authoritative
          domain workflows.
        </p>
      </div>

      {/* 2. Open Repairable Projections */}
      <PageSection
        title={`Pending Repairable Projections (${repairableFindings.length})`}
        description="Findings where authoritative source data is intact and derived read projections can be safely recalculated."
        actions={
          <RefreshButton
            size="icon-sm"
            loading={loading}
            onRefresh={onRefresh}
            tooltip="Refresh repairable projections"
          />
        }
      >
        {loading && repairableFindings.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center gap-2 text-muted-foreground">
            <RefreshCw className="size-6 animate-spin text-primary" />
            <p className="text-xs font-medium">Scanning for repairable projection drift…</p>
          </div>
        ) : repairableFindings.length === 0 ? (
          <EmptyState
            title="No repairable projection drift detected"
            description="All review rating summaries and analytics facts are in full agreement with underlying transactional records."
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
                    <TableHead className="text-xs font-semibold">
                      Discrepancy / Projection
                    </TableHead>
                    <TableHead className="w-28 text-xs font-semibold">Module</TableHead>
                    <TableHead className="text-xs font-semibold">Target Entity</TableHead>
                    <TableHead className="w-36 text-xs font-semibold">Detected At</TableHead>
                    <TableHead className="w-40 text-xs font-semibold text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {repairableFindings.map((finding) => {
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
                        <TableCell>
                          <div className="space-y-0.5">
                            <span className="text-xs font-semibold text-foreground">
                              {finding.summary}
                            </span>
                            <span className="text-2xs font-mono text-muted-foreground block">
                              Code: {finding.code}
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
                                className="text-xs text-primary hover:underline inline-flex items-center gap-1 font-mono"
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
                            <span className="font-mono text-xs text-muted-foreground">
                              {finding.entity_id ?? 'Global (Org-wide)'}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground font-mono tabular-nums">
                          {finding.last_detected_at
                            ? new Date(finding.last_detected_at).toLocaleString('en-BD')
                            : '—'}
                        </TableCell>
                        <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1.5">
                            {canRepair && onStartRepairFromListItem && (
                              <Button
                                size="xs"
                                variant="default"
                                className="cursor-pointer"
                                onClick={() => onStartRepairFromListItem(finding)}
                              >
                                <Wrench className="size-3 mr-1" />
                                Rebuild & Verify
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

            {/* Mobile Touch-Optimized Card View (< 640px) */}
            <div className="sm:hidden space-y-2.5">
              {repairableFindings.map((finding) => {
                const entity = resolveEntityLink(finding.entity_type, finding.entity_id, {
                  code: finding.code,
                });

                return (
                  <div
                    key={finding.id}
                    onClick={() => onOpenFinding(finding)}
                    className="p-4 rounded-xl border border-border bg-card space-y-2 hover:border-primary/40 transition-colors duration-150 cursor-pointer active:bg-muted/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <StatusBadge status={finding.severity} />
                        <span className="text-2xs font-mono px-2 py-0.5 rounded bg-muted text-muted-foreground">
                          {finding.domain}
                        </span>
                      </div>
                      <span className="text-2xs px-1.5 py-0.5 rounded bg-primary-subtle text-primary font-medium flex items-center gap-1">
                        <Wrench className="size-2.5" />
                        Rebuildable
                      </span>
                    </div>

                    <div>
                      <h4 className="text-sm font-semibold text-foreground">{finding.summary}</h4>
                      <div className="text-xs text-muted-foreground mt-1">
                        {entity?.href ? (
                          <Link
                            href={entity.href}
                            onClick={(e) => e.stopPropagation()}
                            className="text-xs text-primary hover:underline inline-flex items-center gap-1 font-mono"
                          >
                            Target: {entity.shortLabel}
                            <ExternalLink className="size-2.5 opacity-70" />
                          </Link>
                        ) : (
                          <span>
                            Target:{' '}
                            <strong className="font-mono text-foreground">
                              {finding.entity_id ?? 'Global'}
                            </strong>
                          </span>
                        )}
                      </div>
                    </div>

                    <div
                      className="pt-2 border-t border-border/50 flex items-center justify-between gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs cursor-pointer"
                        onClick={() => onOpenFinding(finding)}
                      >
                        Investigate
                      </Button>
                      {canRepair && onStartRepairFromListItem && (
                        <Button
                          size="sm"
                          variant="default"
                          className="h-8 text-xs cursor-pointer"
                          onClick={() => onStartRepairFromListItem(finding)}
                        >
                          <Wrench className="size-3 mr-1" />
                          Rebuild & Verify
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </PageSection>

      {/* 3. Non-Repairable Invariant Reference Card */}
      <PagePanel className="p-5 space-y-3 border-border bg-card">
        <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
          <Info className="size-4 text-muted-foreground" />
          Transactional Invariants (Diagnosis-Only)
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-muted-foreground">
          <div className="p-3.5 rounded-lg border border-border bg-muted/20 space-y-1">
            <span className="font-semibold text-foreground">Inventory & Reservations</span>
            <p className="leading-relaxed">
              Stock movement ledgers and reservations cannot be forcefully corrected. If
              discrepancies exist, perform physical stocktakes or terminal order reconciliations in
              the Inventory module.
            </p>
          </div>
          <div className="p-3.5 rounded-lg border border-border bg-muted/20 space-y-1">
            <span className="font-semibold text-foreground">Finance & Double-Entry Ledgers</span>
            <p className="leading-relaxed">
              Account balances derive from immutable double-entry journal postings. System Integrity
              does not inject balancing entries or fabricate cash reconciliations.
            </p>
          </div>
          <div className="p-3.5 rounded-lg border border-border bg-muted/20 space-y-1">
            <span className="font-semibold text-foreground">Orders, Fulfillments & Deliveries</span>
            <p className="leading-relaxed">
              Quantity mismatches or tenant violations reflect business relationship drift. Resolve
              via standard Order cancellations, return receipts, or delivery updates.
            </p>
          </div>
          <div className="p-3.5 rounded-lg border border-border bg-muted/20 space-y-1">
            <span className="font-semibold text-foreground">External Provider Integrations</span>
            <p className="leading-relaxed">
              Operations with unknown provider outcomes (SMS, email, bKash) are flagged for human
              verification to prevent duplicate charges or duplicate shipments.
            </p>
          </div>
        </div>
      </PagePanel>
    </div>
  );
}
