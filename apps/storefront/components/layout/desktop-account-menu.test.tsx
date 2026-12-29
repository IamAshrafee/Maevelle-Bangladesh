import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const authState = vi.hoisted(() => ({ status: 'guest' as 'guest' | 'account', partition: 'A'.repeat(43) }));
const summaryState = vi.hoisted(() => ({
  value: undefined as
    | {
        shopper: { displayName: string; email: string };
        ordersCount: number;
        activeOrdersCount: number;
        addressesCount: number;
      }
    | undefined,
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/shop',
}));
vi.mock('@/lib/auth/use-shopper-authority', () => ({
  useShopperAuthority: () => ({
    scope:
      authState.status === 'account'
        ? { status: 'account', partition: authState.partition }
        : { status: 'guest' },
    check: vi.fn(),
    revalidating: false,
    accountLayoutKnown: authState.status === 'account',
  }),
}));
vi.mock('@/features/account/use-account-summary', () => ({
  shopperMonogram: (name?: string | null) =>
    name ? name.split(' ').map((p) => p[0]).join('').toUpperCase() : null,
  useAccountShellSummary: () => summaryState.value,
}));

import { DesktopAccountMenu } from './desktop-account-menu';

describe('DesktopAccountMenu', () => {
  it('reserves constant slot width and renders monogram + active-order indicator', () => {
    authState.status = 'account';
    summaryState.value = {
      shopper: { displayName: 'Nadia Rahman', email: 'nadia@example.com' },
      ordersCount: 4,
      activeOrdersCount: 2,
      addressesCount: 1,
    };

    const html = renderToStaticMarkup(<DesktopAccountMenu isCurrent={false} />);
    expect(html).toContain('w-[96px]');
    expect(html).toContain('NR');
    expect(html).toContain('aria-label="Your account, 2 active orders"');
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-expanded="false"');
  });

  it('uses compact slot width and omits active count when none are active', () => {
    summaryState.value = {
      shopper: { displayName: 'Amina', email: 'amina@example.com' },
      ordersCount: 1,
      activeOrdersCount: 0,
      addressesCount: 1,
    };

    const html = renderToStaticMarkup(<DesktopAccountMenu compact isCurrent />);
    expect(html).toContain('w-[88px]');
    expect(html).toContain('aria-label="Your account"');
    expect(html).not.toContain('active order');
  });
});
