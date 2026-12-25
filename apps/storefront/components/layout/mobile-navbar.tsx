'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useRef, useState } from 'react';

import type { StorefrontCategoryDto } from '@maevelle/contracts';
import { CountBadge } from '@/components/ui/badge';
import { cx } from '@/components/ui/classnames';
import { CloseIcon, SearchIcon, ShoppingBagIcon } from '@/components/ui/icons';
import { useCartCount } from '@/features/cart/use-cart-count';
import { usePendingFlightCount } from '@/components/commerce/fly-to-target';
import { SCROLL_RESTORED_EVENT } from '@/lib/navigation/scroll-memory';
import { SEARCH_PLACEHOLDER } from './search-constants';
import { SearchDropdownPanel } from './search-dropdown-panel';
import { useRecentSearches } from './use-recent-searches';

export type MobileNavbarProps = {
  cartCount?: number | undefined;
  categories?: readonly StorefrontCategoryDto[] | undefined;
  className?: string | undefined;
  onOpenCart?: (() => void) | undefined;
  onPrepareCart?: (() => void) | undefined;
  cartOpen?: boolean | undefined;
  organizationId?: string | undefined;
  responsive?: boolean | undefined;
  storeName?: string | undefined;
};

export function MobileNavbar({
  cartCount: initialCartCount,
  categories,
  className,
  onOpenCart,
  onPrepareCart,
  cartOpen = false,
  organizationId,
  responsive = true,
  storeName = 'Maevelle',
}: MobileNavbarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const liveCount = useCartCount(initialCartCount);
  const cartCount = initialCartCount !== undefined ? initialCartCount : liveCount;
  const pendingBagArrivals = usePendingFlightCount('bag');
  const displayCartCount =
    cartCount === null ? null : Math.max(0, cartCount - pendingBagArrivals);
  const cartLabel =
    cartCount === null ? 'View shopping bag' : `View shopping bag (${cartCount} items)`;

  const { addRecentSearch } = useRecentSearches();

  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const [isTabletSearchFocused, setIsTabletSearchFocused] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isScrolled, setIsScrolled] = useState(false);
  const [isHidden, setIsHidden] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const tabletSearchInputRef = useRef<HTMLInputElement>(null);
  const tabletSearchBoxRef = useRef<HTMLDivElement>(null);
  const lastScrollYRef = useRef(0);
  const scrollDeltaRef = useRef(0);
  const keepVisible = isMobileSearchOpen || isTabletSearchFocused || cartOpen;

  // Close ephemeral search overlays on route transitions or Back/Forward traversal.
  useEffect(() => {
    setIsMobileSearchOpen(false);
    setIsTabletSearchFocused(false);
  }, [pathname]);
  useEffect(() => {
    const closeSearch = () => {
      setIsMobileSearchOpen(false);
      setIsTabletSearchFocused(false);
    };
    window.addEventListener('popstate', closeSearch, { passive: true });
    return () => window.removeEventListener('popstate', closeSearch);
  }, []);

  // Always show header when search or shopping bag overlay is open.
  useEffect(() => {
    if (keepVisible) {
      setIsHidden(false);
      scrollDeltaRef.current = 0;
    }
  }, [keepVisible]);

  // Smooth rAF-throttled scroll-direction detection: hide on scroll down, reveal on light scroll up.
  useEffect(() => {
    lastScrollYRef.current = Math.max(0, window.scrollY);
    let frame = 0;

    const update = () => {
      frame = 0;
      const maxScroll = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight,
      );
      const currentY = Math.min(maxScroll, Math.max(0, window.scrollY));
      const diff = currentY - lastScrollYRef.current;
      lastScrollYRef.current = currentY;

      setIsScrolled(currentY > 8);

      if (keepVisible || currentY <= 48) {
        scrollDeltaRef.current = 0;
        setIsHidden(false);
        return;
      }

      if (Math.abs(diff) < 1) return;

      // Reset accumulator whenever scroll direction reverses.
      if ((diff > 0 && scrollDeltaRef.current < 0) || (diff < 0 && scrollDeltaRef.current > 0)) {
        scrollDeltaRef.current = 0;
      }
      scrollDeltaRef.current += diff;

      if (scrollDeltaRef.current >= 14 && currentY > 88) {
        setIsHidden(true);
        scrollDeltaRef.current = 0;
      } else if (scrollDeltaRef.current <= -8) {
        setIsHidden(false);
        scrollDeltaRef.current = 0;
      }
    };

    const handleScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };

    const handleScrollRestored = () => {
      if (frame) {
        window.cancelAnimationFrame(frame);
        frame = 0;
      }
      lastScrollYRef.current = Math.max(0, window.scrollY);
      scrollDeltaRef.current = 0;
      setIsScrolled(lastScrollYRef.current > 8);
      setIsHidden(false);
    };

    update();
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener(SCROLL_RESTORED_EVENT, handleScrollRestored, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener(SCROLL_RESTORED_EVENT, handleScrollRestored);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [keepVisible]);

  // Keyboard navigation: Cmd+K / Ctrl+K opens search, Escape closes search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName.toLowerCase();
      const isInput = activeTag === 'input' || activeTag === 'textarea';

      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        // If on tablet screen, focus tablet input; if on mobile phone, open drawer
        if (window.innerWidth >= 640) {
          tabletSearchInputRef.current?.focus();
          setIsTabletSearchFocused(true);
        } else {
          setIsMobileSearchOpen(true);
          setTimeout(() => searchInputRef.current?.focus(), 120);
        }
      } else if (e.key === '/' && !isInput) {
        e.preventDefault();
        if (window.innerWidth >= 640) {
          tabletSearchInputRef.current?.focus();
          setIsTabletSearchFocused(true);
        } else {
          setIsMobileSearchOpen(true);
          setTimeout(() => searchInputRef.current?.focus(), 120);
        }
      } else if (e.key === 'Escape') {
        setIsMobileSearchOpen(false);
        setIsTabletSearchFocused(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Close tablet dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (tabletSearchBoxRef.current && !tabletSearchBoxRef.current.contains(e.target as Node)) {
        setIsTabletSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleToggleSearch = () => {
    setIsMobileSearchOpen((prev) => {
      const next = !prev;
      if (next) {
        setTimeout(() => searchInputRef.current?.focus(), 120);
      }
      return next;
    });
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    const query = searchQuery.trim();
    if (query) {
      addRecentSearch(query);
      router.push(`/search?q=${encodeURIComponent(query)}`);
      setIsMobileSearchOpen(false);
      setIsTabletSearchFocused(false);
    }
  };

  const handleSelectSuggestion = (term: string) => {
    addRecentSearch(term);
    setSearchQuery(term);
    router.push(`/search?q=${encodeURIComponent(term)}`);
    setIsMobileSearchOpen(false);
    setIsTabletSearchFocused(false);
  };

  return (
    <>
      <header
        data-scroll-hidden={isHidden ? 'true' : 'false'}
        onFocusCapture={() => {
          if (isHidden) setIsHidden(false);
        }}
        className={cx(
          'sticky top-0 z-40 w-full pt-safe will-change-[translate,opacity] motion-safe:transition-[translate,opacity,background-color,border-color,box-shadow] motion-safe:duration-[320ms] motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)]',
          isHidden
            ? '-translate-y-[105%] opacity-0 pointer-events-none'
            : 'translate-y-0 opacity-100',
          isScrolled
            ? 'bg-surface/95 backdrop-blur-xl border-b border-border/70 shadow-[0_2px_12px_rgba(158,42,75,0.06)]'
            : 'bg-surface/90 backdrop-blur-md border-b border-border/40 shadow-[0_1px_6px_rgba(158,42,75,0.03)]',
          responsive && 'lg:hidden',
          className,
        )}
      >
        <div className="flex min-h-16 flex-wrap items-center justify-between gap-y-2 px-4 py-2 sm:px-6">
          {/* Brand Logo (Left) */}
          <Link
            aria-label={`Shop ${storeName}`}
            className="flex flex-col group select-none cursor-pointer"
            href="/shop"
          >
            <span className="font-serif text-[24px] sm:text-[26px] font-semibold leading-none tracking-tight text-primary transition-colors group-hover:text-primary-hover">
              {storeName}
            </span>
            <span className="font-label-sm text-[9.5px] sm:text-[10px] font-medium tracking-[0.24em] text-on-surface-variant/80 uppercase -mt-0.5">
              Bangladesh
            </span>
          </Link>

          {/* Tablet Inline Search Bar (Visible on sm to lg) */}
          <div
            className="relative hidden sm:flex min-w-48 flex-1 max-w-xs md:max-w-md mx-4 z-40"
            ref={tabletSearchBoxRef}
          >
            <form className="relative w-full" onSubmit={handleSearchSubmit}>
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-on-surface-variant/70">
                <SearchIcon size={16} />
              </span>
              <input
                aria-label="Search catalog"
                autoComplete="off"
                autoCorrect="off"
                className="h-10 w-full rounded-full border border-border/60 bg-surface-container-low/70 pl-9 pr-24 font-body-md text-base lg:text-xs pointer-coarse:text-base text-on-surface placeholder:text-on-surface-variant/60 shadow-2xs transition-[background-color,border-color,box-shadow] focus:border-primary/40 focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/10 focus:outline-none [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none"
                enterKeyHint="search"
                inputMode="search"
                onBlur={() => {
                  setTimeout(() => setIsTabletSearchFocused(false), 200);
                }}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => setIsTabletSearchFocused(true)}
                placeholder={SEARCH_PLACEHOLDER}
                ref={tabletSearchInputRef}
                spellCheck={false}
                type="search"
                value={searchQuery}
              />
              <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                {searchQuery && (
                  <button
                    aria-label="Clear search input"
                    className="flex h-5 w-5 items-center justify-center rounded-full text-on-surface-variant hover:text-primary press-icon select-none cursor-pointer mr-0.5 animate-in zoom-in-75 fade-in-0"
                    onClick={() => {
                      setSearchQuery('');
                      tabletSearchInputRef.current?.focus();
                    }}
                    onMouseDown={(e) => e.preventDefault()}
                    type="button"
                  >
                    <CloseIcon size={12} />
                  </button>
                )}
                <kbd className="rounded bg-surface-container px-1 py-0.5 font-mono text-[9px] font-semibold text-on-surface-variant/70 border border-border/40 select-none">
                  ⌘K
                </kbd>
                <button
                  aria-label="Submit search"
                  className="flex h-6 items-center justify-center rounded-full bg-primary px-2.5 text-[10px] font-semibold text-white press-chip select-none hover:bg-primary-hover cursor-pointer shadow-xs"
                  type="submit"
                >
                  Search
                </button>
              </div>
            </form>

            {/* Floating Tablet Dropdown */}
            {isTabletSearchFocused && (
              <div className="absolute left-0 right-0 top-full mt-2 z-50 animate-in fade-in-0 zoom-in-95 slide-in-from-top-2 duration-150">
                <SearchDropdownPanel
                  categories={categories}
                  organizationId={organizationId}
                  onClose={() => setIsTabletSearchFocused(false)}
                  onSelectTerm={handleSelectSuggestion}
                  query={searchQuery}
                />
              </div>
            )}
          </div>

          {/* Header Actions: Search & Shopping Bag (Right) */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Search Toggle Button (Mobile phones only; tablet has inline input) */}
            <button
              aria-expanded={isMobileSearchOpen}
              aria-label="Search catalog"
              className={`flex sm:hidden h-11 w-11 items-center justify-center rounded-full press-icon select-none cursor-pointer ${
                isMobileSearchOpen
                  ? 'bg-primary-fixed/30 text-primary'
                  : 'text-on-surface hover:bg-surface-container-low hover:text-primary'
              }`}
              onClick={handleToggleSearch}
              type="button"
            >
              <SearchIcon size={22} />
            </button>

            {/* Shopping Bag Button (Live counter & pop animation) */}
            {onOpenCart ? (
              <button
                aria-label={cartLabel}
                data-shopping-bag-trigger
                aria-haspopup="dialog"
                aria-expanded={cartOpen}
                className="relative flex h-12 w-12 items-center justify-center rounded-full text-on-surface press-icon select-none hover:bg-surface-container-low hover:text-primary cursor-pointer"
                onClick={onOpenCart}
                onFocus={onPrepareCart}
                onPointerDown={onPrepareCart}
                type="button"
              >
                <ShoppingBagIcon size={22} />
                {displayCartCount !== null && displayCartCount > 0 && (
                  <CountBadge
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 motion-safe:transition-transform"
                    count={displayCartCount}
                  />
                )}
              </button>
            ) : (
              <Link
                aria-label={cartLabel}
                data-shopping-bag-trigger
                className="relative flex h-11 w-11 items-center justify-center rounded-full text-on-surface press-icon select-none hover:bg-surface-container-low hover:text-primary cursor-pointer"
                href="/cart"
              >
                <ShoppingBagIcon size={22} />
                {displayCartCount !== null && displayCartCount > 0 && (
                  <CountBadge
                    aria-hidden="true"
                    className="absolute top-1.5 right-1.5 motion-safe:transition-transform"
                    count={displayCartCount}
                  />
                )}
              </Link>
            )}
          </div>
        </div>

        {/* Expandable Mobile Search Drawer Panel (Mobile phones only) */}
        {isMobileSearchOpen && (
          <div className="border-t border-border/40 bg-surface-container-lowest/98 px-4 pt-3 pb-4 backdrop-blur-2xl shadow-lg transition-opacity duration-200 animate-in fade-in-0 slide-in-from-top-3 sm:hidden">
            <form className="relative flex items-center gap-2" onSubmit={handleSearchSubmit}>
              <div className="relative flex-1">
                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-on-surface-variant/70">
                  <SearchIcon size={18} />
                </span>
                <input
                  aria-label="Search catalog products"
                  autoComplete="off"
                  autoCorrect="off"
                  className="h-11 w-full rounded-xl bg-surface-container-low pl-10 pr-10 font-body-md text-base text-on-surface placeholder:text-on-surface-variant/60 focus:bg-surface-container-lowest focus:outline-none focus:ring-2 focus:ring-primary/20 [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none"
                  enterKeyHint="search"
                  inputMode="search"
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={SEARCH_PLACEHOLDER}
                  ref={searchInputRef}
                  spellCheck={false}
                  type="search"
                  value={searchQuery}
                />
                {searchQuery && (
                  <button
                    aria-label="Clear search input"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 flex size-8 pointer-coarse:size-9 items-center justify-center rounded-full text-on-surface-variant hover:text-primary press-icon select-none cursor-pointer animate-in zoom-in-75 fade-in-0"
                    onClick={() => {
                      setSearchQuery('');
                      searchInputRef.current?.focus();
                    }}
                    type="button"
                  >
                    <CloseIcon size={14} />
                  </button>
                )}
              </div>

              <button
                className="flex h-11 items-center justify-center rounded-xl bg-primary px-4 font-label-md text-xs font-semibold text-white shadow-xs press-cta select-none hover:bg-primary-hover cursor-pointer"
                type="submit"
              >
                Search
              </button>

              <button
                aria-label="Close search panel"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-on-surface-variant hover:bg-surface-container hover:text-on-surface press-icon select-none cursor-pointer"
                onClick={() => setIsMobileSearchOpen(false)}
                type="button"
              >
                <CloseIcon size={20} />
              </button>
            </form>

            <div className="mt-3">
              <SearchDropdownPanel
                categories={categories}
                organizationId={organizationId}
                isMobile
                onClose={() => setIsMobileSearchOpen(false)}
                onSelectTerm={handleSelectSuggestion}
                query={searchQuery}
              />
            </div>
          </div>
        )}
      </header>

      {/* Dimmed backdrop when mobile or tablet search is active */}
      {(isMobileSearchOpen || isTabletSearchFocused) && (
        <div
          aria-hidden="true"
          className={cx(
            'fixed inset-0 top-[64px] z-30 bg-[#1E1B19]/35 backdrop-blur-2xs transition-opacity animate-in fade-in duration-200',
            responsive && 'lg:hidden',
          )}
          onClick={() => {
            setIsMobileSearchOpen(false);
            setIsTabletSearchFocused(false);
          }}
        />
      )}
    </>
  );
}
