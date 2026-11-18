'use client';

import * as React from 'react';
import { useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { RefreshButton } from '@/components/ui/refresh-button';
import { AdminPage, PageHeader } from '@/components/ui/page-shell';
import { WorkspaceTabs, type WorkspaceTabItem } from '@/components/ui/workspace-tabs';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useAdminCapability } from '@/components/admin-capabilities';
import { OverviewTab } from './overview-tab';
import { FindingsTab, type FindingsTabProps } from './findings-tab';
import { FindingDetailSheet } from './finding-detail-sheet';
import { RepairWorkflowDialog } from './repair-workflow-dialog';
import { ChecksTab } from './checks-tab';
import { ScansTab } from './scans-tab';
import { ScanLauncherDialog } from './scan-launcher-dialog';
import { RecoveryTab } from './recovery-tab';
import { OperationsTab } from './operations-tab';
import { SettingsTab } from './settings-tab';
import {
  fetchIntegrityChecks,
  fetchIntegrityFinding,
  fetchIntegrityFindings,
  fetchIntegrityOverview,
  fetchIntegrityRuns,
} from '@/lib/integrity/api';
import type {
  IntegrityCheckDto,
  IntegrityFindingDetailDto,
  IntegrityFindingListItemDto,
  IntegrityOverviewDto,
  IntegrityRunDto,
  IntegrityTab,
} from '@/lib/integrity/types';

export function IntegrityCenter() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [, startTransition] = useTransition();

  const activeTab = (searchParams.get('tab') as IntegrityTab) || 'overview';
  const urlFindingId = searchParams.get('finding') || null;

  // Capabilities
  const canRunChecks = useAdminCapability('admin.integrity.run');
  const canRepair = useAdminCapability('admin.integrity.repair');

  // Overview state
  const [overview, setOverview] = React.useState<IntegrityOverviewDto | null>(null);
  const [loadingOverview, setLoadingOverview] = React.useState(true);

  // Checks state
  const [checks, setChecks] = React.useState<readonly IntegrityCheckDto[]>([]);
  const [loadingChecks, setLoadingChecks] = React.useState(false);

  // Findings state
  const [findings, setFindings] = React.useState<readonly IntegrityFindingListItemDto[]>([]);
  const [findingsTotal, setFindingsTotal] = React.useState(0);
  const [findingsPages, setFindingsPages] = React.useState(1);
  const [findingsPage, setFindingsPage] = React.useState(1);
  const [loadingFindings, setLoadingFindings] = React.useState(false);

  // Dedicated repairable findings state for Recovery tab (solves pagination leak)
  const [repairableFindings, setRepairableFindings] = React.useState<
    readonly IntegrityFindingListItemDto[]
  >([]);
  const [loadingRepairable, setLoadingRepairable] = React.useState(false);

  // Findings filters
  const [filters, setFilters] = React.useState({
    status: searchParams.get('status') || 'ALL',
    severity: searchParams.get('severity') || 'ALL',
    module: searchParams.get('module') || 'ALL',
    checkId: searchParams.get('checkId') || 'ALL',
    repairableOnly: searchParams.get('repairable') === 'true',
    q: searchParams.get('q') || '',
  });

  // Runs state
  const [runs, setRuns] = React.useState<readonly IntegrityRunDto[]>([]);
  const [runsTotal, setRunsTotal] = React.useState(0);
  const [runsPages, setRunsPages] = React.useState(1);
  const [runsPage, setRunsPage] = React.useState(1);
  const [loadingRuns, setLoadingRuns] = React.useState(false);

  // Modals & Selected items
  const [selectedFinding, setSelectedFinding] = React.useState<IntegrityFindingListItemDto | null>(
    null,
  );
  const [findingDetailOpen, setFindingDetailOpen] = React.useState(false);

  const [repairFinding, setRepairFinding] = React.useState<IntegrityFindingDetailDto | null>(null);
  const [repairDialogOpen, setRepairDialogOpen] = React.useState(false);

  const [launcherOpen, setLauncherOpen] = React.useState(false);
  const [launcherInitialCheckId, setLauncherInitialCheckId] = React.useState<string | undefined>();

  // 1. Fetch Overview
  const loadOverview = React.useCallback(async () => {
    setLoadingOverview(true);
    try {
      const data = await fetchIntegrityOverview();
      setOverview(data);
    } catch {
      // Ignored
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  // 2. Fetch Checks
  const loadChecks = React.useCallback(async () => {
    setLoadingChecks(true);
    try {
      const data = await fetchIntegrityChecks();
      setChecks(data);
    } catch {
      // Ignored
    } finally {
      setLoadingChecks(false);
    }
  }, []);

  // 3. Fetch Findings
  const loadFindings = React.useCallback(async () => {
    setLoadingFindings(true);
    try {
      const data = await fetchIntegrityFindings({
        page: findingsPage,
        pageSize: 25,
        status: filters.status,
        severity: filters.severity,
        module: filters.module,
        checkId: filters.checkId,
        repairableOnly: filters.repairableOnly,
        q: filters.q,
      });
      setFindings(data.items);
      setFindingsTotal(data.pagination.totalItems);
      setFindingsPages(data.pagination.totalPages);
    } catch {
      // Ignored
    } finally {
      setLoadingFindings(false);
    }
  }, [findingsPage, filters]);

  // 4. Fetch Dedicated Repairable Findings for Recovery Tab
  const loadRepairableFindings = React.useCallback(async () => {
    setLoadingRepairable(true);
    try {
      const data = await fetchIntegrityFindings({
        page: 1,
        pageSize: 50,
        status: 'OPEN',
        repairableOnly: true,
      });
      setRepairableFindings(data.items);
    } catch {
      // Ignored
    } finally {
      setLoadingRepairable(false);
    }
  }, []);

  // 5. Fetch Runs
  const loadRuns = React.useCallback(async () => {
    setLoadingRuns(true);
    try {
      const data = await fetchIntegrityRuns({
        page: runsPage,
        pageSize: 20,
      });
      setRuns(data.items);
      setRunsTotal(data.pagination.totalItems);
      setRunsPages(data.pagination.totalPages);
    } catch {
      // Ignored
    } finally {
      setLoadingRuns(false);
    }
  }, [runsPage]);

  // Initial load
  React.useEffect(() => {
    loadOverview();
    loadChecks();
  }, [loadOverview, loadChecks]);

  // Trigger findings load when on findings tab or when filters change
  React.useEffect(() => {
    if (activeTab === 'findings') {
      loadFindings();
    }
  }, [activeTab, loadFindings]);

  // Trigger recovery findings load when on recovery tab
  React.useEffect(() => {
    if (activeTab === 'recovery') {
      loadRepairableFindings();
    }
  }, [activeTab, loadRepairableFindings]);

  // Trigger runs load when on scans tab
  React.useEffect(() => {
    if (activeTab === 'scans') {
      loadRuns();
    }
  }, [activeTab, loadRuns]);

  // Handle URL finding ID
  React.useEffect(() => {
    if (urlFindingId) {
      setSelectedFinding({
        id: urlFindingId,
        summary: 'Loading finding…',
        severity: 'INFO',
        domain: 'Platform',
        status: 'OPEN',
        code: 'INVESTIGATION',
        check_id: '',
        check_version: 1,
        category: 'BUSINESS',
        confidence: 'HIGH',
        entity_type: null,
        entity_id: null,
        description: '',
        details: {},
        first_detected_at: '',
        detected_at: '',
        last_detected_at: '',
        occurrence_count: 1,
        repair_reference: null,
        repairability: 'DIAGNOSIS_ONLY',
        version: '1',
      });
      setFindingDetailOpen(true);
    }
  }, [urlFindingId]);

  // Tab switching helper
  const setTab = (tab: IntegrityTab, extraParams?: Record<string, string>) => {
    startTransition(() => {
      const params = new URLSearchParams(searchParams.toString());
      params.set('tab', tab);

      if (extraParams) {
        Object.entries(extraParams).forEach(([k, v]) => {
          params.set(k, v);
        });
        if (extraParams.module) {
          setFilters((prev) => ({ ...prev, module: extraParams.module! }));
        }
      }

      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    });
  };

  const handleOpenFinding = (f: IntegrityFindingListItemDto) => {
    setSelectedFinding(f);
    setFindingDetailOpen(true);
  };

  const handleStartRepair = (f: IntegrityFindingDetailDto) => {
    setFindingDetailOpen(false);
    setRepairFinding(f);
    setRepairDialogOpen(true);
  };

  const handleStartRepairFromListItem = async (f: IntegrityFindingListItemDto) => {
    try {
      const detail = await fetchIntegrityFinding(f.id);
      handleStartRepair(detail);
    } catch {
      // Fallback: open detail sheet to show error
      handleOpenFinding(f);
    }
  };

  const handleRunSingleCheck = (checkId: string) => {
    setLauncherInitialCheckId(checkId);
    setLauncherOpen(true);
  };

  const handleFilterChange = <K extends keyof FindingsTabProps['filters']>(
    key: K,
    value: FindingsTabProps['filters'][K],
  ) => {
    setFindingsPage(1);
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const handleResetFilters = () => {
    setFindingsPage(1);
    setFilters({
      status: 'ALL',
      severity: 'ALL',
      module: 'ALL',
      checkId: 'ALL',
      repairableOnly: false,
      q: '',
    });
  };

  // Derive badge count for tabs
  const openCount = overview?.findingsCounts.totalOpen ?? 0;
  const repairableCount = overview?.checksSummary.repairableCount ?? 0;
  const activeScanRunning = Boolean(overview?.activeRun);

  // Tab definitions formatted for WorkspaceTabs
  const workspaceTabItems: readonly WorkspaceTabItem<IntegrityTab>[] = [
    {
      value: 'overview',
      label: 'Overview',
      icon: 'shield-check',
    },
    {
      value: 'findings',
      label: 'Findings Worklist',
      icon: 'package-search',
      ...(openCount > 0 ? { count: openCount } : {}),
    },
    {
      value: 'checks',
      label: 'Checks Catalog',
      icon: 'clipboard-check',
      ...(checks.length > 0 ? { count: checks.length } : {}),
    },
    {
      value: 'scans',
      label: 'Scans & Runs',
      icon: 'refresh-cw',
      ...(activeScanRunning ? { count: 'LIVE' } : {}),
    },
    {
      value: 'recovery',
      label: 'Recovery Center',
      icon: 'refresh-cw',
      ...(repairableCount > 0 ? { count: repairableCount } : {}),
    },
    {
      value: 'operations',
      label: 'Operations & Health',
      icon: 'activity',
    },
    {
      value: 'settings',
      label: 'Schedules & Cadence',
      icon: 'settings',
    },
  ];

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Operations & Reliability"
        title="System Integrity Control Center"
        description="Authoritative platform diagnostics, cross-domain consistency verification, anomaly investigations, and controlled projection recovery."
        actions={
          <TooltipProvider delay={200}>
            <div className="flex items-center gap-2">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <RefreshButton
                      loading={loadingOverview}
                      onRefresh={() => {
                        loadOverview();
                        if (activeTab === 'findings') loadFindings();
                        if (activeTab === 'recovery') loadRepairableFindings();
                        if (activeTab === 'scans') loadRuns();
                        if (activeTab === 'checks') loadChecks();
                      }}
                      tooltip="Refresh integrity workspace"
                    />
                  }
                />
                <TooltipContent side="bottom">Refresh all platform integrity data</TooltipContent>
              </Tooltip>

              {canRunChecks && (
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        size="sm"
                        onClick={() => {
                          setLauncherInitialCheckId(undefined);
                          setLauncherOpen(true);
                        }}
                        className="cursor-pointer"
                      >
                        <Play className="size-3.5 mr-1.5" />
                        Launch Scan
                      </Button>
                    }
                  />
                  <TooltipContent side="bottom">
                    Configure and trigger a platform or domain scan
                  </TooltipContent>
                </Tooltip>
              )}
            </div>
          </TooltipProvider>
        }
      />

      {/* Primary Workspace Navigation Tabs */}
      <div className="border-b border-border/80 pb-2">
        <WorkspaceTabs<IntegrityTab>
          items={workspaceTabItems}
          value={activeTab}
          onValueChange={(tab) => setTab(tab)}
          maxVisible={7}
          variant="pill"
          ariaLabel="System Integrity tabs"
        />
      </div>

      {/* Tab Panels */}
      <div className="pt-2">
        {activeTab === 'overview' && (
          <OverviewTab
            overview={overview}
            loading={loadingOverview}
            onRefresh={loadOverview}
            onSelectTab={setTab}
            onOpenFinding={handleOpenFinding}
            onStartRepair={handleStartRepairFromListItem}
            onOpenLauncher={() => {
              setLauncherInitialCheckId(undefined);
              setLauncherOpen(true);
            }}
            canRunChecks={canRunChecks}
            canRepair={canRepair}
          />
        )}

        {activeTab === 'findings' && (
          <FindingsTab
            findings={findings}
            totalItems={findingsTotal}
            totalPages={findingsPages}
            currentPage={findingsPage}
            loading={loadingFindings}
            checks={checks}
            filters={filters}
            onFilterChange={handleFilterChange}
            onPageChange={setFindingsPage}
            onResetFilters={handleResetFilters}
            onOpenFinding={handleOpenFinding}
            onStartRepair={handleStartRepairFromListItem}
            canRepair={canRepair}
          />
        )}

        {activeTab === 'checks' && (
          <ChecksTab
            checks={checks}
            loading={loadingChecks}
            canRunChecks={canRunChecks}
            onRunSingleCheck={handleRunSingleCheck}
          />
        )}

        {activeTab === 'scans' && (
          <ScansTab
            runs={runs}
            activeRun={overview?.activeRun ?? null}
            totalItems={runsTotal}
            totalPages={runsPages}
            currentPage={runsPage}
            loading={loadingRuns}
            onPageChange={setRunsPage}
            onRefresh={() => {
              loadOverview();
              loadRuns();
            }}
            onOpenLauncher={() => {
              setLauncherInitialCheckId(undefined);
              setLauncherOpen(true);
            }}
            canRunChecks={canRunChecks}
          />
        )}

        {activeTab === 'recovery' && (
          <RecoveryTab
            repairableFindings={repairableFindings}
            loading={loadingRepairable}
            onRefresh={() => {
              loadOverview();
              loadRepairableFindings();
            }}
            onStartRepair={handleStartRepair}
            onStartRepairFromListItem={handleStartRepairFromListItem}
            onOpenFinding={handleOpenFinding}
            canRepair={canRepair}
          />
        )}

        {activeTab === 'operations' && (
          <OperationsTab overview={overview} loading={loadingOverview} onRefresh={loadOverview} />
        )}

        {activeTab === 'settings' && <SettingsTab />}
      </div>

      {/* Detail Sheet */}
      <FindingDetailSheet
        finding={selectedFinding}
        open={findingDetailOpen}
        onOpenChange={(isOpen) => {
          setFindingDetailOpen(isOpen);
          if (!isOpen && urlFindingId) {
            const params = new URLSearchParams(searchParams.toString());
            params.delete('finding');
            router.replace(`${pathname}?${params.toString()}`, { scroll: false });
          }
        }}
        onRefreshList={() => {
          loadOverview();
          loadFindings();
          loadRepairableFindings();
        }}
        onStartRepair={handleStartRepair}
      />

      {/* Repair Workflow Modal Dialog */}
      <RepairWorkflowDialog
        finding={repairFinding}
        open={repairDialogOpen}
        onOpenChange={(isOpen) => {
          setRepairDialogOpen(isOpen);
          if (!isOpen) setRepairFinding(null);
        }}
        onRepairCompleted={() => {
          loadOverview();
          loadFindings();
          loadRepairableFindings();
        }}
      />

      {/* Scan Launcher Modal Dialog */}
      <ScanLauncherDialog
        checks={checks}
        open={launcherOpen}
        onOpenChange={setLauncherOpen}
        onScanLaunched={() => {
          loadOverview();
          setTab('scans');
          loadRuns();
        }}
        initialCheckId={launcherInitialCheckId}
      />
    </AdminPage>
  );
}
