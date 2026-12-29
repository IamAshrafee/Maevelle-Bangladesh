import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const authority = vi.hoisted(() => ({ status: 'account', partition: 'A'.repeat(43) }));
vi.mock('@/lib/auth/use-shopper-authority', () => ({
  useShopperAuthority: () => ({ scope: authority, check: vi.fn(), revalidating: false, accountLayoutKnown: true }),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/account/orders',
  useRouter: () => ({ prefetch: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

import { AccountFramePresenceContext } from './account-layout';
import { isAccountPortalRoute, resolveAccountPortalRoute } from './account-portal-shell';
import { ShopperAccountAccess } from './shopper-account-access';

describe('account portal shell routing & deduplication', () => {
  it('matches portal routes and excludes standalone auth confirmation flows', () => {
    expect(resolveAccountPortalRoute('/account')?.section).toBe('overview');
    expect(resolveAccountPortalRoute('/account/orders')?.section).toBe('orders');
    expect(resolveAccountPortalRoute('/account/orders/01950000-0000-7000-8000-000000000001')).toMatchObject({
      section: 'orders',
      mobileTitle: 'Order details',
      mobileBackHref: '/account/orders',
      mobileBackLabel: 'My Orders',
    });
    expect(resolveAccountPortalRoute('/account/addresses')?.section).toBe('addresses');
    expect(resolveAccountPortalRoute('/account/profile')?.section).toBe('profile');

    expect(isAccountPortalRoute('/account/verify')).toBe(false);
    expect(isAccountPortalRoute('/account/reset-password')).toBe(false);
    expect(isAccountPortalRoute('/account/profile/email')).toBe(false);
    expect(isAccountPortalRoute('/shop')).toBe(false);
  });

  it('does not render a nested AccountLayout when inside the persistent portal frame', () => {
    const html = renderToStaticMarkup(
      <AccountFramePresenceContext.Provider value={true}>
        <ShopperAccountAccess
          title="My Orders"
          purpose="see your orders"
          path="/account/orders"
          section="orders"
        >
          {() => <div data-testid="inner">Orders content</div>}
        </ShopperAccountAccess>
      </AccountFramePresenceContext.Provider>,
    );
    expect(html).toContain('Orders content');
    expect(html).not.toContain('aria-label="Your account"');
    expect(html).not.toContain('<aside');
  });

  it('keeps the checking skeleton content-only when inside the persistent portal frame', () => {
    authority.status = 'checking';
    const html = renderToStaticMarkup(
      <AccountFramePresenceContext.Provider value={true}>
        <ShopperAccountAccess
          title="My Orders"
          purpose="see your orders"
          path="/account/orders"
          section="orders"
        >
          {() => <p>Private</p>}
        </ShopperAccountAccess>
      </AccountFramePresenceContext.Provider>,
    );
    expect(html).toContain('Checking your session');
    expect(html).toContain('hidden font-serif');
    expect(html).not.toContain('aria-label="Your account"');
    expect(html).not.toContain('<aside');
    expect(html).not.toContain('Private');
  });
});
