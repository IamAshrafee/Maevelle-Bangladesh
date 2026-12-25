'use client';

import { useEffect, useId, useRef, type MouseEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AnimatePresence,
  LayoutGroup,
  MAEVELLE_EASE,
  MAEVELLE_EXIT_EASE,
  m,
} from '@/components/motion/storefront-motion';
import { filterChipClass } from '@/components/ui/chip';
import { CloseIcon } from '@/components/ui/icons';
import { ScrollRailFades, useScrollRailEdges } from '@/components/ui/scroll-rail-fades';
import { readRestoredRailOffset } from '@/lib/navigation/scroll-memory';
import { useCatalogTransition } from './catalog-transition';

export type AppliedFilterChipItem = {
  readonly key: string;
  readonly label: ReactNode;
  readonly name: string;
  readonly href: string;
};

/**
 * Horizontally scrollable active filter chip rail with scoped layout projection
 * so dismissing a filter smoothly reflows remaining chips without shifting scroll
 * or wiping the visible grid into a skeleton.
 */
export function CatalogFilterChips({
  chips,
  trailing,
}: {
  readonly chips: readonly AppliedFilterChipItem[];
  readonly trailing?: ReactNode;
}) {
  const groupId = useId();
  const railRef = useRef<HTMLDivElement>(null);
  const { overflow } = useScrollRailEdges(railRef, chips.length);
  const router = useRouter();
  const { startTransition } = useCatalogTransition();

  useEffect(() => {
    const el = railRef.current;
    if (!el) return;
    const restored = readRestoredRailOffset('catalog-applied-filters');
    if (restored !== undefined) {
      el.scrollLeft = restored;
    }
  }, []);

  const handleChipClick = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    startTransition(() => {
      router.push(href, { scroll: false });
    });
  };

  return (
    <LayoutGroup id={`${groupId}-applied-filters`}>
      <nav aria-label="Applied filters" className="relative min-w-0">
        <ScrollRailFades
          leftClassName="-left-gutter md:hidden"
          overflow={overflow}
          rightClassName="-right-gutter md:hidden"
        />
        <m.div
          className="-mx-gutter flex items-center gap-2 overflow-x-auto overscroll-x-contain px-gutter py-0.5 no-scrollbar md:mx-0 md:flex-wrap md:px-0"
          data-scroll-rail="catalog-applied-filters"
          layoutScroll
          ref={railRef}
        >
          <AnimatePresence initial={false} mode="popLayout">
            {chips.map(({ key, label, name, href }) => (
              <m.div
                key={key}
                animate={{ opacity: 1, scale: 1 }}
                exit={{
                  opacity: 0,
                  scale: 0.9,
                  transition: { duration: 0.14, ease: MAEVELLE_EXIT_EASE },
                }}
                initial={{ opacity: 0, scale: 0.9 }}
                layout="position"
                transition={{ duration: 0.2, ease: MAEVELLE_EASE }}
                className="shrink-0"
              >
                <Link
                  href={href}
                  aria-label={`Remove filter: ${name}`}
                  scroll={false}
                  prefetch={false}
                  onClick={(event) => handleChipClick(event, href)}
                  className={filterChipClass()}
                >
                  <span className="whitespace-nowrap">{label}</span>
                  <CloseIcon aria-hidden="true" size={12} className="shrink-0" />
                </Link>
              </m.div>
            ))}
          </AnimatePresence>
          {trailing}
        </m.div>
      </nav>
    </LayoutGroup>
  );
}
