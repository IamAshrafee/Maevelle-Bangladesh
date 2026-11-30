'use client';

import { useId, useState } from 'react';
import type { StorefrontDiscoveryFacetDto } from '@maevelle/contracts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export const catalogChoiceClass =
  'flex min-h-12 cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-body-md hover:bg-surface-container-low';
export const catalogControlClass =
  'size-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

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
    <fieldset className="min-w-0 py-4">
      <legend className="sr-only">{facet.label}</legend>
      <p aria-hidden="true" className="text-headline-sm font-semibold wrap-anywhere">
        {facet.label}
      </p>
      {expanded && manyOptions && (
        <Input
          aria-label={`Find a ${facet.label} option`}
          className="my-2 max-md:text-base pointer-coarse:text-base"
          type="search"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.preventDefault();
          }}
        />
      )}
      <div id={id}>
        {facet.options.map((option, index) => {
          const active = checked.has(option.value);
          const visible =
            active ||
            (expanded ? normalizeLabel(option.label).includes(needle) : index < visibleOptionLimit);
          return (
            <div key={option.value} hidden={!visible}>
              <label className={catalogChoiceClass}>
                <input
                  className={catalogControlClass}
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
                <span className="flex-1 wrap-anywhere">{option.label}</span>
                <span className="tabular-nums text-on-surface-variant">{option.count}</span>
              </label>
            </div>
          );
        })}
      </div>
      {expanded && needle && !matchingCount && (
        <p role="status" className="py-2 text-body-sm text-on-surface-variant">
          No matching options.
        </p>
      )}
      {manyOptions && (
        <Button
          type="button"
          variant="ghost"
          aria-controls={id}
          aria-expanded={expanded}
          onClick={() => {
            setQuery('');
            setExpanded(!expanded);
          }}
        >
          {expanded ? 'Show fewer options' : `Show all ${facet.options.length} options`}
        </Button>
      )}
    </fieldset>
  );
}
