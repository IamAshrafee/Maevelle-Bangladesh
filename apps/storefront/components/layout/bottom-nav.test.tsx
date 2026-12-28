import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { BottomNav } from './bottom-nav';

const wishlist = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({ usePathname: () => '/shop' }));
vi.mock('@/features/wishlist/use-wishlist', () => ({ useWishlistSummary: wishlist }));
vi.mock('@/features/wishlist/components/wishlist-drawer', () => ({
  preloadWishlistDrawer: vi.fn(),
  WishlistDrawer: () => null,
}));

describe('Mobile navigation Wishlist count', () => {
  it.each([
    ['guest', 0, '0 saved products', undefined],
    ['guest', 1, '1 saved product', '1'],
    ['account', 100, '100 saved products', '99+'],
    ['resolving', 42, 'count unavailable', undefined],
    ['expired', 42, 'count unavailable', undefined],
  ])(
    'keeps the badge and accessible label consistent in %s with count %i',
    (mode, count, label, badge) => {
      wishlist.mockReturnValue({ mode, count });

      const html = renderToStaticMarkup(<BottomNav />);
      const button = html.match(/<button[^>]+aria-label="Wishlist,[^>]+>[\s\S]*?<\/button>/)?.[0];

      expect(button).toContain(`aria-label="Wishlist, ${label}"`);
      expect(button?.includes('data-count-badge')).toBe(badge !== undefined);
      const badgeValue = button?.match(
        /<span[^>]+data-count-badge[^>]*>[\s\S]*?<span class="sr-only">([^<]+)<\/span>/,
      )?.[1];
      expect(badgeValue).toBe(badge);
    },
  );
});
