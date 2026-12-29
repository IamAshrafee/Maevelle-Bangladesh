'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import { safeAccountReturn } from '@/features/account/account-routes';
import { BottomNavGlass } from '@/components/layout/bottom-nav-glass';
import { BottomNavSelection } from '@/components/layout/bottom-nav-selection';
import { CountBadge } from '@/components/ui/badge';
import { cx } from '@/components/ui/classnames';
import { GridIcon, HeartIcon, PersonIcon, StorefrontIcon } from '@/components/ui/icons';
import { preloadWishlistDrawer, WishlistDrawer } from '@/features/wishlist/components/wishlist-drawer';
import { useWishlistSummary } from '@/features/wishlist/use-wishlist';
import { usePendingFlightCount } from '@/components/commerce/fly-to-target';

const tabs = [
  { id: 'shop', label: 'Shop', href: '/shop', Icon: StorefrontIcon, offset: 'translate-x-0' },
  {
    id: 'categories',
    label: 'Categories',
    href: '/categories',
    Icon: GridIcon,
    offset: 'translate-x-full',
  },
  { id: 'wishlist', label: 'Wishlist', Icon: HeartIcon, offset: 'translate-x-[200%]' },
  {
    id: 'account',
    label: 'Account',
    href: '/account',
    Icon: PersonIcon,
    offset: 'translate-x-[300%]',
  },
] as const;

type TabId = (typeof tabs)[number]['id'];

export type BottomNavProps = {
  activeTab?: TabId | undefined;
  className?: string | undefined;
  onTabClick?: ((tab: TabId) => void) | undefined;
  placement?: 'dock' | 'inline' | undefined;
  responsive?: boolean | undefined;
};

function getCurrentTab(pathname: string): TabId | undefined {
  if (pathname === '/' || pathname === '/shop') return 'shop';
  if (/^\/categories(?:\/|$)/.test(pathname)) return 'categories';
  if (/^\/wishlist(?:\/|$)/.test(pathname)) return 'wishlist';
  if (/^\/account(?:\/|$)/.test(pathname)) return 'account';
  if (/^\/(collections|new-arrivals|sale|search)(?:\/|$)/.test(pathname)) return 'shop';
}

export function BottomNav({
  activeTab,
  className,
  onTabClick,
  placement = 'dock',
  responsive = true,
}: BottomNavProps) {
  const pathname = usePathname();
  const { count: wishlistCount, mode: wishlistMode } = useWishlistSummary();
  const pendingWishlistArrivals = usePendingFlightCount('wishlist');
  const [wishlistOpen, setWishlistOpen] = useState(false);

  useEffect(() => {
    setWishlistOpen(false);
  }, [pathname]);
  useEffect(() => {
    const closeOnPopState = () => setWishlistOpen(false);
    window.addEventListener('popstate', closeOnPopState, { passive: true });
    return () => window.removeEventListener('popstate', closeOnPopState);
  }, []);
  useEffect(() => {
    if (!responsive) return;
    const desktop = window.matchMedia('(min-width: 1024px)');
    const closeOnDesktop = () => {
      if (desktop.matches) setWishlistOpen(false);
    };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, [responsive]);

  if (pathname?.startsWith('/products') || pathname === '/cart') {
    return null;
  }

  const currentTab = activeTab ?? getCurrentTab(pathname ?? '');
  const selectedTab = wishlistOpen ? 'wishlist' : currentTab;
  const selection = tabs.find(({ id }) => id === selectedTab);
  const availableCount =
    wishlistMode === 'resolving' || wishlistMode === 'expired' ? undefined : wishlistCount;
  const displayCount =
    availableCount === undefined ? undefined : Math.max(0, availableCount - pendingWishlistArrivals);
  const wishlistLabel =
    availableCount === undefined
      ? 'Wishlist, count unavailable'
      : `Wishlist, ${availableCount} saved ${availableCount === 1 ? 'product' : 'products'}`;
  const returnTarget =
    pathname && pathname !== '/account' && !pathname.startsWith('/account/')
      ? safeAccountReturn(pathname)
      : undefined;
  const accountHref = returnTarget
    ? `/account?returnTo=${encodeURIComponent(returnTarget)}`
    : '/account';

  return (
    <>
      <nav
        aria-label={placement === 'inline' ? 'Mobile navigation preview' : 'Mobile navigation'}
        className={cx(
          'mx-auto w-full max-w-md px-2 min-[360px]:px-3',
          responsive && 'lg:hidden',
          className,
        )}
      >
        <BottomNavGlass>
          <div className="relative grid grid-cols-4">
            <BottomNavSelection offset={selection?.offset} />
            {tabs.map((tab) => {
              const selected = tab.id === selectedTab;
              const tabClass = cx(
                'relative flex min-h-12 min-w-0 select-none flex-col items-center justify-center gap-0.5 rounded-full py-1.5 text-label-sm tracking-tight press-chip active:bg-primary/10 focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
                selected
                  ? 'font-bold text-primary'
                  : 'font-semibold text-on-surface hover:text-primary',
              );

              if (tab.id === 'wishlist') {
                return (
                  <button
                    key={tab.id}
                    aria-label={wishlistLabel}
                    data-wishlist-target=""
                    aria-current={currentTab === tab.id ? 'location' : undefined}
                    aria-haspopup="dialog"
                    aria-expanded={wishlistOpen}
                    className={tabClass}
                    onClick={() => {
                      setWishlistOpen(true);
                      onTabClick?.(tab.id);
                    }}
                    onFocus={preloadWishlistDrawer}
                    onPointerDown={preloadWishlistDrawer}
                    onPointerEnter={(event) => {
                      if (event.pointerType === 'mouse') preloadWishlistDrawer();
                    }}
                    type="button"
                  >
                    <span className="relative" aria-hidden="true">
                      <HeartIcon filled={selected} size={21} />
                      {displayCount !== undefined && displayCount > 0 && (
                        <CountBadge
                          className="absolute -top-1 -right-3 ring-1 ring-surface"
                          count={displayCount}
                        />
                      )}
                    </span>
                    {tab.label}
                  </button>
                );
              }

              const tabHref = tab.id === 'account' ? accountHref : tab.href;

              return (
                <Link
                  key={tab.id}
                  aria-current={
                    currentTab === tab.id
                      ? pathname === tab.href
                        ? 'page'
                        : 'location'
                      : undefined
                  }
                  className={tabClass}
                  aria-label={tab.label}
                  href={tabHref}
                  onClick={() => onTabClick?.(tab.id)}
                >
                  <tab.Icon aria-hidden="true" size={21} />
                  {tab.label}
                </Link>
              );
            })}
          </div>
        </BottomNavGlass>
      </nav>
      <WishlistDrawer isOpen={wishlistOpen} onClose={() => setWishlistOpen(false)} />
    </>
  );
}
