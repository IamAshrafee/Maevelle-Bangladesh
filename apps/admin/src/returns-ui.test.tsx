import * as React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

import { ReturnsKpiStrip } from '../components/returns/returns-kpi-strip';
import { ReturnsTable } from '../components/returns/returns-table';
import { formatReturnReason, getReturnReasonDescription } from '../components/returns/types';
import type { ReturnCaseListItem } from '../components/returns/types';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/returns',
  useSearchParams: () => new URLSearchParams(),
}));

describe('Returns UI Components & Types', () => {
  it('formats return reasons and descriptions properly', () => {
    expect(formatReturnReason('CUSTOMER_CHANGED_MIND')).toBe('Customer Changed Mind');
    expect(formatReturnReason('DEFECTIVE')).toBe('Defective / Quality Problem');
    expect(formatReturnReason('WRONG_SIZE')).toBe('Wrong Size / Fit Issue');
    expect(formatReturnReason('COURIER_FAILURE')).toBe('Courier Delivery Failure');
    expect(getReturnReasonDescription('DEFECTIVE')).toContain('stitching error');
  });

  it('renders ReturnsKpiStrip for Customer Returns with correct milestone cards', () => {
    const html = renderToStaticMarkup(
      <ReturnsKpiStrip
        activeTab="CUSTOMER_RETURN"
        totalCount={42}
        openCount={15}
        pendingAuthCount={6}
        inTransitCount={4}
        awaitingReceiptCount={3}
        awaitingInspectionCount={2}
        resolvedCount={27}
        activeQueue="ALL"
        onSelectQueue={vi.fn()}
      />,
    );

    expect(html).toContain('Total Returns');
    expect(html).toContain('42');
    expect(html).toContain('15 open');
    expect(html).toContain('Awaiting Authorization');
    expect(html).toContain('6');
    expect(html).toContain('Awaiting Check-in');
    expect(html).toContain('3');
    expect(html).toContain('Pending Inspection');
    expect(html).toContain('2');
    expect(html).toContain('Resolved Cases');
    expect(html).toContain('27');
  });

  it('renders ReturnsKpiStrip for RTO with RTO milestone cards', () => {
    const html = renderToStaticMarkup(
      <ReturnsKpiStrip
        activeTab="RTO"
        totalCount={18}
        openCount={5}
        pendingAuthCount={0}
        inTransitCount={3}
        awaitingReceiptCount={2}
        awaitingInspectionCount={0}
        resolvedCount={13}
        activeQueue="ALL"
        onSelectQueue={vi.fn()}
      />,
    );

    expect(html).toContain('Total RTO Cases');
    expect(html).toContain('18');
    expect(html).toContain('Reverse In Transit');
    expect(html).toContain('3');
    expect(html).toContain('Awaiting Check-in');
  });

  it('renders ReturnsTable with empty state when no cases match', () => {
    const html = renderToStaticMarkup(
      <ReturnsTable
        cases={[]}
        loading={false}
        activeTab="CUSTOMER_RETURN"
        onSelectCase={vi.fn()}
        onClearFilters={vi.fn()}
      />,
    );

    expect(html).toContain('No customer returns found');
    expect(html).toContain('Clear Filters');
  });

  it('renders ReturnsTable with case rows and customer data', () => {
    const mockCase: ReturnCaseListItem = {
      id: 'ret-001',
      return_number: 'RET-2026-0001',
      case_type: 'CUSTOMER_RETURN',
      case_status: 'OPEN',
      authorization_status: 'APPROVED',
      transport_status: 'IN_TRANSIT',
      receipt_status: 'NOT_RECEIVED',
      inspection_status: 'PENDING',
      commercial_resolution_status: 'REFUND_PENDING',
      version: '2',
      created_at: '2026-11-18T10:00:00Z',
      order_id: 'ord-101',
      order_number: 'ORD-54321',
      customer_name: 'Sadia Rahman',
      customer_phone: '+8801712345678',
      reason_code: 'WRONG_SIZE',
    };

    const html = renderToStaticMarkup(
      <ReturnsTable
        cases={[mockCase]}
        loading={false}
        activeTab="CUSTOMER_RETURN"
        onSelectCase={vi.fn()}
      />,
    );

    expect(html).toContain('RET-2026-0001');
    expect(html).toContain('ORD-54321');
    expect(html).toContain('Sadia Rahman');
    expect(html).toContain('+8801712345678');
    expect(html).toContain('Wrong Size / Fit Issue');
    expect(html).toContain('Open');
    expect(html).toContain('Inspect');
  });
});
