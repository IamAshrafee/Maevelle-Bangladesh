import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ShopperPendingReviewItemDto } from '@maevelle/contracts';
import { accountReadCache } from '../account-read-cache';
import { PendingReviewsCard } from './pending-reviews-card';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
}));

const sampleItem: ShopperPendingReviewItemDto = {
  orderLineId: '00000000-0000-4000-8000-000000000201',
  orderId: '00000000-0000-4000-8000-000000000101',
  orderNumber: 'MV-10042',
  displayReference: 'ORD-BCDFGHJ',
  placedAt: '2026-12-20T10:00:00.000Z',
  deliveredAt: '2026-12-23T14:00:00.000Z',
  productId: '00000000-0000-4000-8000-000000000301',
  productHandle: 'silk-scrunchie',
  productTitle: 'Ivory Silk Scrunchie',
  variantLabel: 'Standard',
  thumbnailUrl: null,
};

describe('PendingReviewsCard', () => {
  beforeEach(() => {
    accountReadCache().clear();
  });

  it('renders nothing when no pending reviews are cached', () => {
    const html = renderToStaticMarkup(
      <PendingReviewsCard partition="acct-1" recheck={vi.fn()} />,
    );
    expect(html).toBe('');
  });

  it('renders delivered items awaiting review with Write a review action', () => {
    const cache = accountReadCache();
    cache.authorize('acct-1');
    cache.write('acct-1', 'reviews:pending', [sampleItem], cache.ticket());

    const html = renderToStaticMarkup(
      <PendingReviewsCard partition="acct-1" recheck={vi.fn()} />,
    );

    expect(html).toContain('Awaiting your review');
    expect(html).toContain('Ivory Silk Scrunchie');
    expect(html).toContain('Order ORD-BCDFGHJ');
    expect(html).toContain('Write a review');
    expect(html).toContain('1 piece delivered');
  });
});
