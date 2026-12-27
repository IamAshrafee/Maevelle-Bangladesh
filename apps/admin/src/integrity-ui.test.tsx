import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { OverviewTab } from '../components/integrity/overview-tab';
import { FindingsTab } from '../components/integrity/findings-tab';
import { ChecksTab } from '../components/integrity/checks-tab';
import { RecoveryTab } from '../components/integrity/recovery-tab';
import { SettingsTab } from '../components/integrity/settings-tab';
import { FindingInvestigation } from '../components/integrity/finding-investigation';
import { RepairOutcome } from '../components/integrity/repair-outcome';
import { RepairPreview } from '../components/integrity/repair-workflow-dialog';
import { resolveEntityLink } from '../lib/integrity/entity-link';
import type {
  IntegrityCheckDto,
  IntegrityFindingListItemDto,
  IntegrityOverviewDto,
} from '../lib/integrity/types';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/integrity',
  useSearchParams: () => new URLSearchParams(),
}));

const mockOverview: IntegrityOverviewDto = {
  overallStatus: 'CHECKS_INCOMPLETE',
  latestRun: {
    id: 'run-1',
    trigger_type: 'MANUAL',
    scope_type: 'ORGANIZATION',
    scope_module: null,
    selected_check_ids: [],
    status: 'SUCCEEDED',
    checks_total: 13,
    checks_completed: 13,
    checks_failed: 0,
    records_inspected: '1420',
    findings_detected: 0,
    error_summary: null,
    started_at: new Date().toISOString(),
    completed_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
  },
  activeRun: null,
  checkCoverage: [
    {
      checkId: 'inventory.core',
      name: 'Inventory consistency',
      module: 'Inventory',
      status: 'NOT_RUN',
      lastSuccessfulAt: null,
    },
    {
      checkId: 'reviews.projection',
      name: 'Review consistency',
      module: 'Reviews',
      status: 'STALE',
      lastSuccessfulAt: '2026-10-05T12:00:00Z',
    },
  ],
  checksSummary: {
    total: 13,
    frequentCount: 4,
    nightlyCount: 9,
    repairableCount: 2,
  },
  findingsCounts: {
    totalOpen: 0,
    critical: 0,
    error: 0,
    warning: 0,
    info: 0,
    resolved: 5,
    accepted: 1,
  },
  modules: [
    {
      module: 'Inventory',
      status: 'NOT_RUN',
      checkCount: 1,
      openFindingsCount: 0,
      criticalCount: 0,
      lastDetectedAt: null,
    },
    {
      module: 'Reviews',
      status: 'HEALTHY',
      checkCount: 1,
      openFindingsCount: 0,
      criticalCount: 0,
      lastDetectedAt: null,
    },
  ],
  recentFindings: [],
  queueHealth: {
    queuedRuns: 0,
    runningRuns: 0,
    failedRuns: 0,
  },
};

const mockChecks: readonly IntegrityCheckDto[] = [
  {
    id: 'inventory.core',
    version: 2,
    name: 'Inventory consistency',
    module: 'Inventory',
    category: 'BUSINESS',
    description: 'Cross-checks condition balances and movements.',
    invariant: 'Inventory projections agree with immutable movements.',
    defaultSeverity: 'ERROR',
    cost: 'MODERATE',
    supportedScopes: ['ORGANIZATION', 'MODULE'],
    schedule: 'NIGHTLY',
    repairKeys: [],
    requiredCapability: 'admin.integrity.view',
  },
  {
    id: 'reviews.projection',
    version: 2,
    name: 'Review and rating consistency',
    module: 'Reviews',
    category: 'PROJECTION',
    description: 'Checks rating projection drift.',
    invariant: 'Rating summaries agree with approved visible reviews.',
    defaultSeverity: 'WARNING',
    cost: 'LIGHT',
    supportedScopes: ['ORGANIZATION', 'MODULE'],
    schedule: 'NIGHTLY',
    repairKeys: ['REVIEW_RATINGS'],
    requiredCapability: 'admin.integrity.view',
  },
];

const mockFindings: readonly IntegrityFindingListItemDto[] = [
  {
    id: 'finding-1',
    summary: 'Rating summary drift detected',
    severity: 'WARNING',
    domain: 'Reviews',
    status: 'OPEN',
    code: 'RATING_SUMMARY_DRIFT',
    check_id: 'reviews.projection',
    check_version: 2,
    category: 'PROJECTION',
    confidence: 'HIGH',
    entity_type: 'catalog.product',
    entity_id: 'prod-12345678',
    description: 'Drift detected between reviews and cached summary.',
    details: { expected: '5 reviews', observed: '4 reviews' },
    first_detected_at: new Date().toISOString(),
    detected_at: new Date().toISOString(),
    last_detected_at: new Date().toISOString(),
    occurrence_count: 1,
    repair_reference: null,
    repairability: 'REBUILDABLE_PROJECTION',
    version: '1',
  },
];

describe('System Integrity UI components', () => {
  it('shows the affected product, observed evidence, and available rebuild action', () => {
    const finding = { ...mockFindings[0]!, events: [], repairs: [] };
    const html = renderToStaticMarkup(
      <FindingInvestigation finding={finding} canRepair canViewCosting onPreviewRepair={vi.fn()} />,
    );
    expect(html).toContain('/products/prod-12345678');
    expect(html).toContain('4 reviews');
    expect(html).toContain('Preview projection rebuild');

    const restricted = renderToStaticMarkup(
      <FindingInvestigation
        finding={{
          ...finding,
          domain: 'Finance',
          details: { restricted: true, observed: '1281 test amount' },
        }}
        canRepair={false}
        canViewCosting
        onPreviewRepair={vi.fn()}
      />,
    );
    expect(restricted).toContain('Detailed evidence requires access');
    expect(restricted).not.toContain('1281 test amount');
  });

  it('renders the repair target and distinguishes incomplete verification from a recurring discrepancy', () => {
    const preview = renderToStaticMarkup(
      <RepairPreview
        preview={{
          key: 'REVIEW_RATINGS',
          target: { scope: 'PRODUCT', entityId: 'product-123' },
          risk: 'LOW',
          description: 'Recalculate the rating summary.',
          effects: ['Updates the count and score.'],
          findingId: 'finding-1',
          findingVersion: 2,
          preconditions: [],
          verification: 'Run the Reviews check.',
        }}
      />,
    );
    expect(preview).toContain('/products/product-123');
    expect(preview).toContain('Run the Reviews check.');
    const receipt = { id: 'repair-1', status: 'VERIFICATION_FAILED', verificationRunId: 'run-1' };
    const incomplete = renderToStaticMarkup(
      <RepairOutcome receipt={{ ...receipt, verificationOutcome: 'CHECK_INCOMPLETE' }} />,
    );
    expect(incomplete).toContain('verification incomplete');
    expect(incomplete).toContain('/integrity?tab=scans&amp;run=run-1');
    const recurring = renderToStaticMarkup(
      <RepairOutcome receipt={{ ...receipt, verificationOutcome: 'STILL_DETECTED' }} />,
    );
    expect(recurring).toContain('discrepancy still detected');
  });
  it('groups catalog checks by their schedule and excludes manual-only checks', () => {
    const html = renderToStaticMarkup(
      <SettingsTab
        checks={[
          ...mockChecks,
          { ...mockChecks[0]!, id: 'finance.core', schedule: 'FREQUENT' },
          { ...mockChecks[0]!, id: 'customers.identity', schedule: 'FREQUENT' },
          { ...mockChecks[0]!, id: 'test.manual', schedule: 'MANUAL_ONLY' },
        ]}
        loading={false}
        unavailable={false}
        onRetry={vi.fn()}
      />,
    );

    const [hourly, nightly] = html.split('>Nightly</h3>');
    expect(hourly).toContain('finance.core');
    expect(hourly).toContain('customers.identity');
    expect(hourly).not.toContain('inventory.core');
    expect(nightly).toContain('inventory.core');
    expect(nightly).not.toContain('finance.core');
    expect(html).not.toContain('test.manual');
  });

  it('renders critical findings, queued scans, and stale and unrun checks together', () => {
    const html = renderToStaticMarkup(
      <OverviewTab
        overview={{
          ...mockOverview,
          findingsCounts: { ...mockOverview.findingsCounts, critical: 1, totalOpen: 1 },
          recentFindings: [{ ...mockFindings[0]!, severity: 'CRITICAL' }],
          queueHealth: { ...mockOverview.queueHealth, queuedRuns: 1 },
        }}
        loading={false}
        onRefresh={vi.fn()}
        onSelectTab={vi.fn()}
        onOpenFinding={vi.fn()}
      />,
    );

    expect(html).toContain('Data health');
    expect(html.toLowerCase()).toContain('critical findings');
    expect(html).toContain('0 running · 1 queued');
    expect(html).toContain('Check coverage');
    expect(html).toContain('Inventory consistency');
    expect(html).toContain('Review consistency');
    expect(html).toContain('Checks Catalog');
    expect(html.toLowerCase()).toContain('stale');
    expect(html.toLowerCase()).toContain('not run');
    expect(html).toContain('2026-10-05T12:00:00Z');
  });

  it('renders FindingsTab with responsive table, filters, and rebuildable badge', () => {
    const html = renderToStaticMarkup(
      <FindingsTab
        findings={mockFindings}
        totalItems={1}
        totalPages={1}
        currentPage={1}
        loading={false}
        checks={mockChecks}
        filters={{
          status: 'ALL',
          severity: 'ALL',
          module: 'ALL',
          checkId: 'ALL',
          repairableOnly: false,
          q: '',
        }}
        onFilterChange={vi.fn()}
        onPageChange={vi.fn()}
        onResetFilters={vi.fn()}
        onOpenFinding={vi.fn()}
        onStartRepair={vi.fn()}
        canRepair={true}
      />,
    );

    expect(html).toContain('Rating summary drift detected');
    expect(html).toContain('Rebuildable');
    expect(html).toContain('Reviews');
    expect(html).toContain('Investigate');
    expect(html).toContain('Rebuild');
  });

  it('renders ChecksTab with summary KPIs, cost badges, and authoritative invariant statements', () => {
    const html = renderToStaticMarkup(
      <ChecksTab
        checks={mockChecks}
        loading={false}
        canRunChecks={true}
        onRunSingleCheck={vi.fn()}
      />,
    );

    expect(html).toContain('Inventory consistency');
    expect(html).toContain('Review and rating consistency');
    expect(html).toContain('Inventory projections agree with immutable movements.');
    expect(html).toContain('MODERATE COST');
    expect(html).toContain('LIGHT COST');
    expect(html).toContain('Run Check');
  });

  it('renders RecoveryTab with rebuildable projection items and policy explanation', () => {
    const html = renderToStaticMarkup(
      <RecoveryTab
        repairableFindings={mockFindings}
        loading={false}
        onRefresh={vi.fn()}
        onStartRepair={vi.fn()}
        onOpenFinding={vi.fn()}
        canRepair={true}
      />,
    );

    expect(html).toContain('Authoritative Recovery Boundaries');
    expect(html).toContain('Pending Repairable Projections');
    expect(html).toContain('Preview rebuild');
    expect(html).toContain('Product prod-123');
  });

  it('authoritatively resolves entity links across business domains', () => {
    const orderLink = resolveEntityLink('orders.order', '11112222-3333-4444-5555-666677778888');
    expect(orderLink?.href).toBe('/orders?order=11112222-3333-4444-5555-666677778888');
    expect(orderLink?.label).toBe('Order 11112222…');

    const productLink = resolveEntityLink('catalog.product', 'prod-uuid-1234');
    expect(productLink?.href).toBe('/products/prod-uuid-1234');

    const customerLink = resolveEntityLink('customers.customer', 'cust-uuid-5678');
    expect(customerLink?.href).toBe('/customers?customer=cust-uuid-5678');

    const uncostedLink = resolveEntityLink('inventory.stock_position', 'pos-1234', {
      code: 'UNCOSTED_INVENTORY',
      canViewCosting: true,
    });
    expect(uncostedLink?.href).toBe('/costing/needs-valuation/pos-1234');
    expect(
      resolveEntityLink('costing.record', 'pos-1234', {
        code: 'HISTORICAL_COST_PENDING',
        canViewCosting: true,
      })?.href,
    ).toBe('/costing/needs-valuation/pos-1234');
  });
});
