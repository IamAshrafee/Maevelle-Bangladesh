import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ShopperProductPurchaseContextDto } from '@maevelle/contracts';
import { accountReadCache } from '@/features/account/account-read-cache';
import { PdpPurchaseBadge } from './pdp-purchase-badge';

const authorityState = vi.hoisted(() => ({
  scope: { status: 'guest' } as { status: 'guest' } | { status: 'account'; partition: string },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('@/lib/auth/use-shopper-authority', () => ({
  useShopperAuthority: () => ({
    scope: authorityState.scope,
    check: vi.fn(),
  }),
}));

describe('PdpPurchaseBadge', () => {
  const productId = '00000000-0000-4000-8000-000000000301';

  beforeEach(() => {
    accountReadCache().clear();
    authorityState.scope = { status: 'guest' };
  });

  it('renders nothing for guests', () => {
    const html = renderToStaticMarkup(<PdpPurchaseBadge productId={productId} />);
    expect(html).toBe('');
  });

  it('renders nothing when signed-in shopper has not purchased the product', () => {
    authorityState.scope = { status: 'account', partition: 'acct-1' };
    const html = renderToStaticMarkup(<PdpPurchaseBadge productId={productId} />);
    expect(html).toBe('');
  });

  it('shows order date, View order link, and Write a review CTA for eligible delivered purchase', () => {
    const partition = 'acct-1';
    authorityState.scope = { status: 'account', partition };
    const ctx: ShopperProductPurchaseContextDto = {
      hasPurchased: true,
      latestOrder: {
        id: '00000000-0000-4000-8000-000000000101',
        number: 'MV-10042',
        displayReference: 'ORD-BCDFGHJ',
        placedAt: '2026-12-20T10:00:00.000Z',
        orderLineId: '00000000-0000-4000-8000-000000000201',
        isDeliveredOrDispatched: true,
      },
      canReview: true,
      existingReviewId: null,
      reviewStatus: null,
    };
    const cache = accountReadCache();
    cache.authorize(partition);
    cache.write(partition, `pdp-purchase:${productId}`, ctx, cache.ticket());

    const html = renderToStaticMarkup(<PdpPurchaseBadge productId={productId} />);

    expect(html).toContain('You ordered this on');
    expect(html).toContain('View order');
    expect(html).toContain('Write a review');
  });

  it('shows moderation status when an active review already exists', () => {
    const partition = 'acct-2';
    authorityState.scope = { status: 'account', partition };
    const ctx: ShopperProductPurchaseContextDto = {
      hasPurchased: true,
      latestOrder: {
        id: '00000000-0000-4000-8000-000000000102',
        number: 'MV-10099',
        displayReference: 'ORD-MNPQRTV',
        placedAt: '2026-12-18T10:00:00.000Z',
        orderLineId: '00000000-0000-4000-8000-000000000202',
        isDeliveredOrDispatched: true,
      },
      canReview: false,
      existingReviewId: '00000000-0000-4000-8000-000000000901',
      reviewStatus: 'APPROVED',
    };
    const cache = accountReadCache();
    cache.authorize(partition);
    cache.write(partition, `pdp-purchase:${productId}`, ctx, cache.ticket());

    const html = renderToStaticMarkup(<PdpPurchaseBadge productId={productId} />);

    expect(html).toContain('You ordered this on');
    expect(html).toContain('Published');
    expect(html).not.toContain('Write a review');
  });
});
