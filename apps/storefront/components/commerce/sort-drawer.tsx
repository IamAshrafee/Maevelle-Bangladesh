'use client';

import { type ComponentType, useEffect, useRef, useState } from 'react';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { cx } from '@/components/ui/classnames';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  ClockIcon,
  FlameIcon,
  type IconProps,
  RotateCcwIcon,
  SparklesIcon,
  StarIcon,
} from '@/components/ui/icons';

export type SortOption = 'featured' | 'newest' | 'popular' | 'price_asc' | 'price_desc' | 'rating';

export type SortDrawerOption<T extends string = SortOption> = {
  readonly badge?: string;
  readonly icon: ComponentType<IconProps>;
  readonly id: T;
  readonly subtitle: string;
  readonly title: string;
};

export type SortDrawerProps<T extends string = SortOption> = {
  isOpen: boolean;
  itemCount?: number | undefined;
  onClose: () => void;
  onSelectSort: (option: T) => void;
  options?: readonly SortDrawerOption<T>[];
  resetValue?: T | undefined;
  selectedSort: T;
  showReset?: boolean;
  title?: string;
  vaultSubtitle?: string;
};

const defaultSortOptions: readonly SortDrawerOption<SortOption>[] = [
  {
    id: 'featured',
    title: 'Featured & Curated',
    subtitle: 'Curated highlights & staff favorites',
    icon: SparklesIcon,
  },
  {
    id: 'newest',
    title: 'Newest Arrivals',
    subtitle: 'Latest additions to our collection',
    icon: ClockIcon,
  },
  {
    id: 'popular',
    title: 'Most Popular',
    subtitle: 'Most loved by our customers across Bangladesh',
    badge: 'Trending',
    icon: FlameIcon,
  },
  {
    id: 'price_asc',
    title: 'Price: Low to High',
    subtitle: 'Affordable finds first',
    icon: ArrowUpIcon,
  },
  {
    id: 'price_desc',
    title: 'Price: High to Low',
    subtitle: 'Fine statement pieces first',
    icon: ArrowDownIcon,
  },
  {
    id: 'rating',
    title: 'Customer Rating',
    subtitle: 'Top-reviewed with 4.8★ and above',
    icon: StarIcon,
  },
];

export function SortDrawer<T extends string = SortOption>({
  isOpen,
  itemCount,
  onClose,
  onSelectSort,
  options,
  resetValue,
  selectedSort,
  showReset = true,
  title = 'Sort Collection',
  vaultSubtitle = 'Curated Collection',
}: SortDrawerProps<T>) {
  const resolvedOptions = (options ?? defaultSortOptions) as readonly SortDrawerOption<T>[];
  const effectiveReset = (resetValue ?? resolvedOptions[0]?.id) as T | undefined;
  const [activeSort, setActiveSort] = useState<T>(selectedSort);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sync state when opened
  useEffect(() => {
    setActiveSort(selectedSort);
  }, [selectedSort, isOpen]);

  // Clear pending close timeout on unmount or close so stale callbacks never fire
  useEffect(() => {
    if (!isOpen && closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    return () => {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [isOpen]);

  const scheduleClose = () => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      onClose();
    }, 180);
  };

  const handleSelect = (optionId: T) => {
    setActiveSort(optionId);
    onSelectSort(optionId);
    // Brief tactile delay so the user sees the selection confirmation before closing
    scheduleClose();
  };

  const handleReset = () => {
    if (effectiveReset === undefined) return;
    setActiveSort(effectiveReset);
    onSelectSort(effectiveReset);
    scheduleClose();
  };

  const subtitle =
    itemCount !== undefined
      ? `${itemCount.toLocaleString('en-BD')} ${itemCount === 1 ? 'piece' : 'pieces'} · ${vaultSubtitle}`
      : vaultSubtitle;

  return (
    <BottomSheet
      className="sm:max-w-lg"
      footer={
        showReset && effectiveReset !== undefined ? (
          <button
            className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-surface-container-low font-label-md text-label-md font-semibold text-on-surface transition-[background-color,transform] duration-150 ease-maevelle hover:bg-surface-container active:scale-98 motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            onClick={handleReset}
            type="button"
          >
            <RotateCcwIcon className="text-on-surface-variant" size={16} />
            <span>Reset to Default</span>
          </button>
        ) : undefined
      }
      isOpen={isOpen}
      onClose={onClose}
      subtitle={subtitle}
      title={title}
    >
      {/* Scrollable Options List */}
      <div
        aria-label={title}
        className="divide-y divide-border-subtle/70 overflow-y-auto py-2"
        role="radiogroup"
      >
        {resolvedOptions.map((opt) => {
          const isSelected = activeSort === opt.id;
          const Icon = opt.icon;

          return (
            <button
              aria-checked={isSelected}
              className={cx(
                'group flex w-full cursor-pointer items-center justify-between px-4 py-3.5 text-left transition-colors duration-150 ease-maevelle select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus sm:px-6',
                isSelected
                  ? 'bg-primary-fixed/25 hover:bg-primary-fixed/35'
                  : 'hover:bg-surface-container-low',
              )}
              key={opt.id}
              onClick={() => handleSelect(opt.id)}
              role="radio"
              type="button"
            >
              <div className="flex min-w-0 items-center gap-3">
                <div
                  className={cx(
                    'flex size-9 shrink-0 items-center justify-center rounded-full transition-colors duration-150',
                    isSelected
                      ? 'bg-primary/10 text-primary'
                      : 'bg-surface-container text-on-surface-variant group-hover:text-primary',
                  )}
                >
                  <Icon size={18} />
                </div>
                <div className="flex min-w-0 flex-col">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cx(
                        'font-headline-sm text-body-md transition-colors',
                        isSelected
                          ? 'font-semibold text-primary'
                          : 'font-medium text-on-surface group-hover:text-primary',
                      )}
                    >
                      {opt.title}
                    </span>
                    {opt.badge && (
                      <span className="rounded-full bg-primary px-1.5 py-0.5 font-label-sm text-[9px] font-bold tracking-wider text-white uppercase shadow-xs">
                        {opt.badge}
                      </span>
                    )}
                  </div>
                  <span className="text-body-sm text-[11px] text-on-surface-variant">
                    {opt.subtitle}
                  </span>
                </div>
              </div>

              {/* Radio Selector */}
              {isSelected ? (
                <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-white shadow-xs">
                  <CheckIcon className="text-white" size={14} strokeWidth="3" />
                </div>
              ) : (
                <div className="flex size-5 shrink-0 items-center justify-center rounded-full border border-outline-variant bg-transparent transition-colors group-hover:border-primary/40" />
              )}
            </button>
          );
        })}
      </div>
    </BottomSheet>
  );
}
