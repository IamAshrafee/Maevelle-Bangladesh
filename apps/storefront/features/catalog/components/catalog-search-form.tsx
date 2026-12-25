'use client';

import dynamic from 'next/dynamic';
import { usePathname, useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { normalizeStorefrontSearchTerm } from '@maevelle/contracts';
import { useRecentSearches } from '@/components/layout/use-recent-searches';
import { Button } from '@/components/ui/button';
import { cx } from '@/components/ui/classnames';
import { ArrowRightIcon, SearchIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';

const SearchProductSuggestions = dynamic(() =>
  import('@/components/layout/search-product-suggestions').then(
    (module) => module.SearchProductSuggestions,
  ),
);

export function CatalogSearchForm({
  className,
  initialQuery = '',
  organizationId,
  variant = 'compact',
}: {
  readonly className?: string;
  readonly initialQuery?: string;
  readonly organizationId?: string | undefined;
  readonly variant?: 'hero' | 'compact';
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { addRecentSearch } = useRecentSearches();
  const [value, setValue] = useState(initialQuery);
  const [focused, setFocused] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const trimmed = value.trim();
  const suggestionTerm = normalizeStorefrontSearchTerm(value);
  const showDropdown =
    focused && Boolean(organizationId) && [...suggestionTerm].length >= 2 && trimmed !== initialQuery.trim();

  // Close suggestion dropdown on route changes or Back/Forward traversal.
  useEffect(() => {
    setFocused(false);
  }, [pathname, initialQuery]);
  useEffect(() => {
    const closeOnPopState = () => setFocused(false);
    window.addEventListener('popstate', closeOnPopState, { passive: true });
    return () => window.removeEventListener('popstate', closeOnPopState);
  }, []);

  useEffect(() => {
    if (!focused) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setFocused(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setFocused(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [focused]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFocused(false);
    if (!trimmed) {
      router.push('/search');
      return;
    }
    addRecentSearch(trimmed);
    router.push(`/search?q=${encodeURIComponent(trimmed)}`);
  };

  const handleSearchAction = () => {
    setFocused(false);
    if (!trimmed) return;
    addRecentSearch(trimmed);
    router.push(`/search?q=${encodeURIComponent(trimmed)}`);
  };

  const isHero = variant === 'hero';

  return (
    <div
      className={cx(
        'relative z-30 w-full',
        isHero ? 'mx-auto max-w-2xl' : 'md:max-w-sm lg:max-w-md',
        className,
      )}
      onBlur={(event) => {
        const next = event.relatedTarget as Node | null;
        if (!next || !wrapperRef.current?.contains(next)) {
          setFocused(false);
        }
      }}
      ref={wrapperRef}
    >
      <form
        action="/search"
        aria-label="Search the catalog"
        className="flex items-center gap-2"
        onSubmit={handleSubmit}
        role="search"
      >
        <label className="sr-only" htmlFor="catalog-search">
          Product name, material, or SKU
        </label>
        <Input
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect="off"
          className={cx(
            'rounded-full text-base lg:text-body-sm pointer-coarse:text-base [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none',
            isHero && 'shadow-raised',
          )}
          clearable
          enterKeyHint="search"
          id="catalog-search"
          inputMode="search"
          leftIcon={<SearchIcon className="text-on-surface-variant" size={isHero ? 19 : 18} />}
          maxLength={120}
          name="q"
          onChange={(event) => {
            setValue(event.target.value);
            setFocused(true);
          }}
          onClear={() => {
            setValue('');
            setFocused(true);
            inputRef.current?.focus();
          }}
          onFocus={() => setFocused(true)}
          placeholder="Search product name, material, or SKU…"
          ref={inputRef}
          sizeVariant="lg"
          spellCheck={false}
          type="search"
          value={value}
        />
        <Button className={cx('rounded-full', isHero ? 'px-7' : 'px-5')} type="submit">
          Search
        </Button>
      </form>

      {showDropdown && organizationId && (
        <div className="absolute inset-x-0 top-full mt-2 rounded-2xl border border-border-subtle bg-surface-container-lowest p-3 shadow-floating">
          <button
            className="group mb-1.5 flex min-h-10 w-full cursor-pointer items-center justify-between rounded-full bg-surface-container-low px-4 py-1.5 text-left text-body-md transition-colors duration-150 hover:bg-primary-fixed/35"
            onClick={handleSearchAction}
            onMouseDown={(event) => event.preventDefault()}
            type="button"
          >
            <span className="truncate">
              <span className="text-on-surface-variant">Search for </span>
              <span className="font-semibold text-primary">&ldquo;{trimmed}&rdquo;</span>
            </span>
            <ArrowRightIcon
              aria-hidden="true"
              className="shrink-0 text-primary transition-transform duration-150 group-hover:translate-x-0.5"
              size={14}
            />
          </button>
          <SearchProductSuggestions
            onNavigate={() => setFocused(false)}
            organizationId={organizationId}
            term={suggestionTerm}
          />
        </div>
      )}
    </div>
  );
}
