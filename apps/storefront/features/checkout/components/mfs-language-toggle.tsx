'use client';

import { useId } from 'react';
import type { MfsGuideLanguage } from '@maevelle/contracts';
import { LayoutGroup, MotionIndicator } from '@/components/motion/storefront-motion';

/** Compact pill-group toggle matching the storefront mobile bottom-nav aesthetic. */
export function MfsLanguageToggle({
  value,
  onChange,
  ariaLabel = 'Payment instruction language',
}: {
  readonly value: MfsGuideLanguage;
  readonly onChange: (lang: MfsGuideLanguage) => void;
  readonly ariaLabel?: string;
}) {
  const groupId = useId();

  return (
    <LayoutGroup id={`${groupId}-mfs-lang`}>
      <div
        role="group"
        aria-label={ariaLabel}
        className="inline-flex items-center rounded-full border border-border-subtle bg-surface-container-lowest p-0.5 shadow-2xs"
      >
        {(
          [
            { id: 'en', label: 'EN' },
            { id: 'bn', label: 'বাংলা' },
          ] as const
        ).map((option) => {
          const active = value === option.id;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(option.id)}
              className={`relative min-h-10 rounded-full px-3.5 py-1 text-xs font-semibold transition-colors duration-150 press-chip select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${
                active ? 'text-white' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {active ? (
                <MotionIndicator
                  layoutId="mfs-lang-pill"
                  className="rounded-full bg-primary shadow-2xs"
                />
              ) : null}
              <span className="relative z-10">{option.label}</span>
            </button>
          );
        })}
      </div>
    </LayoutGroup>
  );
}
