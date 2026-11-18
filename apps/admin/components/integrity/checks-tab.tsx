'use client';

import * as React from 'react';
import { Calendar, Clock, Layers, Play, Search, Shield, Wrench, X, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { EmptyState, PagePanel } from '@/components/ui/page-shell';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import type { IntegrityCheckDto } from '@/lib/integrity/types';

interface ChecksTabProps {
  checks: readonly IntegrityCheckDto[];
  loading: boolean;
  canRunChecks: boolean;
  onRunSingleCheck: (checkId: string) => void;
}

export function ChecksTab({ checks, canRunChecks, onRunSingleCheck }: ChecksTabProps) {
  const [search, setSearch] = React.useState('');
  const [selectedModule, setSelectedModule] = React.useState('ALL');
  const [selectedCost, setSelectedCost] = React.useState('ALL');
  const [selectedCategory, setSelectedCategory] = React.useState('ALL');

  const modules = React.useMemo(() => {
    return Array.from(new Set(checks.map((c) => c.module))).sort();
  }, [checks]);

  const categories = React.useMemo(() => {
    return Array.from(new Set(checks.map((c) => c.category))).sort();
  }, [checks]);

  const filteredChecks = React.useMemo(() => {
    return checks.filter((c) => {
      if (selectedModule !== 'ALL' && c.module !== selectedModule) return false;
      if (selectedCost !== 'ALL' && c.cost !== selectedCost) return false;
      if (selectedCategory !== 'ALL' && c.category !== selectedCategory) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          c.name.toLowerCase().includes(q) ||
          c.id.toLowerCase().includes(q) ||
          c.description.toLowerCase().includes(q) ||
          c.invariant.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [checks, selectedModule, selectedCost, selectedCategory, search]);

  const hasFilters =
    selectedModule !== 'ALL' ||
    selectedCost !== 'ALL' ||
    selectedCategory !== 'ALL' ||
    Boolean(search.trim());

  // Metrics summary
  const totalCount = checks.length;
  const frequentCount = checks.filter((c) => c.schedule === 'FREQUENT').length;
  const nightlyCount = checks.filter((c) => c.schedule === 'NIGHTLY').length;
  const repairableCount = checks.filter((c) => c.repairKeys.length > 0).length;

  const costDescriptions: Record<string, string> = {
    LIGHT: 'Lightweight index queries; minimal DB load. Suitable for frequent hourly execution.',
    MODERATE: 'Evaluates multi-table entity joins across transactions; moderate DB load.',
    HEAVY:
      'Deep cross-table ledger or costing evaluations; scheduled for nightly off-peak execution.',
  };

  return (
    <div className="space-y-4">
      {/* 1. Summary Metrics Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <PagePanel className="p-4 border-border bg-card space-y-1">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-semibold">Registered Checks</span>
            <Layers className="size-4 text-primary" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-foreground">{totalCount}</p>
          <p className="text-2xs text-muted-foreground">Across all platform business domains</p>
        </PagePanel>

        <PagePanel className="p-4 border-border bg-card space-y-1">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-semibold">Frequent (Hourly)</span>
            <Clock className="size-4 text-info" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-foreground">
            {frequentCount}
          </p>
          <p className="text-2xs text-muted-foreground">High-velocity operational monitoring</p>
        </PagePanel>

        <PagePanel className="p-4 border-border bg-card space-y-1">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-semibold">Nightly Checks</span>
            <Calendar className="size-4 text-primary" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-foreground">
            {nightlyCount}
          </p>
          <p className="text-2xs text-muted-foreground">
            Comprehensive midnight audits (Asia/Dhaka)
          </p>
        </PagePanel>

        <PagePanel className="p-4 border-border bg-card space-y-1">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-xs font-semibold">Self-Healing Projections</span>
            <Wrench className="size-4 text-success" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-foreground">
            {repairableCount}
          </p>
          <p className="text-2xs text-muted-foreground">Allow-listed rebuildable projections</p>
        </PagePanel>
      </div>

      {/* 2. Header & Filters */}
      <PagePanel className="p-4 space-y-3 border-border bg-card">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search checks by name, ID, or invariant rule…"
              className="pl-9 pr-8 h-9 text-xs"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground cursor-pointer"
                aria-label="Clear search"
              >
                <X className="size-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <NativeSelect
              value={selectedModule}
              onChange={(e) => setSelectedModule(e.target.value)}
              className="h-9 text-xs w-32"
              aria-label="Filter checks by module"
            >
              <option value="ALL">All Modules</option>
              {modules.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </NativeSelect>

            <NativeSelect
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="h-9 text-xs w-36"
              aria-label="Filter checks by category"
            >
              <option value="ALL">All Categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat.replace('_', ' ')}
                </option>
              ))}
            </NativeSelect>

            <NativeSelect
              value={selectedCost}
              onChange={(e) => setSelectedCost(e.target.value)}
              className="h-9 text-xs w-28"
              aria-label="Filter checks by execution cost"
            >
              <option value="ALL">All Costs</option>
              <option value="LIGHT">Light</option>
              <option value="MODERATE">Moderate</option>
              <option value="HEAVY">Heavy</option>
            </NativeSelect>

            {hasFilters && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearch('');
                  setSelectedModule('ALL');
                  setSelectedCost('ALL');
                  setSelectedCategory('ALL');
                }}
                className="h-9 px-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="size-3.5 mr-1" />
                Reset
              </Button>
            )}
          </div>
        </div>
      </PagePanel>

      {/* 3. Checks List */}
      <TooltipProvider delay={150}>
        <div className="space-y-3">
          {filteredChecks.length === 0 ? (
            <EmptyState
              title="No integrity checks match the filter"
              description="Try clearing or adjusting your search keywords and filter criteria."
              icon={Shield}
              className="p-8 border border-border bg-card"
              action={
                hasFilters ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSearch('');
                      setSelectedModule('ALL');
                      setSelectedCost('ALL');
                      setSelectedCategory('ALL');
                    }}
                    className="cursor-pointer"
                  >
                    Reset filters
                  </Button>
                ) : undefined
              }
            />
          ) : (
            filteredChecks.map((check) => {
              const isRepairable = check.repairKeys.length > 0;

              return (
                <div
                  key={check.id}
                  className="p-4 sm:p-5 rounded-xl border border-border bg-card space-y-3 hover:border-primary/40 transition-colors duration-150"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm sm:text-base font-bold text-foreground">
                          {check.name}
                        </span>
                        <code className="text-xs px-2 py-0.5 rounded bg-muted font-mono text-muted-foreground">
                          {check.id} v{check.version}
                        </code>
                        <span className="text-2xs px-2 py-0.5 rounded bg-secondary text-secondary-foreground font-semibold">
                          {check.module}
                        </span>

                        <Tooltip>
                          <TooltipTrigger
                            render={
                              <span
                                className={`text-2xs px-2 py-0.5 rounded font-mono font-semibold cursor-help ${
                                  check.cost === 'LIGHT'
                                    ? 'bg-success/10 text-success'
                                    : check.cost === 'MODERATE'
                                      ? 'bg-warning/15 text-warning'
                                      : 'bg-destructive/15 text-destructive'
                                }`}
                              >
                                {check.cost} COST
                              </span>
                            }
                          />
                          <TooltipContent side="top">{costDescriptions[check.cost]}</TooltipContent>
                        </Tooltip>

                        {isRepairable && (
                          <span className="text-2xs px-1.5 py-0.5 rounded bg-primary-subtle text-primary font-medium flex items-center gap-1">
                            <Wrench className="size-2.5" />
                            Repairable Projection
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {check.description}
                      </p>
                    </div>

                    {canRunChecks && (
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => onRunSingleCheck(check.id)}
                              className="shrink-0 h-8 text-xs cursor-pointer self-end sm:self-start"
                            >
                              <Play className="size-3 mr-1.5" />
                              Run Check
                            </Button>
                          }
                        />
                        <TooltipContent side="left">
                          Launch a targeted scan executing only this check
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </div>

                  {/* Invariant Statement Panel */}
                  <div className="p-3 rounded-lg border border-border/70 bg-muted/20 text-xs space-y-1">
                    <span className="font-semibold text-foreground flex items-center gap-1.5">
                      <Zap className="size-3 text-primary shrink-0" />
                      Authoritative Invariant:
                    </span>
                    <p className="text-muted-foreground font-mono leading-relaxed pl-4">
                      {check.invariant}
                    </p>
                  </div>

                  {/* Metadata Row */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-muted-foreground pt-1 border-t border-border/50">
                    <span className="flex items-center gap-1">
                      <Clock className="size-3" /> Cadence:{' '}
                      <strong className="text-foreground">{check.schedule}</strong>
                    </span>
                    <span>·</span>
                    <span>
                      Default Severity:{' '}
                      <strong className="text-foreground">{check.defaultSeverity}</strong>
                    </span>
                    <span>·</span>
                    <span>
                      Category: <strong className="text-foreground">{check.category}</strong>
                    </span>
                    <span>·</span>
                    <span>
                      Supported Scopes:{' '}
                      <code className="font-mono">{check.supportedScopes.join(', ')}</code>
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </TooltipProvider>
    </div>
  );
}
