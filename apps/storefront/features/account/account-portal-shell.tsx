'use client';

import { useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import {
  ShopperAuthorityProvider,
  useShopperAuthority,
} from '@/lib/auth/use-shopper-authority';
import {
  AccountFramePresenceContext,
  AccountLayout,
  AccountMobileHeaderProvider,
  type AccountMobileHeaderOverride,
  type AccountSection,
} from './account-layout';
import { accountPath, addressesPath, ordersPath, profilePath } from './account-routes';

export type AccountPortalRouteMeta = {
  readonly section: AccountSection;
  readonly mobileTitle: string;
  readonly mobileBackHref: string;
  readonly mobileBackLabel: string;
};

/**
 * Resolves persistent portal chrome metadata for authenticated shopper routes.
 * Returns `null` for standalone auth flows (`/account/verify`, `/account/reset-password`,
 * `/account/profile/email`) so they never render account sidebar chrome.
 */
export function resolveAccountPortalRoute(pathname: string | null): AccountPortalRouteMeta | null {
  if (!pathname) return null;
  const normalized = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  if (normalized === accountPath) {
    return {
      section: 'overview',
      mobileTitle: 'Account',
      mobileBackHref: accountPath,
      mobileBackLabel: 'Account',
    };
  }
  if (normalized === ordersPath) {
    return {
      section: 'orders',
      mobileTitle: 'My Orders',
      mobileBackHref: accountPath,
      mobileBackLabel: 'Account',
    };
  }
  if (normalized.startsWith(`${ordersPath}/`)) {
    return {
      section: 'orders',
      mobileTitle: 'Order details',
      mobileBackHref: ordersPath,
      mobileBackLabel: 'My Orders',
    };
  }
  if (normalized === addressesPath) {
    return {
      section: 'addresses',
      mobileTitle: 'Saved Addresses',
      mobileBackHref: accountPath,
      mobileBackLabel: 'Account',
    };
  }
  if (normalized === profilePath) {
    return {
      section: 'profile',
      mobileTitle: 'Profile & Security',
      mobileBackHref: accountPath,
      mobileBackLabel: 'Account',
    };
  }
  return null;
}

export function isAccountPortalRoute(pathname: string | null): boolean {
  return resolveAccountPortalRoute(pathname) !== null;
}

function AccountPortalFrame({ children }: { readonly children: ReactNode }) {
  const pathname = usePathname();
  const { scope, accountLayoutKnown } = useShopperAuthority();
  const [headerOverride, setHeaderOverride] = useState<AccountMobileHeaderOverride | null>(null);

  const routeMeta = resolveAccountPortalRoute(pathname);
  // Only render the persistent checking shell automatically on deep links once this tab
  // has already seen an authenticated session (`accountLayoutKnown`), avoiding a sidebar
  // flash for signed-out guests landing cold on `/account/orders`, `/addresses`, or `/profile`.
  const showPersistentFrame =
    routeMeta !== null &&
    (scope.status === 'account' || (scope.status === 'checking' && accountLayoutKnown));

  if (!showPersistentFrame || !routeMeta) {
    return <>{children}</>;
  }

  return (
    <AccountFramePresenceContext.Provider value={true}>
      <AccountMobileHeaderProvider setOverride={setHeaderOverride}>
        <AccountLayout
          section={routeMeta.section}
          partition={scope.status === 'account' ? scope.partition : undefined}
          mobileTitle={headerOverride?.mobileTitle ?? routeMeta.mobileTitle}
          mobileBackHref={headerOverride?.mobileBackHref ?? routeMeta.mobileBackHref}
          mobileBackLabel={headerOverride?.mobileBackLabel ?? routeMeta.mobileBackLabel}
          mobileAction={headerOverride?.mobileAction}
        >
          {children}
        </AccountLayout>
      </AccountMobileHeaderProvider>
    </AccountFramePresenceContext.Provider>
  );
}

/**
 * Persistent Account Portal boundary mounted by `app/(storefront)/account/layout.tsx`.
 * Keeps shopper session authority and the desktop/mobile navigation shell mounted across
 * all portal tab transitions.
 */
export function AccountPortalShell({ children }: { readonly children: ReactNode }) {
  return (
    <ShopperAuthorityProvider>
      <AccountPortalFrame>{children}</AccountPortalFrame>
    </ShopperAuthorityProvider>
  );
}
