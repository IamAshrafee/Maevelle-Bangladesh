import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { OverviewTab } from '../components/integrity/overview-tab';
import { FindingsTab } from '../components/integrity/findings-tab';
import { ChecksTab } from '../components/integrity/checks-tab';
import { RecoveryTab } from '../components/integrity/recovery-tab';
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
  overallStatus: 'HEALTHY_IN_COMPLETED_CHECKS',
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
  it('renders OverviewTab with authoritative health state, metrics cards, and modules', () => {
    const html = renderToStaticMarkup(
      <OverviewTab
        overview={mockOverview}
        loading={false}
        onRefresh={vi.fn()}
        onSelectTab={vi.fn()}
        onOpenFinding={vi.fn()}
        onOpenLauncher={vi.fn()}
        canRunChecks={true}
      />,
    );

    expect(html.toLowerCase()).toContain('verified consistent in completed checks');
    expect(html).toContain('1420 records evaluated');
    expect(html).toContain('Inventory');
    expect(html).toContain('Reviews');
    expect(html).toContain('Checks Catalog');
    expect(html).toContain('Open Findings');
    expect(html).toContain('not run');
    expect(html).not.toContain('All platform integrity checks completed');
    expect(html).not.toContain('Clean record');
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
        onStartRepairFromListItem={vi.fn()}
        onOpenFinding={vi.fn()}
        canRepair={true}
      />,
    );

    expect(html).toContain('Authoritative Recovery Boundaries');
    expect(html).toContain('Pending Repairable Projections');
    expect(html).toContain('Rebuild &amp; Verify');
    expect(html).toContain('Product prod-123');
  });

  it('authoritatively resolves entity links across business domains', () => {
    const orderLink = resolveEntityLink('orders.order', '11112222-3333-4444-5555-666677778888');
    expect(orderLink?.href).toBe('/orders?order=11112222-3333-4444-5555-666677778888');
    expect(orderLink?.label).toBe('Order 11112222…');

    const productLink = resolveEntityLink('catalog.product', 'prod-uuid-1234');
    expect(productLink?.href).toBe('/products?product=prod-uuid-1234');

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
