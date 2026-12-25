'use client';

import { useId, useState } from 'react';
import {
  AnimatePresence,
  AnimatedListRow,
  LayoutGroup,
  MAEVELLE_EASE,
  MotionChevron,
  MotionCollapse,
  MotionCount,
  MotionIndicator,
  m,
} from '@/components/motion/storefront-motion';
import { ChevronDownIcon, CloseIcon } from '@/components/ui/icons';

const DEMO_TABS = [
  { id: 'overview', label: 'Overview', note: 'Asymmetric porcelain glide with critically damped spring physics.' },
  { id: 'fabric', label: 'Materials', note: 'Shared-element indicator moves behind labels — zero text distortion.' },
  { id: 'shipping', label: 'Delivery', note: 'Scroll-safe inside horizontal rails via layoutScroll.' },
] as const;

/**
 * Interactive reference specimen for `/design-system` showcasing Maevelle's
 * Motion spatial continuity primitives for desktop and real-device QA.
 */
export function SpatialTransitionsSpecimen() {
  const scopeId = useId();
  const accordionPanelId = useId();
  const [activeTab, setActiveTab] = useState<(typeof DEMO_TABS)[number]['id']>('overview');
  const [accordionOpen, setAccordionOpen] = useState(false);
  const [count, setCount] = useState(1);
  const [chips, setChips] = useState<readonly string[]>(['Silk', 'Under ৳3,500', 'In Stock']);
  const currentTab = DEMO_TABS.find((t) => t.id === activeTab) ?? DEMO_TABS[0];

  const resetChips = () => setChips(['Silk', 'Under ৳3,500', 'In Stock']);

  return (
    <div className="space-y-4 rounded-xl border border-primary/20 bg-primary-fixed-dim/10 p-4 shadow-xs sm:col-span-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-primary" />
          <h3 className="font-headline-sm text-sm font-semibold text-primary">
            Spatial Transitions — Motion Continuity Lab (Async domMax)
          </h3>
        </div>
        <span className="rounded-full bg-primary/10 px-2 py-0.5 font-label-sm text-[10px] font-bold text-primary">
          layoutId · MotionCollapse · MotionCount · Reduced-Motion Safe
        </span>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {/* Gliding Tabs */}
        <div className="space-y-2.5 rounded-xl border border-border-subtle bg-surface-container-lowest p-3.5">
          <p className="font-label-sm text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
            1. Gliding Tab Indicator
          </p>
          <LayoutGroup id={`${scopeId}-specimen-tabs`}>
            <div
              role="tablist"
              aria-label="Spatial transition demo tabs"
              className="grid grid-cols-3 rounded-full border border-border-subtle bg-surface-container-low p-1"
            >
              {DEMO_TABS.map((tab) => {
                const selected = tab.id === activeTab;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative min-h-9 rounded-full px-2 text-xs font-semibold transition-colors duration-150 press-chip select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${
                      selected ? 'text-white' : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {selected ? (
                      <MotionIndicator
                        layoutId="specimen-tab-pill"
                        className="rounded-full bg-primary shadow-xs"
                      />
                    ) : null}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
          <AnimatePresence initial={false} mode="wait">
            <m.p
              key={currentTab.id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -3 }}
              transition={{ duration: 0.16, ease: MAEVELLE_EASE }}
              className="text-caption leading-relaxed text-on-surface-variant"
            >
              {currentTab.note}
            </m.p>
          </AnimatePresence>
        </div>

        {/* Smooth Accordion */}
        <div className="space-y-2.5 rounded-xl border border-border-subtle bg-surface-container-lowest p-3.5">
          <p className="font-label-sm text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
            2. MotionCollapse Disclosure
          </p>
          <div className="rounded-xl border border-border-subtle bg-surface-container-low/55">
            <button
              aria-controls={accordionPanelId}
              aria-expanded={accordionOpen}
              type="button"
              onClick={() => setAccordionOpen((open) => !open)}
              className="flex min-h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3 text-left text-xs font-semibold text-on-surface transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus press-row"
            >
              <span>Care &amp; Packaging Details</span>
              <MotionChevron className="text-on-surface-variant" open={accordionOpen}>
                <ChevronDownIcon size={15} />
              </MotionChevron>
            </button>
            <MotionCollapse
              id={accordionPanelId}
              innerClassName="border-t border-border-subtle px-3 py-2.5 text-caption leading-relaxed text-on-surface-variant"
              open={accordionOpen}
            >
              <p>
                Clips strictly while animating height and restores{' '}
                <code className="rounded bg-surface-container px-1 text-[11px] text-on-surface">
                  overflow: visible
                </code>{' '}
                at rest so focus rings never clip.
              </p>
              <button
                type="button"
                className="mt-2 inline-flex min-h-8 items-center rounded-full border border-border-strong px-3 text-[11px] font-semibold text-on-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                Focus ring check
              </button>
            </MotionCollapse>
          </div>
        </div>

        {/* Animated Counter & Dynamic Chips */}
        <div className="space-y-2.5 rounded-xl border border-border-subtle bg-surface-container-lowest p-3.5">
          <p className="font-label-sm text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
            3. Counter &amp; Chip Reflow
          </p>
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex h-9 items-center overflow-hidden rounded-lg border border-outline-variant/60 bg-surface-container-lowest">
              <button
                type="button"
                aria-label="Decrease demo count"
                onClick={() => setCount((n) => Math.max(0, n - 1))}
                className="flex h-full w-9 items-center justify-center font-semibold text-on-surface-variant press-chip hover:bg-surface-container-low focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
              >
                −
              </button>
              <span className="flex w-9 items-center justify-center text-sm font-semibold text-on-surface">
                <MotionCount value={count} />
              </span>
              <button
                type="button"
                aria-label="Increase demo count"
                onClick={() => setCount((n) => Math.min(99, n + 1))}
                className="flex h-full w-9 items-center justify-center font-semibold text-on-surface-variant press-chip hover:bg-surface-container-low focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
              >
                +
              </button>
            </div>
            <button
              type="button"
              onClick={resetChips}
              className="rounded-full bg-surface-container-low px-3 py-1.5 text-[11px] font-semibold text-primary press-chip hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              Reset chips
            </button>
          </div>
          <LayoutGroup id={`${scopeId}-specimen-chips`}>
            <ul className="flex flex-wrap gap-1.5">
              <AnimatePresence initial={false}>
                {chips.map((chip) => (
                  <AnimatedListRow as="li" key={chip}>
                    <button
                      type="button"
                      onClick={() => setChips((current) => current.filter((item) => item !== chip))}
                      className="inline-flex min-h-8 items-center gap-1 rounded-full bg-secondary-fixed px-2.5 py-1 text-[11px] font-semibold text-on-secondary-fixed press-chip hover:bg-secondary-fixed-dim focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                    >
                      <span>{chip}</span>
                      <CloseIcon size={11} />
                    </button>
                  </AnimatedListRow>
                ))}
              </AnimatePresence>
            </ul>
          </LayoutGroup>
        </div>
      </div>
    </div>
  );
}
