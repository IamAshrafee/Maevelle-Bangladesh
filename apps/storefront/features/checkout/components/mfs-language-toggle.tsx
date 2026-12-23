'use client';

import type { MfsGuideLanguage } from '@maevelle/contracts';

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
  return (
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
            className={`min-h-10 rounded-full px-3.5 py-1 text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${
              active
                ? 'bg-primary text-white shadow-2xs'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
