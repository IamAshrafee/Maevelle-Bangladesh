'use client';

import { useId, useState, type FormEvent } from 'react';
import {
  compareMoneyAmounts,
  storefrontDiscoveryLimits as limits,
  type StorefrontDiscoveryFacetDto,
  type StorefrontDiscoveryResultDto,
} from '@maevelle/contracts';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  availabilityLabels,
  catalogMoneyPattern,
  parseCatalogSearchParams,
  type CatalogQuery,
} from '../search-params';

type FilterSheetProps = {
  readonly open: boolean;
  readonly close: () => void;
  readonly apply: (filters: CatalogQuery) => void;
  readonly query: CatalogQuery;
  readonly facets: readonly StorefrontDiscoveryFacetDto[];
  readonly availability: StorefrontDiscoveryResultDto['filters']['availabilityCounts'];
};

const priceFields = [
  { name: 'minimumPrice', label: 'Minimum (৳)' },
  { name: 'maximumPrice', label: 'Maximum (৳)' },
] as const;
const choiceClass =
  'flex min-h-12 cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-body-md hover:bg-surface-container-low';
const controlClass =
  'size-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

export function CatalogFilterSheet({
  open,
  close,
  apply,
  query,
  facets,
  availability,
}: FilterSheetProps) {
  const id = useId();
  const [resetCount, setResetCount] = useState(0);
  const [error, setError] = useState('');
  const draft = resetCount ? {} : query;
  const selected = new Set(draft.facet);
  const known = new Set(
    facets.flatMap((group) => group.options.map((option) => `${group.key}=${option.value}`)),
  );
  const unavailableSelections = [...selected].filter((value) => !known.has(value));
  const choices = Object.entries(availabilityLabels) as [keyof typeof availabilityLabels, string][];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const minimumPrice = String(form.get('minimumPrice') ?? '').trim();
    const maximumPrice = String(form.get('maximumPrice') ?? '').trim();
    if (minimumPrice && maximumPrice && compareMoneyAmounts(minimumPrice, maximumPrice) > 0) {
      setError('Enter a maximum price that is at least the minimum price.');
      event.currentTarget.querySelector<HTMLInputElement>('[name="maximumPrice"]')?.focus();
      return;
    }
    const facet = form.getAll('facet').map(String);
    const filters = parseCatalogSearchParams({
      minimumPrice,
      maximumPrice,
      facet,
      availability: String(form.get('availability') ?? ''),
    });
    if ((filters.facet?.length ?? 0) !== facet.length) {
      setError(
        `Choose up to ${limits.facetSelections} options across ${limits.facetGroups} filter groups.`,
      );
      return;
    }
    setError('');
    apply(filters);
  }

  return (
    <BottomSheet
      isOpen={open}
      onClose={close}
      title="Filters"
      contentClassName="touch-pan-y overscroll-y-contain"
      footer={
        <div className="grid grid-cols-[auto_1fr] gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setResetCount((n) => n + 1);
              setError('');
            }}
          >
            Clear all
          </Button>
          <Button type="submit" form={id}>
            Apply filters
          </Button>
        </div>
      }
    >
      <form
        id={id}
        key={resetCount}
        onSubmit={submit}
        className="min-w-0 divide-y divide-border px-4 sm:px-6"
      >
        <fieldset className="min-w-0 py-4">
          <legend className="sr-only">Price</legend>
          <p aria-hidden="true" className="mb-3 text-headline-sm font-semibold">
            Price
          </p>
          <div className="grid grid-cols-2 gap-3">
            {priceFields.map(({ name, label }) => (
              <label className="min-w-0 space-y-1.5 text-label-md" key={name}>
                <span>{label}</span>
                <Input
                  autoComplete="off"
                  className="max-md:text-base pointer-coarse:text-base"
                  defaultValue={draft[name]}
                  inputMode="decimal"
                  maxLength={21}
                  name={name}
                  pattern={catalogMoneyPattern}
                  sizeVariant="lg"
                />
              </label>
            ))}
          </div>
          {error && (
            <p role="alert" className="mt-2 text-body-sm text-error">
              {error}
            </p>
          )}
        </fieldset>
        {(choices.some(([value]) => availability[value] > 0) || draft.availability) && (
          <fieldset className="min-w-0 py-4">
            <legend className="sr-only">Availability</legend>
            <p aria-hidden="true" className="text-headline-sm font-semibold">
              Availability
            </p>
            <label className={choiceClass}>
              <input
                className={controlClass}
                name="availability"
                value=""
                type="radio"
                defaultChecked={!draft.availability}
              />
              Any availability
            </label>
            {choices
              .filter(([value]) => availability[value] > 0 || draft.availability === value)
              .map(([value, label]) => (
                <label className={choiceClass} key={value}>
                  <input
                    className={controlClass}
                    name="availability"
                    value={value}
                    type="radio"
                    defaultChecked={draft.availability === value}
                  />
                  <span className="flex-1 wrap-anywhere">{label}</span>
                  <span className="tabular-nums text-on-surface-variant">
                    {availability[value]}
                  </span>
                </label>
              ))}
          </fieldset>
        )}
        {facets.map((facet) => (
          <fieldset key={facet.key} className="min-w-0 py-4">
            <legend className="sr-only">{facet.label}</legend>
            <p aria-hidden="true" className="text-headline-sm font-semibold wrap-anywhere">
              {facet.label}
            </p>
            {facet.options.map((option) => {
              const value = `${facet.key}=${option.value}`;
              return (
                <label className={choiceClass} key={value}>
                  <input
                    className={controlClass}
                    name="facet"
                    value={value}
                    type="checkbox"
                    defaultChecked={selected.has(value)}
                  />
                  <span className="flex-1 wrap-anywhere">{option.label}</span>
                  <span className="tabular-nums text-on-surface-variant">{option.count}</span>
                </label>
              );
            })}
          </fieldset>
        ))}
        {unavailableSelections.length > 0 && (
          <fieldset className="min-w-0 py-4">
            <legend className="sr-only">Unavailable selections</legend>
            <p aria-hidden="true" className="text-headline-sm font-semibold">
              Unavailable selections
            </p>
            {unavailableSelections.map((value) => (
              <label key={value} className={choiceClass}>
                <input
                  className={controlClass}
                  defaultChecked
                  name="facet"
                  type="checkbox"
                  value={value}
                />
                <span className="wrap-anywhere">{value.slice(value.indexOf('=') + 1)}</span>
              </label>
            ))}
          </fieldset>
        )}
      </form>
    </BottomSheet>
  );
}
