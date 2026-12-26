import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const authority = vi.hoisted(() => ({ status: 'checking', partition: 'private-owner' }));
vi.mock('@/lib/auth/use-shopper-authority', () => ({
  useShopperAuthority: () => ({ scope: authority, check: vi.fn() }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ prefetch: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

import { ShopperAccountAccess } from './shopper-account-access';

describe('account session checking', () => {
  it('keeps the account frame while withholding private content', () => {
    authority.status = 'checking';
    const renderPrivate = vi.fn(() => <p>Private account details</p>);
    const html = renderToStaticMarkup(
      <ShopperAccountAccess
        title="My Orders"
        purpose="see your orders"
        path="/account/orders"
        section="orders"
      >
        {renderPrivate}
      </ShopperAccountAccess>,
    );
    expect(html).toContain('Checking your session');
    expect(html).toContain('aria-label="Your account"');
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toContain('Private account details');
    expect(renderPrivate).not.toHaveBeenCalled();
  });

  it('does not show private content when the session check fails', () => {
    authority.status = 'unavailable';
    const renderPrivate = vi.fn(() => <p>Private account details</p>);
    const html = renderToStaticMarkup(
      <ShopperAccountAccess
        title="My Orders"
        purpose="see your orders"
        path="/account/orders"
        section="orders"
      >
        {renderPrivate}
      </ShopperAccountAccess>,
    );
    expect(html).toContain('Your account could not be checked');
    expect(renderPrivate).not.toHaveBeenCalled();
  });
});
