import type { CustomerDetailDto } from '@maevelle/contracts';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

import { CustomerDirectoryKpis } from '../components/customers/customer-directory-kpis';
import { CustomerMetricsStrip } from '../components/customers/customer-metrics-strip';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/customers',
  useSearchParams: () => new URLSearchParams(),
}));

describe('Customer Directory UI Components', () => {
  it('renders CustomerDirectoryKpis with accurate formatted numbers and labels', () => {
    const mockAnalytics = {
      totalCustomers: 1250,
      verifiedCustomers: 1100,
      unlinkedChannelContacts: 45,
      openDuplicateCandidates: 6,
      openFollowUps: 2,
      overdueFollowUps: 1,
      identityCoveragePercent: 88,
      commerce: {
        firstTimeBuyers: 800,
        repeatBuyers: 450,
        repeatBuyerRatePercent: 36,
        completedOrderCount: 3100,
        completedRevenueBdt: '1250000.0000',
        completedRefundsBdt: '15000.0000',
        netCompletedRevenueBdt: '1235000.0000',
        averageOrderValueBdt: '398.3871',
        averageCompletedOrdersPerBuyer: 2.48,
      },
      acquisitionCohorts: [],
      lifecycleDistribution: [],
      sourceDistribution: [],
      dataQuality: {
        missingContactCount: 15,
        unverifiedContactCount: 135,
        profilesWithoutOwnerCount: 400,
      },
    };

    const html = renderToStaticMarkup(
      <CustomerDirectoryKpis
        activeQueue="ALL"
        onSelectQueue={vi.fn()}
        totalCount={1250}
        analytics={mockAnalytics}
      />,
    );

    // Should render all 4 core KPI titles
    expect(html).toContain('Total Customers');
    expect(html).toContain('Repeat Buyers');
    expect(html).toContain('Net Commerce');
    expect(html).toContain('Review &amp; Flags');

    // Should format numbers
    expect(html).toContain('1,250');
    expect(html).toContain('450');
    expect(html).toContain('36% retention');

    // Should indicate active queue tab
    expect(html).toContain('bg-primary/5');
  });

  it('renders loading skeleton when analytics are loading', () => {
    const html = renderToStaticMarkup(
      <CustomerDirectoryKpis activeQueue="ALL" onSelectQueue={vi.fn()} loading={true} />,
    );

    expect(html).toContain('animate-pulse');
  });

  it('renders CustomerMetricsStrip with design system stats and monetary formatting', () => {
    const mockCustomer: CustomerDetailDto = {
      id: 'cust_123',
      displayName: 'Rahim Ahmed',
      customerNumber: 'CUST-001',
      status: 'ACTIVE',
      createdAt: '2025-01-01T00:00:00.000Z',
      version: 1,
      firstSource: 'STOREFRONT',
      latestSource: 'STOREFRONT',
      addresses: [],
      phones: [],
      emails: [],
      tags: [],
      notes: [],
      restrictions: [],
      commerceMetrics: {
        lifetimeOrderValue: '12500.00',
        totalOrders: 5,
        deliveredOrders: 4,
        cancelledOrders: 1,
        collectedAmount: '12500.00',
        outstandingAmount: '0.00',
        refundedAmount: '0.00',
        averageOrderValue: '2500.00',
        lastOrderAt: '2025-06-01T12:00:00.000Z',
        activeOrders: 0,
      },
    };

    const html = renderToStaticMarkup(<CustomerMetricsStrip customer={mockCustomer} />);

    expect(html).toContain('Lifetime Spend');
    expect(html).toContain('Total Orders');
    expect(html).toContain('Collected');
    expect(html).toContain('Outstanding');
    expect(html).toContain('Avg Order Value');
    expect(html).toContain('Latest Order');
    expect(html).toContain('4 delivered');
    expect(html).toContain('1 cancelled');
  });
});
