'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { cx } from '@/components/ui/classnames';
import {
  HomeIcon,
  LogOutIcon,
  MapPinIcon,
  PersonIcon,
  ReceiptIcon,
  ShieldCheckIcon,
} from '@/components/ui/icons';
import { accountPath, addressesPath, ordersPath, profilePath } from '@/features/account/account-routes';
import { shopperMonogram, useAccountShellSummary } from '@/features/account/use-account-summary';
import { cartStore } from '@/features/cart/browser-runtime';
import { wishlistStore } from '@/features/wishlist/wishlist-store';
import { useShopperAuthority } from '@/lib/auth/use-shopper-authority';

const menuItems = [
  { id: 'overview', label: 'Overview', href: accountPath, Icon: HomeIcon },
  { id: 'orders', label: 'My Orders', href: ordersPath, Icon: ReceiptIcon },
  { id: 'addresses', label: 'Saved Addresses', href: addressesPath, Icon: MapPinIcon },
  { id: 'profile', label: 'Profile & Security', href: profilePath, Icon: ShieldCheckIcon },
] as const;

export function DesktopAccountMenu({
  compact = false,
  isCurrent,
}: {
  readonly compact?: boolean;
  readonly isCurrent: boolean;
}) {
  const pathname = usePathname();
  const { scope } = useShopperAuthority();
  const partition = scope.status === 'account' ? scope.partition : undefined;
  const summary = useAccountShellSummary(partition);
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const slotClass = compact
    ? 'relative flex h-8 w-[88px] shrink-0 items-center justify-end'
    : 'relative flex h-9 w-[96px] shrink-0 items-center justify-end';

  const activeOrdersCount = summary?.activeOrdersCount ?? 0;
  const monogram = shopperMonogram(summary?.shopper.displayName);
  const triggerLabel =
    activeOrdersCount > 0
      ? `Your account, ${activeOrdersCount} active ${activeOrdersCount === 1 ? 'order' : 'orders'}`
      : 'Your account';

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onPopState = () => setOpen(false);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('popstate', onPopState, { passive: true });
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('popstate', onPopState);
    };
  }, [open]);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await cartStore.signOutShopper();
      wishlistStore.signOut();
      setOpen(false);
    } catch {
      // Session remains authoritative via useShopperAuthority.
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div ref={containerRef} className={slotClass}>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={triggerLabel}
        onClick={() => setOpen((prev) => !prev)}
        className={cx(
          'group relative flex shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary ring-1 ring-primary/25 transition-[background-color,color,box-shadow,opacity] duration-150 select-none cursor-pointer hover:bg-primary/15 hover:ring-primary/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus animate-in fade-in',
          compact ? 'h-8 w-8' : 'h-9 w-9',
          (isCurrent || open) && 'ring-primary/60',
        )}
        title={summary?.shopper.displayName || 'Account'}
      >
        {monogram ? (
          <span className={cx('font-serif font-semibold leading-none', compact ? 'text-[11px]' : 'text-xs')}>
            {monogram}
          </span>
        ) : (
          <PersonIcon className="transition-transform group-hover:scale-105" size={compact ? 16 : 18} />
        )}
        {activeOrdersCount > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-surface bg-primary"
          />
        )}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Account menu"
          className="absolute right-0 top-[calc(100%+0.5rem)] z-50 w-64 rounded-2xl border border-border-subtle bg-surface-container-lowest p-2 shadow-md animate-in fade-in duration-150"
        >
          <div className="border-b border-border-subtle px-3 py-2.5">
            <p className="truncate text-body-sm font-semibold text-on-surface">
              {summary?.shopper.displayName || 'Your Maevelle account'}
            </p>
            {summary?.shopper.email && (
              <p className="truncate text-caption text-on-surface-variant">
                {summary.shopper.email}
              </p>
            )}
          </div>

          <div className="py-1">
            {menuItems.map(({ id, label, href, Icon }) => {
              const showBadge = id === 'orders' && activeOrdersCount > 0;
              return (
                <Link
                  key={id}
                  href={href}
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  className="flex min-h-10 items-center justify-between gap-2 rounded-xl px-3 text-body-sm font-medium text-on-surface-variant transition-colors duration-150 hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-focus"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon size={16} className="shrink-0" />
                    <span className="truncate">{label}</span>
                  </span>
                  {showBadge && (
                    <span className="inline-flex min-w-[1.375rem] items-center justify-center rounded-full bg-primary px-1.5 py-0.5 text-[11px] font-semibold leading-none text-on-primary tabular-nums">
                      {activeOrdersCount}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>

          <div className="border-t border-border-subtle pt-1">
            <button
              type="button"
              role="menuitem"
              disabled={signingOut}
              onClick={() => void handleSignOut()}
              className="flex min-h-10 w-full items-center gap-2.5 rounded-xl px-3 text-body-sm font-medium text-on-surface-variant transition-colors duration-150 hover:bg-error-container/50 hover:text-danger disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-focus"
            >
              <LogOutIcon size={16} className="shrink-0" />
              <span>{signingOut ? 'Signing out…' : 'Sign out'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
