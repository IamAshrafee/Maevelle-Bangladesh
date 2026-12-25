'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type CSSProperties, type FormEvent, useEffect, useId, useRef, useState } from 'react';

import type { StorefrontCategoryDto } from '@maevelle/contracts';
import { LayoutGroup, MotionIndicator } from '@/components/motion/storefront-motion';
import { CountBadge } from '@/components/ui/badge';
import { cx } from '@/components/ui/classnames';
import {
  ArrowRightIcon,
  ChevronDownIcon,
  CloseIcon,
  HeartIcon,
  PersonIcon,
  SearchIcon,
  ShoppingBagIcon,
  TruckIcon,
} from '@/components/ui/icons';
import { useCartCount } from '@/features/cart/use-cart-count';
import { useWishlistSummary } from '@/features/wishlist/use-wishlist';
import { usePendingFlightCount } from '@/components/commerce/fly-to-target';
import { SEARCH_PLACEHOLDER } from './search-constants';
import { SearchDropdownPanel } from './search-dropdown-panel';
import { categoryHref } from '@/features/catalog/search-params';
import { useIntentPrefetch } from '@/lib/navigation/intent-prefetch';
import { useRecentSearches } from './use-recent-searches';

export type DesktopNavbarProps = {
  cartCount?: number | undefined;
  categories?: readonly StorefrontCategoryDto[] | undefined;
  className?: string | undefined;
  onOpenCart?: (() => void) | undefined;
  onPrepareCart?: (() => void) | undefined;
  organizationId?: string | undefined;
  responsive?: boolean | undefined;
  storeName?: string | undefined;
  wishlistCount?: number | undefined;
};

interface MegaMenuSection {
  curated: { name: string; path: string; count?: string }[];
  featured: {
    description: string;
    imageUrl: string;
    path: string;
    price: string;
    tag: string;
    title: string;
  };
  materials: { desc: string; name: string }[];
}

const MEGA_MENUS: Record<string, MegaMenuSection> = {
  'fine-jewelry': {
    curated: [
      {
        name: 'Freshwater Pearl Drops',
        path: '/categories/fine-jewelry/pearls',
        count: '14 pieces',
      },
      {
        name: '18K Micro-Gold Vermeil',
        path: '/categories/fine-jewelry/gold-vermeil',
        count: '18 pieces',
      },
      {
        name: 'Handcrafted Filigree Earrings',
        path: '/categories/fine-jewelry/earrings',
        count: '22 pieces',
      },
      {
        name: 'Kundan Heritage Chokers',
        path: '/categories/fine-jewelry/kundan',
        count: '8 pieces',
      },
      {
        name: 'Polki & Semiprecious Bangles',
        path: '/categories/fine-jewelry/bangles',
        count: '12 pieces',
      },
    ],
    materials: [
      { name: 'Freshwater Pearls', desc: 'Sourced from artisanal pearl farms with natural luster' },
      { name: 'Gold Vermeil', desc: '18K thick gold plating over 925 sterling silver' },
      { name: 'Natural Gemstones', desc: 'Emeralds, tourmalines, and rose quartz accents' },
    ],
    featured: {
      title: 'Aurelia Pearl Drop Earrings',
      tag: 'Featured Collection',
      description: 'Hand-strung baroque pearls framed in 18k sculpted gold wire.',
      price: '৳1,650',
      path: '/categories/fine-jewelry',
      imageUrl:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuAU8kN5Vdd-XFeUvL46CjxHeMIuqVlvOhzkxBeqEZbQrpiAvJAiT-7KIfOiRtN8aHnlzi4hl7xu93DUKF1LuLzY7_QV3v_7C9HV326W7qStkQMjNbSV9416GdaPdUvNT05egHsMOPWx_l2v_-w_bwM1u73AHYoiOqof4dI9HA21x3AGn1cFuS-IR6lPC7KsnlSwjexBjU1nzxRYx9mekEi6tr1w1Gj7NRsuBBgaH2bJjAiRGixv7mxx',
    },
  },
  'silk-scarves': {
    curated: [
      {
        name: 'Mulberry Silk Stoles',
        path: '/categories/silk-scarves/mulberry',
        count: '9 pieces',
      },
      {
        name: 'Botanical Heritage Prints',
        path: '/categories/silk-scarves/botanical',
        count: '15 pieces',
      },
      {
        name: 'Hand-rolled Silk Squares',
        path: '/categories/silk-scarves/squares',
        count: '11 pieces',
      },
      {
        name: 'Evening Chiffon Wraps',
        path: '/categories/silk-scarves/chiffon',
        count: '7 pieces',
      },
    ],
    materials: [
      { name: 'Pure Mulberry Silk', desc: '100% grade 6A mulberry silk weave, hand-finished' },
      {
        name: 'Artisanal Block Prints',
        desc: 'Natural organic dyes crafted with artisanal heritage',
      },
    ],
    featured: {
      title: 'Monsoon Garden Silk Scarf',
      tag: 'New Season',
      description: 'Fluid mulberry silk with hand-painted lotus foliage and rolled edges.',
      price: '৳2,450',
      path: '/categories/silk-scarves',
      imageUrl:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuC57r3CLXUvSZDBeSKxpeW7zHa4TrFki3NN8CLIcNCvq3b0x3BgofZM0zdNua_l8jL5nikW5IvXlgQEapXPagGkR7P3N-42uqSvANLP4zOsySIjt0LqFD-QyzC9kv_zUS_Q1kLJx_KqQ1Vtma1HqZVoxE8BNuFF2WBZDzQWGDBYsYv26QNi8khn29i6w-Me5_-376wN8A3ehSUNcdGYyVnQWNxyLKrloWk_OQw1kcZz0XKVo9NZhIXn',
    },
  },
  handbags: {
    curated: [
      { name: 'Travertine Mini Bags', path: '/categories/handbags/mini', count: '6 pieces' },
      {
        name: 'Micro-Quilted Crossbody',
        path: '/categories/handbags/crossbody',
        count: '10 pieces',
      },
      { name: 'Embroidered Silk Potlis', path: '/categories/handbags/potli', count: '8 pieces' },
      { name: 'Structured Leather Totes', path: '/categories/handbags/totes', count: '5 pieces' },
    ],
    materials: [
      { name: 'Vegan Luxe Leather', desc: 'Buttery texture with reinforced artisanal edges' },
      { name: 'Brushed Brass Hardware', desc: 'Tarnish-resistant custom gold buckles & chains' },
    ],
    featured: {
      title: 'Quilted Mini Crossbody Bag',
      tag: 'Customer Favorite',
      description: 'Micro-quilted ivory body with heavy brushed gold link chain.',
      price: '৳2,950',
      path: '/categories/handbags',
      imageUrl:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuCKDdqIq5xEjf8-Raz-z8QW3zWVqKUn8q1bPrUHU0cf0vBKxUbpZ8CKbgROqGCCSjIGdMKTetBhJlkCcJ-z7kqCszcVS5Jas5QgbWR0yaFm9OYtj90J-e2p-LBF2kTnHHWRtF7Sm5XYIf69OvXyoSqfynxtS5Ai9DvAR27mA9uPZPLhSQHf67UoXYCF4Itwie61r_8E0WQPj5lnqrYESoDQGVXDGMF09CoKZvWqxWqynAoiV9E2DNV2',
    },
  },
  'hair-accents': {
    curated: [
      {
        name: 'Plush Velvet Bows',
        path: '/categories/hair-accents/velvet-bows',
        count: '8 pieces',
      },
      {
        name: 'Freshwater Pearl Barrettes',
        path: '/categories/hair-accents/pearl-clips',
        count: '12 pieces',
      },
      {
        name: 'Mulberry Silk Scrunchies',
        path: '/categories/hair-accents/scrunchies',
        count: '16 pieces',
      },
      { name: 'Gold Filigree Hairpins', path: '/categories/hair-accents/pins', count: '7 pieces' },
    ],
    materials: [
      { name: 'Crimson Silk Velvet', desc: 'High-pile cotton velvet with deep berry luster' },
      { name: 'French Barrettes Clasp', desc: 'Gentle, snag-free grip for delicate hair' },
    ],
    featured: {
      title: 'Plush Velvet Hair Ribbon',
      tag: 'Editorial Pick',
      description: 'Deep crimson oversized hair ribbon tied on wavy dark locks.',
      price: '৳850',
      path: '/categories/hair-accents',
      imageUrl:
        'https://lh3.googleusercontent.com/aida-public/AB6AXuC57r3CLXUvSZDBeSKxpeW7zHa4TrFki3NN8CLIcNCvq3b0x3BgofZM0zdNua_l8jL5nikW5IvXlgQEapXPagGkR7P3N-42uqSvANLP4zOsySIjt0LqFD-QyzC9kv_zUS_Q1kLJx_KqQ1Vtma1HqZVoxE8BNuFF2WBZDzQWGDBYsYv26QNi8khn29i6w-Me5_-376wN8A3ehSUNcdGYyVnQWNxyLKrloWk_OQw1kcZz0XKVo9NZhIXn',
    },
  },
};

type AccountLinkMode = 'resolving' | 'guest' | 'account' | 'expired';

function DesktopAccountLink({
  compact = false,
  isCurrent,
  mode,
}: {
  compact?: boolean;
  isCurrent: boolean;
  mode: AccountLinkMode;
}) {
  // Reserve a constant slot width matching the "Sign in" pill so resolving auth
  // never shifts the search bar, category nav, Wishlist, or Bag horizontally.
  const slotClass = compact
    ? 'flex h-8 w-[88px] shrink-0 items-center justify-end'
    : 'flex h-9 w-[96px] shrink-0 items-center justify-end';

  if (mode === 'account' || mode === 'resolving') {
    const isSignedIn = mode === 'account';
    return (
      <div className={slotClass}>
        <Link
          aria-current={isCurrent ? 'page' : undefined}
          aria-label={isSignedIn ? 'Your account' : 'Account'}
          className={cx(
            'group flex shrink-0 items-center justify-center rounded-full ring-1 transition-[background-color,color,box-shadow,opacity] duration-150 select-none cursor-pointer animate-in fade-in',
            compact ? 'h-8 w-8' : 'h-9 w-9',
            isSignedIn
              ? 'bg-primary/10 text-primary ring-primary/25 hover:bg-primary/15 hover:ring-primary/40'
              : 'bg-surface-container-low text-on-surface-variant ring-border/50 hover:bg-surface-container hover:text-primary',
            isCurrent && 'ring-primary/50',
          )}
          href="/account"
          title={isSignedIn ? 'Account' : undefined}
        >
          <PersonIcon className="transition-transform group-hover:scale-105" size={compact ? 16 : 18} />
        </Link>
      </div>
    );
  }

  return (
    <div className={slotClass}>
      <Link
        aria-current={isCurrent ? 'page' : undefined}
        aria-label={mode === 'expired' ? 'Sign in again to your account' : 'Sign in or create an account'}
        className={cx(
          'group flex shrink-0 items-center whitespace-nowrap text-on-surface transition-[background-color,color,opacity] duration-150 hover:bg-surface-container-low hover:text-primary select-none cursor-pointer animate-in fade-in',
          compact ? 'gap-1.5 rounded-lg px-2.5 py-1.5' : 'gap-2 rounded-xl px-3 py-2',
          isCurrent && 'text-primary',
        )}
        href="/account"
      >
        <PersonIcon className="transition-transform group-hover:scale-105" size={compact ? 18 : 20} />
        <span className="font-label-md text-xs font-semibold">Sign in</span>
      </Link>
    </div>
  );
}

export function DesktopNavbar({
  categories,
  cartCount: initialCartCount,
  className,
  onOpenCart,
  onPrepareCart,
  organizationId,
  responsive = true,
  storeName = 'Maevelle',
}: DesktopNavbarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const liveCount = useCartCount(initialCartCount);
  const cartCount = initialCartCount !== undefined ? initialCartCount : liveCount;
  const pendingBagArrivals = usePendingFlightCount('bag');
  const displayCartCount =
    cartCount === null ? null : Math.max(0, cartCount - pendingBagArrivals);
  const cartLabel =
    cartCount === null ? 'View shopping bag' : `View shopping bag (${cartCount} items)`;
  const wishlist = useWishlistSummary();
  const wishlistCount = wishlist.count;
  const pendingWishlistArrivals = usePendingFlightCount('wishlist');
  const availableWishlistCount =
    wishlist.mode === 'resolving' || wishlist.mode === 'expired' ? undefined : wishlistCount;
  const displayWishlistCount =
    availableWishlistCount === undefined
      ? undefined
      : Math.max(0, availableWishlistCount - pendingWishlistArrivals);
  const wishlistLabel =
    availableWishlistCount === undefined
      ? 'View Wishlist (count unavailable)'
      : `View Wishlist (${availableWishlistCount} items)`;

  const { addRecentSearch } = useRecentSearches();
  const { schedulePrefetch, prefetchNow, cancelPrefetch } = useIntentPrefetch();

  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const [isPrimaryRowHidden, setIsPrimaryRowHidden] = useState(false);
  const isSearchOverlay = isSearchFocused && isPrimaryRowHidden;

  const primaryRowRef = useRef<HTMLElement>(null);
  const navGroupId = useId();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const menuContainerRef = useRef<HTMLDivElement>(null);
  const closeTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Close ephemeral search dropdown and mega-menu on route transitions or Back/Forward traversal.
  useEffect(() => {
    setActiveMenu(null);
    setIsSearchFocused(false);
  }, [pathname]);
  useEffect(() => {
    const closeOverlays = () => {
      setActiveMenu(null);
      setIsSearchFocused(false);
    };
    window.addEventListener('popstate', closeOverlays, { passive: true });
    return () => window.removeEventListener('popstate', closeOverlays);
  }, []);

  // Global keyboard shortcut: Cmd+K / Ctrl+K / '/' focuses search
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName.toLowerCase();
      const isInput = activeTag === 'input' || activeTag === 'textarea';

      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setActiveMenu(null);
        setIsSearchFocused(true);
        searchInputRef.current?.focus({ preventScroll: true });
      } else if (e.key === '/' && !isInput) {
        e.preventDefault();
        setActiveMenu(null);
        setIsSearchFocused(true);
        searchInputRef.current?.focus({ preventScroll: true });
      } else if (e.key === 'Escape') {
        setActiveMenu(null);
        setIsSearchFocused(false);
        if (document.activeElement === searchInputRef.current) {
          searchInputRef.current?.blur();
        }
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  // Observe Row 1 leaving the viewport instead of collapsing its height in flow.
  // Keeping Row 1 at a constant 77px avoids scrollHeight shrinkage and browser
  // scroll-anchoring adjustments that caused slow-scroll open/close oscillation.
  useEffect(() => {
    const rowEl = primaryRowRef.current;
    if (!rowEl || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        // Ignore hidden state when viewport is below the lg breakpoint (display: none).
        if (entry.boundingClientRect.height === 0) {
          setIsPrimaryRowHidden(false);
          return;
        }
        setIsPrimaryRowHidden(!entry.isIntersecting);
      },
      { threshold: 0 },
    );

    observer.observe(rowEl);
    return () => observer.disconnect();
  }, []);

  // Continuous scroll-linked progress (0 -> 1) written directly to CSS variables
  // inside requestAnimationFrame so scrolling never triggers React re-renders or
  // changes Row 1's layout height.
  useEffect(() => {
    const rowEl = primaryRowRef.current;
    const row2El = menuContainerRef.current;
    if (!rowEl || !row2El) return;

    const reducedMotion =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    let frameId = 0;
    let ticking = false;
    let lastProgress = -1;

    const syncProgress = () => {
      ticking = false;
      const rect = rowEl.getBoundingClientRect();
      if (rect.height === 0) return;
      const next = Math.min(1, Math.max(0, -rect.top / rect.height));
      // Round slightly so tiny sub-pixel scroll deltas don't trigger redundant writes.
      const quantized = next <= 0.004 ? 0 : next >= 0.996 ? 1 : Math.round(next * 1000) / 1000;
      if (quantized === lastProgress) return;
      lastProgress = quantized;
      const value = String(quantized);
      rowEl.style.setProperty('--row1-progress', reducedMotion?.matches ? '0' : value);
      row2El.style.setProperty('--row1-progress', value);
    };

    const scheduleSync = () => {
      if (ticking) return;
      ticking = true;
      frameId = window.requestAnimationFrame(syncProgress);
    };

    syncProgress();
    window.addEventListener('scroll', scheduleSync, { passive: true });
    window.addEventListener('resize', scheduleSync, { passive: true });
    reducedMotion?.addEventListener('change', scheduleSync);

    return () => {
      window.removeEventListener('scroll', scheduleSync);
      window.removeEventListener('resize', scheduleSync);
      reducedMotion?.removeEventListener('change', scheduleSync);
      if (frameId) window.cancelAnimationFrame(frameId);
    };
  }, []);

  // Close menus/search dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setIsSearchFocused(false);
      }
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setActiveMenu(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleMouseEnterMenu = (menuId: string) => {
    if (closeTimeoutRef.current) {
      clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
    setActiveMenu(menuId);
  };

  const handleMouseLeaveMenu = () => {
    closeTimeoutRef.current = setTimeout(() => {
      setActiveMenu(null);
    }, 180);
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    const query = searchQuery.trim();
    if (query) {
      addRecentSearch(query);
      router.push(`/search?q=${encodeURIComponent(query)}`);
      setIsSearchFocused(false);
    }
  };

  const handleSelectSearchSuggestion = (term: string) => {
    addRecentSearch(term);
    setSearchQuery(term);
    router.push(`/search?q=${encodeURIComponent(term)}`);
    setIsSearchFocused(false);
  };

  const menuItems: {
    id: string;
    label: string;
    path: string;
    hasDropdown?: boolean;
    isNew?: boolean;
    badge?: string;
  }[] = categories
    ? [
        ...categories
          .filter((category) => category.parentId === null)
          .slice(0, 3)
          .map((category) => ({
            id: category.id,
            label: category.name,
            path: categoryHref(category.path),
          })),
        { id: 'collections', label: 'Collections', path: '/collections' },
        { id: 'new-arrivals', label: 'New Arrivals', path: '/new-arrivals', isNew: true },
        { id: 'sale', label: 'Sale', path: '/sale', badge: 'Sale' },
        { id: 'directory', label: 'Categories', path: '/categories' },
        { id: 'all', label: 'All Pieces', path: '/shop' },
      ]
    : [
        {
          id: 'fine-jewelry',
          label: 'Fine Jewelry',
          path: '/categories/fine-jewelry',
          hasDropdown: true,
        },
        {
          id: 'silk-scarves',
          label: 'Silk Scarves',
          path: '/categories/silk-scarves',
          hasDropdown: true,
        },
        { id: 'collections', label: 'Collections', path: '/collections' },
        { id: 'new-arrivals', label: 'New Arrivals', path: '/new-arrivals', isNew: true },
        { id: 'sale', label: 'Sale', path: '/sale', badge: 'Sale' },
        { id: 'directory', label: 'Categories', path: '/categories' },
        { id: 'all', label: 'All Pieces', path: '/shop' },
      ];

  return (
    <>
      {/* ROW 1: Constant-height header in normal flow so scrolling never shifts scrollHeight. */}
      {/* Avoid backdrop-blur on this outer wrapper so fixed search overlay stays viewport-anchored. */}
      <header
        ref={primaryRowRef}
        className={cx(
          'relative h-[77px] w-full',
          isSearchFocused ? 'z-50' : 'z-40',
          responsive && 'hidden lg:block',
          className,
        )}
        style={{ '--row1-progress': '0' } as CSSProperties}
      >
        <div
          className={cx(
            'h-[77px] w-full border-b',
            isSearchOverlay
              ? 'fixed inset-x-0 top-0 z-50 border-border/40 bg-surface/98 backdrop-blur-2xl shadow-[0_4px_20px_rgba(158,42,75,0.08)] animate-in slide-in-from-top-2 duration-200'
              : 'relative border-border/30 bg-surface/92 backdrop-blur-xl',
          )}
        >
          <div
            className={cx(
              'mx-auto grid h-[76px] max-w-7xl grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-6 px-6 lg:px-8 xl:grid-cols-[1fr_minmax(0,33rem)_1fr]',
              !isSearchFocused && 'will-change-[opacity,transform]',
            )}
            style={
              isSearchFocused
                ? undefined
                : {
                    opacity: 'calc(1 - var(--row1-progress, 0) * 0.92)',
                    transform: 'translate3d(0, calc(var(--row1-progress, 0) * -14px), 0)',
                  }
            }
          >
            {/* Brand Logo (Left) */}
            <Link
              aria-label={`Shop ${storeName}`}
              className="group flex shrink-0 cursor-pointer flex-col justify-self-start select-none"
              href="/shop"
            >
              <span className="font-serif text-[30px] font-semibold leading-none tracking-[-0.02em] text-primary transition-colors group-hover:text-primary-hover">
                {storeName}
              </span>
              <span className="font-label-sm text-[9.5px] font-medium tracking-[0.3em] text-on-surface-variant/80 uppercase mt-1">
                Bangladesh
              </span>
            </Link>

            {/* Prominent Search Bar (Center) with Live Dropdown & Backdrop */}
            <div className="relative z-40 w-full max-w-xl justify-self-center" ref={searchBoxRef}>
              <form className="relative w-full" onSubmit={handleSearchSubmit}>
                <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-on-surface-variant/70 transition-colors">
                  <SearchIcon size={18} />
                </span>
                <input
                  aria-label="Search catalog products"
                  autoComplete="off"
                  autoCorrect="off"
                  className="h-11 w-full rounded-full border border-border/60 bg-surface-container-low/80 pl-11 pr-28 font-body-md text-sm pointer-coarse:text-base text-on-surface placeholder:text-on-surface-variant/60 shadow-2xs transition-[background-color,border-color,box-shadow] focus:border-primary/40 focus:bg-surface-container-lowest focus:ring-3 focus:ring-primary/10 focus:outline-none [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none"
                  enterKeyHint="search"
                  inputMode="search"
                  onBlur={() => {
                    // Delay slightly to let click events inside dropdown register
                    setTimeout(() => setIsSearchFocused(false), 200);
                  }}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onClick={() => {
                    setActiveMenu(null);
                    setIsSearchFocused(true);
                  }}
                  onFocus={() => {
                    setActiveMenu(null);
                    setIsSearchFocused(true);
                  }}
                  placeholder={SEARCH_PLACEHOLDER}
                  ref={searchInputRef}
                  spellCheck={false}
                  type="search"
                  value={searchQuery}
                />
                <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                  {searchQuery && (
                    <button
                      aria-label="Clear search query"
                      className="flex h-6 w-6 items-center justify-center rounded-full text-on-surface-variant hover:text-primary hover:bg-surface-container press-icon select-none cursor-pointer mr-0.5 animate-in zoom-in-75 fade-in-0"
                      onClick={() => {
                        setSearchQuery('');
                        searchInputRef.current?.focus();
                      }}
                      onMouseDown={(e) => e.preventDefault()}
                      type="button"
                    >
                      <CloseIcon size={13} />
                    </button>
                  )}
                  <kbd className="hidden sm:inline-block rounded bg-surface-container px-1.5 py-0.5 font-mono text-[10px] font-semibold text-on-surface-variant/70 border border-border/40 select-none">
                    ⌘K
                  </kbd>
                  <button
                    aria-label="Submit search"
                    className="flex h-7 items-center justify-center rounded-full bg-primary px-3 text-[11px] font-semibold text-white press-chip select-none hover:bg-primary-hover cursor-pointer shadow-xs"
                    type="submit"
                  >
                    Search
                  </button>
                </div>
              </form>

              {/* Floating Quick Search Suggestions Panel */}
              {isSearchFocused && (
                <div className="absolute left-0 right-0 top-full mt-2.5 z-50 animate-in fade-in-0 zoom-in-95 slide-in-from-top-2 duration-150">
                  <SearchDropdownPanel
                    categories={categories}
                    organizationId={organizationId}
                    onClose={() => setIsSearchFocused(false)}
                    onSelectTerm={handleSelectSearchSuggestion}
                    query={searchQuery}
                  />
                </div>
              )}
            </div>

            {/* Right Action Utilities (Account / Sign in, Wishlist & Bag) */}
            <div className="flex shrink-0 items-center gap-4 justify-self-end">
              <DesktopAccountLink
                isCurrent={pathname === '/account' || pathname.startsWith('/account/')}
                mode={wishlist.mode}
              />
              <Link
                aria-label={wishlistLabel}
                data-wishlist-target=""
                className="group relative flex items-center gap-2 rounded-xl px-3 py-2 text-on-surface press-chip hover:bg-surface-container-low hover:text-primary cursor-pointer select-none"
                href="/wishlist"
              >
                <div className="relative">
                  <HeartIcon className="transition-transform group-hover:scale-105" size={20} />
                  {displayWishlistCount !== undefined && displayWishlistCount > 0 && (
                    <CountBadge
                      aria-hidden="true"
                      className="absolute -top-1.5 -right-2"
                      count={displayWishlistCount}
                    />
                  )}
                </div>
                <span className="font-label-md text-xs font-semibold">Wishlist</span>
              </Link>

              {/* Shopping Bag Button with Badge */}
              {onOpenCart ? (
                <button
                  aria-label={cartLabel}
                  data-shopping-bag-trigger
                  aria-haspopup="dialog"
                  className="group relative flex items-center gap-2 rounded-xl bg-surface-container-low px-3.5 py-2 text-on-surface press-cta hover:bg-surface-container hover:text-primary cursor-pointer select-none"
                  onClick={onOpenCart}
                  onFocus={onPrepareCart}
                  onPointerEnter={onPrepareCart}
                  type="button"
                >
                  <div className="relative">
                    <ShoppingBagIcon
                      className="text-primary transition-transform group-hover:scale-105"
                      size={20}
                    />
                    {displayCartCount !== null && displayCartCount > 0 && (
                      <CountBadge
                        aria-hidden="true"
                        className="absolute -top-1.5 -right-2"
                        count={displayCartCount}
                      />
                    )}
                  </div>
                  <span className="font-label-md text-xs font-semibold">Bag</span>
                </button>
              ) : (
                <Link
                  aria-label={cartLabel}
                  data-shopping-bag-trigger
                  className="group relative flex items-center gap-2 rounded-xl bg-surface-container-low px-3.5 py-2 text-on-surface press-cta hover:bg-surface-container hover:text-primary cursor-pointer select-none"
                  href="/cart"
                >
                  <div className="relative">
                    <ShoppingBagIcon
                      className="text-primary transition-transform group-hover:scale-105"
                      size={20}
                    />
                    {displayCartCount !== null && displayCartCount > 0 && (
                      <CountBadge
                        aria-hidden="true"
                        className="absolute -top-1.5 -right-2"
                        count={displayCartCount}
                      />
                    )}
                  </div>
                  <span className="font-label-md text-xs font-semibold">Bag</span>
                </Link>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* ROW 2: Independent sticky category bar (height: 48px) */}
      <div
        ref={menuContainerRef}
        className={cx(
          'sticky top-0 z-40 w-full border-b pt-safe transition-[background-color,border-color] duration-200',
          isPrimaryRowHidden
            ? 'border-border/80 bg-surface/98 backdrop-blur-2xl'
            : 'border-border/40 bg-surface/90 backdrop-blur-xl',
          responsive && 'hidden lg:block',
          className,
        )}
        style={
          {
            '--row1-progress': '0',
            boxShadow:
              '0 calc(1px + var(--row1-progress, 0) * 3px) calc(8px + var(--row1-progress, 0) * 12px) rgb(158 42 75 / calc(0.03 + var(--row1-progress, 0) * 0.03))',
          } as CSSProperties
        }
      >
        <div className="mx-auto flex h-12 max-w-7xl items-center justify-between px-6 lg:px-8">
            {/* Category Navigation Links */}
            <LayoutGroup id={`${navGroupId}-desktop-nav`}>
              <nav aria-label="Store categories" className="flex min-w-0 items-center gap-1 sm:gap-2">
                {menuItems.map((item) => {
                  const isOpen = activeMenu === item.id;
                  const isCurrent = pathname === item.path || pathname.startsWith(`${item.path}/`);
                  const hasDropdown = item.hasDropdown && Boolean(MEGA_MENUS[item.id]);

                  return (
                    <div
                      className="relative min-w-0"
                      key={item.id}
                      onMouseEnter={() => hasDropdown && handleMouseEnterMenu(item.id)}
                      onMouseLeave={handleMouseLeaveMenu}
                    >
                      <Link
                        aria-expanded={hasDropdown ? isOpen : undefined}
                        aria-current={pathname === item.path ? 'page' : undefined}
                        className={`relative flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-label-md text-[13px] font-medium press-chip select-none ${
                          isOpen
                            ? 'bg-primary-fixed/25 text-primary font-semibold'
                            : isCurrent
                              ? 'text-primary font-semibold'
                              : 'text-on-surface hover:text-primary hover:bg-surface-container-low'
                        }`}
                        href={item.path}
                        prefetch={false}
                        onPointerEnter={(event) => {
                          if (event.pointerType === 'mouse') schedulePrefetch(item.path);
                        }}
                        onPointerLeave={cancelPrefetch}
                        onFocus={() => prefetchNow(item.path)}
                        onClick={() =>
                          setActiveMenu((prev) => (hasDropdown && prev !== item.id ? item.id : null))
                        }
                      >
                        <span className="truncate">{item.label}</span>

                        {item.isNew && (
                          <span className="flex h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
                        )}

                        {item.badge && (
                          <span className="rounded-full bg-primary-fixed px-1.5 py-0.2 font-label-sm text-[9px] font-bold uppercase text-on-primary-fixed">
                            {item.badge}
                          </span>
                        )}

                        {hasDropdown && (
                          <ChevronDownIcon
                            className={`text-on-surface-variant transition-transform duration-150 ${
                              isOpen ? 'rotate-180 text-primary' : ''
                            }`}
                            size={14}
                          />
                        )}
                        {isCurrent && !isOpen ? (
                          <MotionIndicator
                            layoutId="desktop-nav-active-underline"
                            positionClassName="inset-x-3 bottom-0.5"
                            className="h-[1.5px] rounded-full bg-primary"
                          />
                        ) : null}
                      </Link>
                    </div>
                  );
                })}
              </nav>
            </LayoutGroup>

            {/* Right Action Utilities in Row 2 (stacked in one grid cell to avoid width shift) */}
            <div className="grid h-8 shrink-0 items-center justify-items-end">
              {/* Scrolled State: Account, Wishlist & Bag appear once Row 1 leaves viewport */}
              <div
                aria-hidden={!isPrimaryRowHidden || undefined}
                inert={!isPrimaryRowHidden}
                className={cx(
                  'col-start-1 row-start-1 flex items-center gap-2.5 transition-[opacity,transform]',
                  isPrimaryRowHidden
                    ? 'opacity-100 translate-y-0 pointer-events-auto duration-[240ms] delay-[60ms] ease-[cubic-bezier(0.22,1,0.36,1)]'
                    : 'opacity-0 translate-y-2 pointer-events-none duration-[140ms] delay-0 ease-[cubic-bezier(0.4,0,1,1)]',
                )}
              >
                <DesktopAccountLink
                  compact
                  isCurrent={pathname === '/account' || pathname.startsWith('/account/')}
                  mode={wishlist.mode}
                />
                <Link
                  aria-label={wishlistLabel}
                  data-wishlist-target=""
                  className="group relative flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-on-surface press-chip hover:bg-surface-container-low hover:text-primary cursor-pointer select-none"
                  href="/wishlist"
                >
                  <div className="relative">
                    <HeartIcon className="transition-transform group-hover:scale-105" size={18} />
                    {displayWishlistCount !== undefined && displayWishlistCount > 0 && (
                      <CountBadge
                        aria-hidden="true"
                        className="absolute -top-1.5 -right-2"
                        count={displayWishlistCount}
                      />
                    )}
                  </div>
                  <span className="font-label-md text-xs font-semibold">Wishlist</span>
                </Link>

                {/* Shopping Bag Button */}
                {onOpenCart ? (
                  <button
                    aria-label={cartLabel}
                    data-shopping-bag-trigger
                    aria-haspopup="dialog"
                    className="group relative flex items-center gap-1.5 rounded-lg bg-surface-container-low px-3 py-1.5 text-on-surface press-cta hover:bg-surface-container hover:text-primary cursor-pointer select-none"
                    onClick={onOpenCart}
                    onFocus={onPrepareCart}
                    onPointerEnter={onPrepareCart}
                    type="button"
                  >
                    <div className="relative">
                      <ShoppingBagIcon
                        className="text-primary transition-transform group-hover:scale-105"
                        size={18}
                      />
                      {displayCartCount !== null && displayCartCount > 0 && (
                        <CountBadge
                          aria-hidden="true"
                          className="absolute -top-1.5 -right-2"
                          count={displayCartCount}
                        />
                      )}
                    </div>
                    <span className="font-label-md text-xs font-semibold">Bag</span>
                  </button>
                ) : (
                  <Link
                    aria-label={cartLabel}
                    data-shopping-bag-trigger
                    className="group relative flex items-center gap-1.5 rounded-lg bg-surface-container-low px-3 py-1.5 text-on-surface press-cta hover:bg-surface-container hover:text-primary cursor-pointer select-none"
                    href="/cart"
                  >
                    <div className="relative">
                      <ShoppingBagIcon
                        className="text-primary transition-transform group-hover:scale-105"
                        size={18}
                      />
                      {displayCartCount !== null && displayCartCount > 0 && (
                        <CountBadge
                          aria-hidden="true"
                          className="absolute -top-1.5 -right-2"
                          count={displayCartCount}
                        />
                      )}
                    </div>
                    <span className="font-label-md text-xs font-semibold">Bag</span>
                  </Link>
                )}
              </div>

              {/* Default Unscrolled State: Track Order & All Categories */}
              <div
                aria-hidden={isPrimaryRowHidden || undefined}
                inert={isPrimaryRowHidden}
                className={cx(
                  'col-start-1 row-start-1 flex items-center gap-4 transition-[opacity,transform]',
                  !isPrimaryRowHidden
                    ? 'opacity-100 translate-y-0 pointer-events-auto duration-[240ms] delay-[60ms] ease-[cubic-bezier(0.22,1,0.36,1)]'
                    : 'opacity-0 -translate-y-2 pointer-events-none duration-[140ms] delay-0 ease-[cubic-bezier(0.4,0,1,1)]',
                )}
              >
                <Link
                  className="flex items-center gap-1.5 font-label-md text-xs font-medium text-on-surface-variant hover:text-primary transition-colors"
                  href="/orders/track"
                >
                  <TruckIcon size={15} />
                  <span>Track Order</span>
                </Link>

                <span className="h-3 w-px bg-border/60" />

                <Link
                  className="group flex items-center gap-1 font-label-md text-xs font-semibold text-primary hover:underline transition-colors"
                  href="/categories"
                >
                  <span>All Categories</span>
                  <ArrowRightIcon
                    className="transition-transform group-hover:translate-x-0.5"
                    size={13}
                  />
                </Link>
              </div>
            </div>
          </div>

          {/* EXPANDABLE LUXURY MEGA-MENU PANEL */}
          {activeMenu && MEGA_MENUS[activeMenu] && (
            <div
              className="absolute left-0 right-0 top-full z-50 border-b border-border/60 bg-surface-container-lowest/98 shadow-2xl backdrop-blur-2xl animate-in fade-in slide-in-from-top-1 duration-150"
              onMouseEnter={() => handleMouseEnterMenu(activeMenu)}
              onMouseLeave={handleMouseLeaveMenu}
            >
              <div className="mx-auto grid max-w-7xl grid-cols-12 gap-8 px-8 py-7">
                {/* Column 1: Curated Subcategories */}
                <div className="col-span-4 space-y-3">
                  <span className="block font-label-sm text-[11px] font-bold uppercase tracking-wider text-primary">
                    Curated Categories
                  </span>
                  <ul className="space-y-1.5">
                    {MEGA_MENUS[activeMenu].curated.map((sub) => (
                      <li key={sub.path}>
                        <Link
                          className="group flex items-center justify-between rounded-lg px-2.5 py-2 text-body-md text-sm text-on-surface transition-colors hover:bg-surface-container-low hover:text-primary"
                          href={sub.path}
                          onClick={() => setActiveMenu(null)}
                        >
                          <span className="font-medium group-hover:translate-x-0.5 transition-transform">
                            {sub.name}
                          </span>
                          {sub.count && (
                            <span className="font-label-sm text-[11px] text-on-surface-variant">
                              {sub.count}
                            </span>
                          )}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Column 2: Material & Craft Details */}
                <div className="col-span-4 space-y-3 border-l border-border/40 pl-6">
                  <span className="block font-label-sm text-[11px] font-bold uppercase tracking-wider text-on-surface">
                    Heritage Craft &amp; Tones
                  </span>
                  <div className="space-y-3">
                    {MEGA_MENUS[activeMenu].materials.map((mat) => (
                      <div
                        className="rounded-xl bg-surface-container-low/60 p-3 transition-colors hover:bg-surface-container-low"
                        key={mat.name}
                      >
                        <span className="block font-label-md text-xs font-semibold text-on-surface">
                          {mat.name}
                        </span>
                        <span className="mt-0.5 block text-body-sm text-[11px] text-on-surface-variant">
                          {mat.desc}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Column 3: Featured Editorial Spotlight Card */}
                <div className="col-span-4 border-l border-border/40 pl-6">
                  <span className="mb-3 block font-label-sm text-[11px] font-bold uppercase tracking-wider text-primary">
                    {MEGA_MENUS[activeMenu].featured.tag}
                  </span>
                  <Link
                    className="group block overflow-hidden rounded-2xl bg-surface-container-low p-3 press-cta hover:shadow-md"
                    href={MEGA_MENUS[activeMenu].featured.path}
                    onClick={() => setActiveMenu(null)}
                  >
                    <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-surface-container">
                      <img
                        alt={MEGA_MENUS[activeMenu].featured.title}
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                        src={MEGA_MENUS[activeMenu].featured.imageUrl}
                      />
                    </div>
                    <div className="mt-2.5">
                      <div className="flex items-center justify-between">
                        <h4 className="font-headline-sm text-sm font-semibold text-on-surface group-hover:text-primary transition-colors">
                          {MEGA_MENUS[activeMenu].featured.title}
                        </h4>
                        <span className="font-price-md text-body-md font-bold tabular-nums text-primary">
                          {MEGA_MENUS[activeMenu].featured.price}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-1 text-body-sm text-xs text-on-surface-variant">
                        {MEGA_MENUS[activeMenu].featured.description}
                      </p>
                      <div className="mt-2 flex items-center gap-1 font-label-sm text-xs font-semibold text-primary">
                        <span>Explore Collection</span>
                        <ArrowRightIcon size={13} />
                      </div>
                    </div>
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>

      {isSearchFocused && (
        <div
          aria-hidden="true"
          className={cx(
            'fixed inset-0 z-30 bg-[#1E1B19]/35 backdrop-blur-2xs animate-in fade-in duration-200',
            responsive && 'hidden lg:block',
          )}
          onClick={() => setIsSearchFocused(false)}
        />
      )}

      {/* Dimmed Backdrop Scrim when Mega Menu is Open */}
      {activeMenu && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-30 bg-[#1E1B19]/20 backdrop-blur-2xs transition-opacity duration-200 hidden lg:block"
          onClick={() => setActiveMenu(null)}
        />
      )}
    </>
  );
}
