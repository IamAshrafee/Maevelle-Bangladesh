'use client';

import * as React from 'react';
import { Calculator, Edit2, Globe, MapPin, Power, Search } from 'lucide-react';

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { StatusBadge } from '@/components/status-badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { EmptyState } from '@/components/ui/page-shell';
import { TableSkeletonRows } from '@/components/ui/table-skeleton';

import { type DeliveryPricingRule, formatMoney } from './types';

interface DeliveryPricingTableProps {
  readonly rules: readonly DeliveryPricingRule[];
  readonly allRules?: readonly DeliveryPricingRule[];
  readonly density: 'comfortable' | 'compact';
  readonly busy: boolean;
  readonly onEdit: (rule: DeliveryPricingRule) => void;
  readonly onToggleStatus: (rule: DeliveryPricingRule) => void;
  readonly onTestInSimulator: (rule: DeliveryPricingRule) => void;
  readonly onResetFilters?: () => void;
  readonly loading?: boolean;
}

export function DeliveryPricingTable({
  rules,
  allRules,
  density,
  busy,
  onEdit,
  onToggleStatus,
  onTestInSimulator,
  onResetFilters,
  loading = false,
}: DeliveryPricingTableProps) {
  const comparisonRules = allRules ?? rules;
  if (loading && rules.length === 0) {
    return (
      <div className="w-full" aria-busy="true">
        <Table density={density} stickyHeader>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[80px]">Priority</TableHead>
              <TableHead>Rule & Scope</TableHead>
              <TableHead>Threshold</TableHead>
              <TableHead>Charge Rate</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className={loading ? 'opacity-60 transition-opacity' : undefined}>
            <TableSkeletonRows
              columns={6}
              rows={6}
              columnWidths={['w-16', 'w-48', 'w-28', 'w-24', 'w-20', 'w-20 ml-auto']}
            />
          </TableBody>
        </Table>
      </div>
    );
  }

  if (rules.length === 0) {
    return (
      <EmptyState
        icon={Search}
        title="No delivery pricing rules found"
        description="Try adjusting your search query, status filters, or geographic scope filter."
        action={
          onResetFilters ? (
            <Button variant="outline" size="sm" onClick={onResetFilters}>
              Clear all filters
            </Button>
          ) : undefined
        }
      />
    );
  }

  return (
    <div className="w-full">
      <Table density={density} stickyHeader>
        <TableHeader>
          <TableRow>
            <TableHead className="w-24 sm:w-28">
              <div className="flex items-center gap-1.5">
                <span>Priority</span>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        aria-label="Priority explanation"
                        className="inline-flex size-3.5 items-center justify-center rounded-full text-muted-foreground hover:text-foreground cursor-help"
                      />
                    }
                  >
                    <span className="text-[10px] font-bold border border-current rounded-full size-3.5 flex items-center justify-center">
                      ?
                    </span>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs text-xs">
                    Higher priority rules are evaluated first. If two rules share the same priority,
                    the rule with the more specific geographic node takes precedence over country
                    defaults.
                  </TooltipContent>
                </Tooltip>
              </div>
            </TableHead>
            <TableHead>Rule & Scope</TableHead>
            <TableHead className="text-right">Delivery Charge</TableHead>
            <TableHead className="w-28 text-center">Status</TableHead>
            <TableHead className="w-28 hidden md:table-cell text-muted-foreground text-xs">
              Version
            </TableHead>
            <TableHead className="w-40 text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>

        <TableBody className={loading ? 'opacity-60 transition-opacity' : undefined}>
          {rules.map((rule) => {
            const isNationwide = !rule.geography_node_id;
            const isPriorityHigh = rule.priority >= 10;
            const coverage = rule.checkout_serviceability ?? 'UNVERIFIED';
            const shadowsSupportedRule =
              rule.status === 'ACTIVE' &&
              coverage !== 'SUPPORTED' &&
              comparisonRules.some(
                (other) =>
                  other.id !== rule.id &&
                  other.status === 'ACTIVE' &&
                  other.checkout_serviceability === 'SUPPORTED' &&
                  other.country_code === rule.country_code &&
                  other.currency_code === rule.currency_code &&
                  (isNationwide || other.geography_node_id === rule.geography_node_id) &&
                  rule.priority > other.priority,
              );

            return (
              <TableRow key={rule.id} className="group">
                {/* Priority */}
                <TableCell className="align-middle">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`inline-flex items-center justify-center rounded-md px-2 py-0.5 text-xs font-mono tabular-nums font-semibold ${
                        isPriorityHigh
                          ? 'bg-primary/10 text-primary border border-primary/20'
                          : 'bg-muted text-muted-foreground border border-border'
                      }`}
                    >
                      P{rule.priority}
                    </span>
                  </div>
                </TableCell>

                {/* Rule Name & Scope */}
                <TableCell className="align-middle">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-foreground text-sm tracking-tight">
                        {rule.name}
                      </span>
                      {coverage === 'SUPPORTED' ? (
                        <StatusBadge status="Checkout on" tone="success" />
                      ) : coverage === 'UNSUPPORTED' ? (
                        <StatusBadge status="Checkout blocked" tone="danger" />
                      ) : (
                        <StatusBadge
                          status={shadowsSupportedRule ? 'Blocks checkout' : 'Rate only'}
                          tone={shadowsSupportedRule ? 'danger' : 'warning'}
                        />
                      )}
                    </div>

                    {shadowsSupportedRule && (
                      <p className="text-xs text-destructive">
                        Higher priority than a verified rule — deactivate this rule or lower its
                        priority so storefront Checkout can use the verified rate.
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      {isNationwide ? (
                        <span className="inline-flex items-center gap-1 rounded bg-secondary/80 px-1.5 py-0.5 text-[11px] font-medium text-secondary-foreground">
                          <Globe className="size-3 text-primary shrink-0" />
                          <span>Nationwide ({rule.country_code})</span>
                        </span>
                      ) : (
                        <div className="inline-flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded bg-info/10 border border-info/30 px-1.5 py-0.5 text-[11px] font-medium text-foreground">
                            <MapPin className="size-3 text-info shrink-0" />
                            <span>{rule.geography_node_name ?? 'Specific zone'}</span>
                          </span>

                          {rule.geography_node_type && (
                            <Badge
                              variant="outline"
                              className="text-[10px] h-4 py-0 px-1 uppercase tracking-wide"
                            >
                              {rule.geography_node_type.replace(/_/g, ' ')}
                            </Badge>
                          )}

                          {rule.geography_parent_name && (
                            <span className="text-[11px] text-muted-foreground">
                              in {rule.geography_parent_name}
                            </span>
                          )}
                        </div>
                      )}

                      <span className="text-muted-foreground/50">·</span>
                      <span className="font-mono text-[11px] uppercase text-muted-foreground">
                        {rule.currency_code}
                      </span>
                      {(rule.allowed_payment_methods ?? ['COD', 'BKASH_MANUAL', 'NAGAD_MANUAL']).map(
                        (method) => (
                          <Badge
                            key={method}
                            variant="outline"
                            className="h-4 px-1.5 py-0 text-[10px] font-medium"
                          >
                            {method === 'COD'
                              ? 'COD'
                              : method === 'BKASH_MANUAL'
                                ? 'bKash'
                                : 'Nagad'}
                          </Badge>
                        ),
                      )}
                    </div>
                  </div>
                </TableCell>

                {/* Delivery Charge */}
                <TableCell className="text-right align-middle">
                  <span className="font-mono tabular-nums text-sm sm:text-base font-semibold text-foreground">
                    {formatMoney(rule.flat_amount, rule.currency_code)}
                  </span>
                </TableCell>

                {/* Status Badge */}
                <TableCell className="text-center align-middle">
                  <StatusBadge status={rule.status} />
                </TableCell>

                {/* Version */}
                <TableCell className="hidden md:table-cell align-middle text-muted-foreground text-xs font-mono tabular-nums">
                  v{rule.version}
                </TableCell>

                {/* Action Buttons */}
                <TableCell className="text-right align-middle">
                  <div className="flex items-center justify-end gap-1">
                    {/* Test in Simulator */}
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            variant="ghost"
                            size="sm"
                            className="size-8 p-0 text-muted-foreground hover:text-primary"
                            onClick={() => onTestInSimulator(rule)}
                            disabled={busy}
                            aria-label={`Test rule ${rule.name} in simulator`}
                          />
                        }
                      >
                        <Calculator className="size-3.5" />
                      </TooltipTrigger>
                      <TooltipContent>Test in fee simulator</TooltipContent>
                    </Tooltip>

                    {/* Edit */}
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            variant="ghost"
                            size="sm"
                            className="size-8 p-0 text-muted-foreground hover:text-foreground"
                            onClick={() => onEdit(rule)}
                            disabled={busy}
                            aria-label={`Edit ${rule.name}`}
                          />
                        }
                      >
                        <Edit2 className="size-3.5" />
                      </TooltipTrigger>
                      <TooltipContent>Edit rule configuration</TooltipContent>
                    </Tooltip>

                    {/* Status Toggle */}
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <Button
                            variant={rule.status === 'ACTIVE' ? 'ghost' : 'outline'}
                            size="sm"
                            className={`size-8 p-0 ${
                              rule.status === 'ACTIVE'
                                ? 'text-muted-foreground hover:text-destructive'
                                : 'text-success hover:bg-success/10 hover:text-success'
                            }`}
                            onClick={() => onToggleStatus(rule)}
                            disabled={busy}
                            aria-label={
                              rule.status === 'ACTIVE'
                                ? `Deactivate ${rule.name}`
                                : `Activate ${rule.name}`
                            }
                          />
                        }
                      >
                        <Power className="size-3.5" />
                      </TooltipTrigger>
                      <TooltipContent>
                        {rule.status === 'ACTIVE' ? 'Deactivate rule' : 'Activate rule'}
                      </TooltipContent>
                    </Tooltip>
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
