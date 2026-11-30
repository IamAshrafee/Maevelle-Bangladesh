'use client';

import Link, { useLinkStatus } from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import { BottomNavGlass } from '@/components/layout/bottom-nav-glass';
import { BottomNavSelection } from '@/components/layout/bottom-nav-selection';
import { cx } from '@/components/ui/classnames';
import { GridIcon, HeartIcon, PersonIcon, StorefrontIcon } from '@/components/ui/icons';
import { WishlistDrawer } from '@/features/wishlist/components/wishlist-drawer';
import { Spinner } from '@/components/ui/spinner';
import { useWishlist } from '@/features/wishlist/use-wishlist';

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
  const { count: wishlistCount, mode: wishlistMode } = useWishlist();
  const [wishlistOpen, setWishlistOpen] = useState(false);

  useEffect(() => {
    setWishlistOpen(false);
  }, [pathname]);
  useEffect(() => {
    if (!responsive) return;
    const desktop = window.matchMedia('(min-width: 1024px)');
    const closeOnDesktop = () => {
      if (desktop.matches) setWishlistOpen(false);
    };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, [responsive]);

  if (pathname?.startsWith('/checkout') || pathname?.startsWith('/products')) {
    return null;
  }

  const currentTab = activeTab ?? getCurrentTab(pathname ?? '');
  const selectedTab = wishlistOpen ? 'wishlist' : currentTab;
  const selection = tabs.find(({ id }) => id === selectedTab);
  const availableCount =
    wishlistMode === 'resolving' || wishlistMode === 'expired' ? undefined : wishlistCount;
  const wishlistLabel =
    availableCount === undefined
      ? 'Wishlist, count unavailable'
      : `Wishlist, ${availableCount} saved ${availableCount === 1 ? 'product' : 'products'}`;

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
                'relative flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-full py-1.5 text-label-sm tracking-tight [-webkit-tap-highlight-color:transparent] active:bg-primary/10 focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus motion-safe:transition-[color,scale] motion-safe:duration-150 motion-safe:active:scale-95',
                selected
                  ? 'font-bold text-primary'
                  : 'font-semibold text-on-surface hover:text-primary',
              );

              if (tab.id === 'wishlist') {
                return (
                  <button
                    key={tab.id}
                    aria-label={wishlistLabel}
                    aria-current={currentTab === tab.id ? 'location' : undefined}
                    aria-haspopup="dialog"
                    aria-expanded={wishlistOpen}
                    className={tabClass}
                    onClick={() => {
                      setWishlistOpen(true);
                      onTabClick?.(tab.id);
                    }}
                    type="button"
                  >
                    <span className="relative" aria-hidden="true">
                      <HeartIcon filled={selected} size={21} />
                      {availableCount !== undefined && availableCount > 0 && (
                        <span className="absolute -top-1 -right-3 grid min-h-4 min-w-4 place-items-center rounded-full bg-primary px-0.5 font-mono text-[9px] leading-none font-bold text-on-primary tabular-nums ring-1 ring-surface">
                          {availableCount > 99 ? '99+' : availableCount}
                        </span>
                      )}
                    </span>
                    {tab.label}
                  </button>
                );
              }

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
                  href={tab.href}
                  onClick={() => onTabClick?.(tab.id)}
                >
                  <BottomNavLinkIcon Icon={tab.Icon} label={tab.label} />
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

function BottomNavLinkIcon({ Icon, label }: { Icon: typeof StorefrontIcon; label: string }) {
  const { pending } = useLinkStatus();

  return (
    <span className="grid size-[21px] place-items-center">
      {pending ? <Spinner aria-hidden="true" size="sm" /> : <Icon size={21} />}
      <span className="sr-only" role="status">
        {pending ? `Opening ${label}…` : ''}
      </span>
    </span>
  );
}
