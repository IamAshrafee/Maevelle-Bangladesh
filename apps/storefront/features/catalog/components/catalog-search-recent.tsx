'use client';

import { useRouter } from 'next/navigation';
import { useRecentSearches } from '@/components/layout/use-recent-searches';
import { cx } from '@/components/ui/classnames';
import { CloseIcon, HistoryIcon } from '@/components/ui/icons';

export function CatalogSearchRecent({
  centered = false,
  className,
}: {
  readonly centered?: boolean;
  readonly className?: string;
}) {
  const router = useRouter();
  const { recentSearches, addRecentSearch, removeRecentSearch, clearRecentSearches } =
    useRecentSearches();

  if (!recentSearches.length) return null;

  const handleSelect = (term: string) => {
    addRecentSearch(term);
    router.push(`/search?q=${encodeURIComponent(term)}`);
  };

  return (
    <section
      aria-label="Recent searches"
      className={cx('space-y-2.5', centered && 'mx-auto max-w-2xl text-center', className)}
    >
      <div
        className={cx(
          'flex items-center gap-3',
          centered ? 'justify-center' : 'justify-between',
        )}
      >
        <h2 className="inline-flex items-center gap-1.5 text-label-sm font-semibold tracking-[0.12em] text-on-surface-variant uppercase">
          <HistoryIcon aria-hidden="true" size={13} />
          <span>Recent searches</span>
        </h2>
        <button
          className="cursor-pointer text-label-sm font-medium text-on-surface-variant underline decoration-border underline-offset-4 transition-colors hover:text-primary hover:decoration-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          onClick={clearRecentSearches}
          type="button"
        >
          Clear all
        </button>
      </div>

      <div className={cx('flex flex-wrap gap-2', centered && 'justify-center')}>
        {recentSearches.map((term) => (
          <div
            className="inline-flex min-h-9 items-center gap-1 rounded-full bg-surface-container-low pl-3.5 pr-1.5 text-label-md text-on-surface transition-colors duration-150 hover:bg-surface-container pointer-coarse:min-h-10"
            key={term}
          >
            <button
              className="cursor-pointer font-medium transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              onClick={() => handleSelect(term)}
              type="button"
            >
              {term}
            </button>
            <button
              aria-label={`Remove ${term} from recent searches`}
              className="flex size-6 cursor-pointer items-center justify-center rounded-full text-on-surface-variant/70 transition-colors hover:bg-surface-container-highest hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              onClick={() => removeRecentSearch(term)}
              type="button"
            >
              <CloseIcon size={12} />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
