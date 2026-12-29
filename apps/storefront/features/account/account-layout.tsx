'use client';

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { cx } from '@/components/ui/classnames';
import {
  ArrowLeftIcon,
  HomeIcon,
  LogOutIcon,
  MailIcon,
  MapPinIcon,
  PersonIcon,
  ReceiptIcon,
  ShieldCheckIcon,
  SupportAgentIcon,
} from '@/components/ui/icons';
import { InlineTokenSkeleton } from '@/components/ui/inline-token-skeleton';
import { cartStore } from '@/features/cart/browser-runtime';
import { openStorefrontChat } from '@/features/chat/page-context';
import { wishlistStore } from '@/features/wishlist/wishlist-store';
import { accountPath, addressesPath, ordersPath, profilePath } from './account-routes';
import { shopperMonogram, useAccountShellSummary } from './use-account-summary';

const sections = [
  { id: 'overview', label: 'Overview', href: accountPath, Icon: HomeIcon },
  { id: 'orders', label: 'My Orders', href: ordersPath, Icon: ReceiptIcon },
  { id: 'addresses', label: 'Saved Addresses', href: addressesPath, Icon: MapPinIcon },
  { id: 'profile', label: 'Profile & Security', href: profilePath, Icon: ShieldCheckIcon },
] as const;

export type AccountSection = (typeof sections)[number]['id'];

export type AccountMobileHeaderOverride = {
  readonly mobileTitle?: string | undefined;
  readonly mobileBackHref?: string | undefined;
  readonly mobileBackLabel?: string | undefined;
  readonly mobileAction?: ReactNode;
};

/** Marks that a persistent `<AccountLayout>` is already mounted by the route layout. */
export const AccountFramePresenceContext = createContext(false);

export function useHasPersistentAccountFrame(): boolean {
  return useContext(AccountFramePresenceContext);
}

const AccountMobileHeaderSetterContext = createContext<
  ((override: AccountMobileHeaderOverride | null) => void) | null
>(null);

export function AccountMobileHeaderProvider({
  setOverride,
  children,
}: {
  readonly setOverride: (override: AccountMobileHeaderOverride | null) => void;
  readonly children: ReactNode;
}) {
  return (
    <AccountMobileHeaderSetterContext.Provider value={setOverride}>
      {children}
    </AccountMobileHeaderSetterContext.Provider>
  );
}

/**
 * Lets leaf account pages (e.g. OrderDetail preserving `?from=` filters) customize
 * the persistent mobile drill-down header without remounting `<AccountLayout>`.
 */
export function useAccountMobileHeader(override: AccountMobileHeaderOverride) {
  const setOverride = useContext(AccountMobileHeaderSetterContext);
  const { mobileTitle, mobileBackHref, mobileBackLabel, mobileAction } = override;
  useEffect(() => {
    if (!setOverride) return;
    setOverride({ mobileTitle, mobileBackHref, mobileBackLabel, mobileAction });
    return () => setOverride(null);
  }, [setOverride, mobileTitle, mobileBackHref, mobileBackLabel, mobileAction]);
}

export type AccountLayoutProps = {
  readonly section: AccountSection;
  readonly partition?: string | undefined;
  readonly mobileTitle?: string | undefined;
  readonly mobileBackHref?: string | undefined;
  readonly mobileBackLabel?: string | undefined;
  readonly mobileAction?: ReactNode;
  readonly children: ReactNode;
};

export function AccountLayout({
  section,
  partition,
  mobileTitle,
  mobileBackHref = accountPath,
  mobileBackLabel = 'Account',
  mobileAction,
  children,
}: AccountLayoutProps) {
  const summary = useAccountShellSummary(partition);
  const [signingOut, setSigningOut] = useState(false);
  const isHub = section === 'overview';
  const resolvedMobileTitle =
    mobileTitle ?? sections.find((entry) => entry.id === section)?.label ?? 'Account';
  const monogram = shopperMonogram(summary?.shopper.displayName);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await cartStore.signOutShopper();
      wishlistStore.signOut();
    } catch {
      // Session state remains authoritative via `useShopperAuthority`.
    } finally {
      setSigningOut(false);
    }
  }

  function badgeValue(id: AccountSection): number | null {
    if (!summary) return null;
    if (id === 'orders') {
      const value = summary.activeOrdersCount > 0 ? summary.activeOrdersCount : summary.ordersCount;
      return value > 0 ? value : null;
    }
    if (id === 'addresses') return summary.addressesCount > 0 ? summary.addressesCount : null;
    return null;
  }

  return (
    <main className="mx-auto min-h-[65svh] max-w-6xl px-4 pb-[calc(var(--storefront-bottom-clearance,5rem)+1.5rem)] pt-0 sm:px-6 lg:py-10 print:min-h-0 print:max-w-none print:p-0">
      <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:items-start lg:gap-10 print:block">
        {/* Desktop Editorial Concierge Left Rail */}
        <aside className="hidden lg:sticky lg:top-[6.25rem] lg:block lg:self-start print:hidden">
          <div className="rounded-2xl border border-border-subtle bg-surface-container-lowest p-4">
            {/* Compact Shopper Identity Header */}
            <div className="mb-4 flex items-center gap-3 border-b border-border-subtle px-2 pb-4">
              <div
                aria-hidden="true"
                className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-subtle font-serif text-body-md font-semibold text-primary"
              >
                {monogram ?? <PersonIcon size={18} />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-body-md font-semibold text-on-surface">
                  {summary?.shopper.displayName ? (
                    summary.shopper.displayName
                  ) : (
                    <InlineTokenSkeleton preset="name" widthClassName="w-[12ch]" />
                  )}
                </p>
                <p className="truncate text-caption text-on-surface-variant">
                  {summary?.shopper.email ? (
                    summary.shopper.email
                  ) : (
                    <InlineTokenSkeleton preset="label" widthClassName="w-[16ch]" />
                  )}
                </p>
              </div>
            </div>

            {/* Primary Navigation (prefetch empty shells for instant portal switching) */}
            <nav aria-label="Your account">
              <ul className="space-y-1">
                {sections.map(({ id, label, href, Icon }) => {
                  const active = section === id;
                  const count = badgeValue(id);
                  const isActiveCount = id === 'orders' && (summary?.activeOrdersCount ?? 0) > 0;
                  return (
                    <li key={id}>
                      <Link
                        href={href}
                        prefetch={true}
                        aria-current={active ? 'location' : undefined}
                        className={cx(
                          'flex min-h-11 items-center justify-between gap-2 rounded-xl px-3 text-body-sm transition-colors duration-150 press-row focus-visible:outline-2 focus-visible:outline-focus',
                          active
                            ? 'bg-primary-subtle font-semibold text-primary'
                            : 'font-medium text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface',
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          <Icon size={17} className={active ? 'text-primary' : 'text-on-surface-variant'} />
                          <span className="truncate">{label}</span>
                        </span>
                        {count !== null && (
                          <span
                            className={cx(
                              'inline-flex min-w-[1.5rem] items-center justify-center rounded-full px-1.5 py-0.5 text-label-sm font-semibold tabular-nums leading-none',
                              isActiveCount
                                ? 'bg-primary text-on-primary'
                                : active
                                  ? 'bg-surface-container-lowest/80 text-primary'
                                  : 'bg-surface-container text-on-surface-variant',
                            )}
                          >
                            {count}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>

            {/* Quiet Account Utilities */}
            <div className="mt-4 space-y-1 border-t border-border-subtle pt-3">
              <button
                type="button"
                onClick={() => openStorefrontChat()}
                className="flex min-h-10 w-full items-center gap-2.5 rounded-xl px-3 text-body-sm font-medium text-on-surface-variant transition-colors duration-150 press-row hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-focus"
              >
                <SupportAgentIcon size={17} />
                <span>Need help?</span>
              </button>
              <Link
                href="/contact"
                className="flex min-h-10 w-full items-center gap-2.5 rounded-xl px-3 text-body-sm font-medium text-on-surface-variant transition-colors duration-150 press-row hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-focus"
              >
                <MailIcon size={17} />
                <span>Contact Us</span>
              </Link>
              {partition && (
                <button
                  type="button"
                  disabled={signingOut}
                  onClick={() => void handleSignOut()}
                  className="flex min-h-10 w-full items-center gap-2.5 rounded-xl px-3 text-body-sm font-medium text-on-surface-variant transition-colors duration-150 press-row hover:bg-error-container/50 hover:text-danger disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-focus"
                >
                  <LogOutIcon size={17} />
                  <span>{signingOut ? 'Signing out…' : 'Sign out'}</span>
                </button>
              )}
            </div>
          </div>
        </aside>

        {/* Main Editorial Canvas */}
        <div className={cx('min-w-0', isHub ? 'pt-5 lg:pt-0' : 'pt-0')}>
          {/* Mobile Sub-Route Compact Drill-Down Header */}
          {!isHub && (
            <div className="-mx-4 mb-5 flex min-h-12 items-center justify-between gap-2 border-b border-border-subtle bg-surface/95 px-2.5 sm:-mx-6 sm:px-4 lg:hidden print:hidden">
              <Link
                href={mobileBackHref}
                prefetch={true}
                aria-label={`Back to ${mobileBackLabel}`}
                className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-2 text-body-sm font-semibold text-primary press-link focus-visible:outline-2 focus-visible:outline-focus"
              >
                <ArrowLeftIcon size={17} />
                <span>{mobileBackLabel}</span>
              </Link>
              <span className="min-w-0 truncate text-center text-body-sm font-semibold text-on-surface">
                {resolvedMobileTitle}
              </span>
              <div className="flex min-w-11 shrink-0 items-center justify-end">
                {mobileAction}
              </div>
            </div>
          )}
          <div className="min-w-0 max-w-4xl print:max-w-none">{children}</div>
        </div>
      </div>
    </main>
  );
}
