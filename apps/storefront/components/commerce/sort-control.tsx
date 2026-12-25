'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { SortDrawer, type SortDrawerOption } from '@/components/commerce/sort-drawer';
import {
  AnimatePresence,
  MAEVELLE_EASE,
  MAEVELLE_EXIT_EASE,
  m,
} from '@/components/motion/storefront-motion';
import { cx } from '@/components/ui/classnames';
import { CheckIcon, ChevronDownIcon } from '@/components/ui/icons';

export type SortControlOption<T extends string> = SortDrawerOption<T> & {
  /** Optional shorter label shown inside the compact trigger pill. */
  readonly shortLabel?: string;
};

export type SortControlProps<T extends string> = {
  readonly ariaLabel?: string;
  readonly className?: string;
  readonly disabled?: boolean;
  readonly drawerTitle?: string;
  readonly drawerSubtitle?: string;
  readonly itemCount?: number | undefined;
  readonly label?: string;
  readonly onChange: (value: T) => void;
  readonly options: readonly SortControlOption<T>[];
  readonly resetValue?: T | undefined;
  readonly showReset?: boolean;
  readonly value: T;
};

/**
 * Canonical reusable Sort trigger across the Storefront.
 * - Mobile (< md): opens the tactile SortDrawer bottom sheet.
 * - Desktop (md+): opens a keyboard-accessible floating popover menu.
 */
export function SortControl<T extends string>({
  ariaLabel = 'Sort items',
  className,
  disabled = false,
  drawerSubtitle = 'Collection',
  drawerTitle = 'Sort',
  itemCount,
  label = 'Sort',
  onChange,
  options,
  resetValue,
  showReset = true,
  value,
}: SortControlProps<T>) {
  const pathname = usePathname();
  const menuId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  // Close sort popover/sheet cleanly on route transitions or Back/Forward traversal.
  useEffect(() => {
    setMenuOpen(false);
    setSheetOpen(false);
  }, [pathname]);
  useEffect(() => {
    const closeOnPopState = () => {
      setMenuOpen(false);
      setSheetOpen(false);
    };
    window.addEventListener('popstate', closeOnPopState, { passive: true });
    return () => window.removeEventListener('popstate', closeOnPopState);
  }, []);

  const current = options.find((option) => option.id === value) ?? options[0];
  const pillText = current?.shortLabel ?? current?.title ?? label;

  useEffect(() => {
    if (!menuOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const container = wrapRef.current?.querySelector<HTMLElement>('[role="menu"]');
    const target =
      container?.querySelector<HTMLElement>('[aria-checked="true"]') ??
      container?.querySelector<HTMLElement>('[role="menuitemradio"]');
    target?.focus();
  }, [menuOpen]);

  const handleTrigger = () => {
    if (disabled) return;
    if (typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches) {
      setMenuOpen((open) => !open);
    } else {
      setSheetOpen(true);
    }
  };

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'),
    );
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(currentIndex + 1) % items.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  const handleBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    if (!menuOpen) return;
    const nextTarget = event.relatedTarget as Node | null;
    if (!nextTarget || !wrapRef.current?.contains(nextTarget)) {
      setMenuOpen(false);
    }
  };

  return (
    <>
      <div className={cx('relative shrink-0', className)} onBlur={handleBlur} ref={wrapRef}>
        <button
          aria-controls={menuOpen ? menuId : undefined}
          aria-disabled={disabled || undefined}
          aria-expanded={menuOpen || sheetOpen}
          aria-haspopup="menu"
          aria-label={`${ariaLabel}: ${current?.title ?? pillText}`}
          className={cx(
            'inline-flex min-h-10 max-w-full shrink-0 cursor-pointer select-none touch-manipulation items-center gap-1.5 rounded-full bg-surface-container-low px-3.5 text-label-md font-semibold text-on-surface sm:px-4 pointer-coarse:min-h-11 press-chip',
            'hover:bg-surface-container',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
            (menuOpen || sheetOpen) && 'bg-surface-container text-primary',
            disabled && 'cursor-wait opacity-60',
          )}
          onClick={handleTrigger}
          ref={triggerRef}
          type="button"
        >
          <span className="hidden font-medium text-on-surface-variant sm:inline">{label}:</span>
          <span className="truncate">{pillText}</span>
          <ChevronDownIcon
            aria-hidden="true"
            className={cx(
              'shrink-0 text-on-surface-variant transition-transform duration-150',
              menuOpen && 'rotate-180 text-primary',
            )}
            size={15}
          />
        </button>

        <AnimatePresence initial={false}>
          {menuOpen && (
            <m.div
              key="sort-popover"
              aria-label={ariaLabel}
              initial={{ opacity: 0, y: -4, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{
                opacity: 0,
                y: -3,
                scale: 0.985,
                transition: { duration: 0.12, ease: MAEVELLE_EXIT_EASE },
              }}
              transition={{ duration: 0.16, ease: MAEVELLE_EASE }}
              className="absolute right-0 top-full z-30 mt-2 hidden w-64 origin-top-right rounded-2xl border border-border-subtle bg-surface-container-lowest p-1.5 shadow-floating md:block"
              id={menuId}
              onKeyDown={handleMenuKeyDown}
              role="menu"
            >
              {options.map((option) => {
                const selected = value === option.id;
                const Icon = option.icon;
                return (
                  <button
                    aria-checked={selected}
                    className={cx(
                      'flex w-full cursor-pointer select-none items-center gap-3 rounded-xl px-3 py-2.5 text-left press-row focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
                      selected
                        ? 'bg-primary-fixed/30 text-primary active:bg-primary-fixed/45'
                        : 'text-on-surface hover:bg-surface-container-low',
                    )}
                    key={option.id}
                    onClick={() => {
                      setMenuOpen(false);
                      onChange(option.id);
                    }}
                    role="menuitemradio"
                    type="button"
                  >
                    <Icon
                      aria-hidden="true"
                      className={selected ? 'text-primary' : 'text-on-surface-variant'}
                      size={16}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-label-md font-semibold">{option.title}</span>
                      <span className="block text-[11px] leading-snug text-on-surface-variant">
                        {option.subtitle}
                      </span>
                    </span>
                    {selected && (
                      <CheckIcon aria-hidden="true" className="shrink-0 text-primary" size={15} />
                    )}
                  </button>
                );
              })}
            </m.div>
          )}
        </AnimatePresence>
      </div>

      <SortDrawer<T>
        isOpen={sheetOpen}
        itemCount={itemCount}
        onClose={() => setSheetOpen(false)}
        onSelectSort={onChange}
        options={options}
        resetValue={resetValue ?? options[0]?.id}
        selectedSort={value}
        showReset={showReset}
        title={drawerTitle}
        vaultSubtitle={drawerSubtitle}
      />
    </>
  );
}
