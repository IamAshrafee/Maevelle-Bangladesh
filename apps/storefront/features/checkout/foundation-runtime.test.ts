import { describe, expect, it, vi } from 'vitest';
import { EMPTY_CART_SNAPSHOT } from '@/features/cart/types';

const getSnapshot = vi.hoisted(() => vi.fn());
vi.mock('@/features/cart/browser-runtime', () => ({ cartStore: { getSnapshot } }));

import { startReview } from './foundation-runtime';

describe('cart checkout handoff', () => {
  it('rejects a bag issue that appears before checkout initiation', async () => {
    getSnapshot.mockReturnValue({
      ...EMPTY_CART_SNAPSHOT,
      mode: 'ready',
      owner: 'guest',
      confirmed: {
        id: 'cart',
        intentRevision: '1',
        lines: [{ variantId: 'v', productHandle: 'dress' }],
        commerceReview: { merchandiseReady: true },
      },
      issue: {
        code: 'NETWORK_UNAVAILABLE',
        message: 'Check your bag',
        recovery: 'refresh',
        retryAt: 0,
      },
    });
    await expect(
      startReview({ kind: 'CART', cartId: 'cart', cartRevision: '1' }, {}),
    ).rejects.toMatchObject({ code: 'SOURCE_INELIGIBLE' });
  });
});
