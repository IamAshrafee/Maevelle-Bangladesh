'use client';

import Link from 'next/link';
import dynamic from 'next/dynamic';
import { normalizeStorefrontSearchTerm, type StorefrontCategoryDto } from '@maevelle/contracts';

import { categoryPillClass } from '@/components/ui/chip';
import { cx } from '@/components/ui/classnames';
import { ArrowRightIcon, CloseIcon, HistoryIcon, SearchIcon } from '@/components/ui/icons';
import { categoryHref } from '@/features/catalog/search-params';
import { useRecentSearches } from './use-recent-searches';

const SearchProductSuggestions = dynamic(() =>
  import('./search-product-suggestions').then((module) => module.SearchProductSuggestions),
);

const QUICK_DISCOVERY_LINKS = [
  { label: 'New Arrivals', href: '/new-arrivals' },
  { label: 'Sale', href: '/sale' },
  { label: 'Collections', href: '/collections' },
  { label: 'All Pieces', href: '/shop' },
] as const;

export interface SearchDropdownPanelProps {
  readonly categories?: readonly StorefrontCategoryDto[] | undefined;
  readonly className?: string | undefined;
  readonly isMobile?: boolean | undefined;
  readonly onClose?: (() => void) | undefined;
  readonly onSelectTerm: (term: string) => void;
  readonly organizationId?: string | undefined;
  readonly query: string;
}

export function SearchDropdownPanel({
  categories,
  className,
  isMobile = false,
  onClose,
  onSelectTerm,
  organizationId,
  query,
}: SearchDropdownPanelProps) {
  const { recentSearches, removeRecentSearch, clearRecentSearches } = useRecentSearches();
  const trimmedQuery = query.trim();
  const hasQuery = trimmedQuery.length > 0;
  const suggestionTerm = normalizeStorefrontSearchTerm(query);
  const topCategories = (categories ?? []).filter((category) => category.parentId === null).slice(0, 6);

  return (
    <div
      className={cx(
        'w-full rounded-2xl border border-border-subtle bg-surface-container-lowest/98 shadow-floating backdrop-blur-2xl transition-colors duration-150',
        isMobile ? 'p-3.5' : 'p-4',
        className,
      )}
    >
      {hasQuery ? (
        <div className="space-y-2.5">
          <button
            className="group flex min-h-11 w-full cursor-pointer items-center justify-between rounded-full bg-surface-container-low px-4 py-2 text-left text-on-surface transition-colors duration-150 hover:bg-primary-fixed/35 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            onClick={() => onSelectTerm(trimmedQuery)}
            onMouseDown={(event) => event.preventDefault()}
            type="button"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-white">
                <SearchIcon size={14} />
              </span>
              <span className="truncate text-body-md">
                <span className="text-on-surface-variant">Search for </span>
                <span className="font-semibold text-primary">&ldquo;{trimmedQuery}&rdquo;</span>
              </span>
            </div>
            <ArrowRightIcon
              aria-hidden="true"
              className="shrink-0 text-primary transition-transform duration-150 group-hover:translate-x-0.5"
              size={15}
            />
          </button>

          {organizationId && [...suggestionTerm].length >= 2 ? (
            <SearchProductSuggestions
              onNavigate={onClose}
              organizationId={organizationId}
              term={suggestionTerm}
            />
          ) : null}
        </div>
      ) : (
        <div className="space-y-4">
          {recentSearches.length > 0 && (
            <div className="border-b border-border-subtle pb-3.5">
              <div className="mb-2 flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-on-surface-variant">
                  <HistoryIcon size={13} />
                  <span className="text-label-sm font-semibold tracking-wider uppercase">
                    Recent
                  </span>
                </div>
                <button
                  className="cursor-pointer text-label-sm font-medium text-on-surface-variant underline decoration-border underline-offset-2 transition-colors hover:text-primary hover:decoration-primary"
                  onClick={clearRecentSearches}
                  onMouseDown={(event) => event.preventDefault()}
                  type="button"
                >
                  Clear all
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {recentSearches.map((term) => (
                  <div
                    className="inline-flex min-h-8 items-center gap-1 rounded-full bg-surface-container-low pl-3 pr-1.5 text-label-sm text-on-surface transition-colors duration-150 hover:bg-surface-container"
                    key={term}
                  >
                    <button
                      className="cursor-pointer font-medium transition-colors hover:text-primary"
                      onClick={() => onSelectTerm(term)}
                      onMouseDown={(event) => event.preventDefault()}
                      type="button"
                    >
                      {term}
                    </button>
                    <button
                      aria-label={`Remove ${term} from recent searches`}
                      className="flex size-5 cursor-pointer items-center justify-center rounded-full text-on-surface-variant/70 transition-colors hover:bg-surface-container-highest hover:text-primary"
                      onClick={() => removeRecentSearch(term)}
                      onMouseDown={(event) => event.preventDefault()}
                      type="button"
                    >
                      <CloseIcon size={11} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {topCategories.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-label-sm font-semibold tracking-wider text-on-surface-variant uppercase">
                  Categories
                </span>
                {!isMobile && (
                  <span className="text-[11px] text-on-surface-variant/70">
                    Press ↵ to search · Esc to close
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {topCategories.map((category) => (
                  <Link
                    className={categoryPillClass({ className: 'min-h-8 px-3.5 py-1 text-label-sm' })}
                    href={categoryHref(category.path)}
                    key={category.id}
                    onClick={() => onClose?.()}
                    onMouseDown={(event) => event.preventDefault()}
                    prefetch={false}
                  >
                    {category.name}
                  </Link>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border-subtle pt-3">
            {QUICK_DISCOVERY_LINKS.map((item) => (
              <Link
                className="text-label-sm font-semibold text-primary underline decoration-primary/30 underline-offset-4 transition-colors duration-150 hover:text-primary-hover hover:decoration-primary"
                href={item.href}
                key={item.href}
                onClick={() => onClose?.()}
                onMouseDown={(event) => event.preventDefault()}
                prefetch={false}
              >
                {item.label}
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
