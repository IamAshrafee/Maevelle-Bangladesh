'use client';

import { useId, useState } from 'react';
import type { StorefrontDiscoveryFacetDto } from '@maevelle/contracts';
import { MotionCollapse } from '@/components/motion/storefront-motion';
import { cx } from '@/components/ui/classnames';
import { SearchIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';

export const catalogChoicePillClass = cx(
  'inline-flex min-h-9 max-w-full cursor-pointer touch-manipulation items-center gap-1.5 rounded-full bg-surface-container-low px-3.5 py-1.5 text-label-md font-medium text-on-surface select-none pointer-coarse:min-h-10',
  'press-chip hover:bg-surface-container',
  'peer-checked:bg-primary peer-checked:font-semibold peer-checked:text-white peer-checked:shadow-xs',
  'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus',
);

export const catalogHiddenInputClass = 'peer sr-only';

const visibleOptionLimit = 8;

function normalizeLabel(label: string) {
  return label.normalize('NFC').trim().toLowerCase();
}

export function CatalogFacetOptions({
  facet,
  selected,
}: {
  readonly facet: StorefrontDiscoveryFacetDto;
  readonly selected: ReadonlySet<string>;
}) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [checked, setChecked] = useState(
    () =>
      new Set(
        facet.options
          .map(({ value }) => value)
          .filter((value) => selected.has(`${facet.key}=${value}`)),
      ),
  );
  const needle = normalizeLabel(query);
  const manyOptions = facet.options.length > visibleOptionLimit;
  const matchingCount = facet.options.filter(({ label }) =>
    normalizeLabel(label).includes(needle),
  ).length;

  return (
    <fieldset className="min-w-0 py-5">
      <legend className="sr-only">{facet.label}</legend>
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <p aria-hidden="true" className="text-headline-sm font-semibold text-on-surface wrap-anywhere">
          {facet.label}
        </p>
        {checked.size > 0 && (
          <span className="text-caption font-semibold tabular-nums text-primary">
            {checked.size} selected
          </span>
        )}
      </div>

      {manyOptions && (
        <MotionCollapse innerClassName="pb-3" open={expanded}>
          <Input
            aria-label={`Find a ${facet.label} option`}
            autoComplete="off"
            autoCorrect="off"
            className="rounded-full text-base lg:text-body-sm pointer-coarse:text-base"
            enterKeyHint="search"
            inputMode="search"
            leftIcon={<SearchIcon className="text-on-surface-variant" size={16} />}
            placeholder={`Search ${facet.label.toLowerCase()}…`}
            sizeVariant="md"
            spellCheck={false}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.preventDefault();
            }}
          />
        </MotionCollapse>
      )}

      <div className="flex flex-wrap gap-2" id={id}>
        {facet.options.map((option, index) => {
          const active = checked.has(option.value);
          const visible =
            active ||
            (expanded ? normalizeLabel(option.label).includes(needle) : index < visibleOptionLimit);
          return (
            <label className="relative min-w-0" hidden={!visible} key={option.value}>
              <input
                className={catalogHiddenInputClass}
                name="facet"
                value={`${facet.key}=${option.value}`}
                type="checkbox"
                checked={active}
                onChange={(event) => {
                  const select = event.target.checked;
                  setChecked((current) => {
                    const next = new Set(current);
                    if (select) next.add(option.value);
                    else next.delete(option.value);
                    return next;
                  });
                }}
              />
              <span className={catalogChoicePillClass}>
                <span className="wrap-anywhere">{option.label}</span>
                <span className="text-[11px] font-medium tabular-nums opacity-70">
                  {option.count}
                </span>
              </span>
            </label>
          );
        })}
      </div>

      <MotionCollapse open={expanded && Boolean(needle) && !matchingCount}>
        <p role="status" className="pt-2.5 text-body-sm text-on-surface-variant">
          No matching options.
        </p>
      </MotionCollapse>

      {manyOptions && (
        <button
          aria-controls={id}
          aria-expanded={expanded}
          className="mt-3 inline-flex min-h-8 cursor-pointer items-center rounded-full px-1 text-label-md font-semibold text-primary underline decoration-primary/40 underline-offset-4 transition-colors duration-150 hover:text-primary-hover hover:decoration-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          onClick={() => {
            setQuery('');
            setExpanded(!expanded);
          }}
          type="button"
        >
          {expanded ? 'Show fewer' : `Show all ${facet.options.length}`}
        </button>
      )}
    </fieldset>
  );
}
