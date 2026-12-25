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
import {
  CatalogFacetOptions,
  catalogChoicePillClass,
  catalogHiddenInputClass,
} from './catalog-facet-options';

type FilterSheetProps = {
  readonly open: boolean;
  readonly close: () => void;
  readonly apply: (filters: CatalogQuery) => void;
  readonly query: CatalogQuery;
  readonly facets: readonly StorefrontDiscoveryFacetDto[];
  readonly availability: StorefrontDiscoveryResultDto['filters']['availabilityCounts'];
};

const priceFields = [
  { name: 'minimumPrice', label: 'Minimum', placeholder: '0' },
  { name: 'maximumPrice', label: 'Maximum', placeholder: 'Any' },
] as const;
const facetPriority = ['option:size', 'color', 'option:color'];
const pricePattern = new RegExp(`^${catalogMoneyPattern}$`, 'u');
type PriceField = (typeof priceFields)[number]['name'];

function facetOrder(key: string) {
  const position = facetPriority.indexOf(key);
  return position < 0 ? facetPriority.length : position;
}

function priceInput(value: FormDataEntryValue | null) {
  return String(value ?? '')
    .trim()
    .replace(/[০-৯]/gu, (digit) => String(digit.charCodeAt(0) - '০'.charCodeAt(0)));
}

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
  const [priceError, setPriceError] = useState<{ field: PriceField; message: string } | null>(null);
  const draft = resetCount ? {} : query;
  const selected = new Set(draft.facet);
  const known = new Set(
    facets.flatMap((group) => group.options.map((option) => `${group.key}=${option.value}`)),
  );
  const unavailableSelections = [...selected].filter((value) => !known.has(value));
  const choices = Object.entries(availabilityLabels) as [keyof typeof availabilityLabels, string][];
  const orderedFacets = [...facets].sort(
    (left, right) => facetOrder(left.key) - facetOrder(right.key),
  );
  const activeCount =
    Number(Boolean(draft.availability)) +
    Number(Boolean(draft.minimumPrice || draft.maximumPrice)) +
    (draft.facet?.length ?? 0);
  const subtitle = activeCount
    ? `${activeCount} ${activeCount === 1 ? 'filter' : 'filters'} active`
    : 'Refine your selection';

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    const minimumPrice = priceInput(form.get('minimumPrice'));
    const maximumPrice = priceInput(form.get('maximumPrice'));
    setError('');
    setPriceError(null);
    function rejectPrice(field: PriceField, message: string) {
      setPriceError({ field, message });
      element.querySelector<HTMLInputElement>(`[name="${field}"]`)?.focus();
    }
    if (minimumPrice && !pricePattern.test(minimumPrice)) {
      rejectPrice('minimumPrice', 'Enter a price such as 1500 or 1500.50.');
      return;
    }
    if (maximumPrice && !pricePattern.test(maximumPrice)) {
      rejectPrice('maximumPrice', 'Enter a price such as 1500 or 1500.50.');
      return;
    }
    if (minimumPrice && maximumPrice && compareMoneyAmounts(minimumPrice, maximumPrice) > 0) {
      rejectPrice('maximumPrice', 'Enter a maximum price that is at least the minimum price.');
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
      className="sm:max-w-lg lg:max-w-md"
      desktopVariant="side"
      isOpen={open}
      onClose={close}
      subtitle={subtitle}
      title="Filters"
      contentClassName="touch-pan-y overscroll-y-contain"
      footer={
        <div className="grid grid-cols-[auto_1fr] gap-2.5">
          <Button
            className="rounded-full px-5"
            type="button"
            variant="tonal"
            onClick={() => {
              setResetCount((n) => n + 1);
              setError('');
              setPriceError(null);
            }}
          >
            Clear all
          </Button>
          <Button className="rounded-full" form={id} type="submit" variant="primary">
            Apply filters
          </Button>
        </div>
      }
    >
      <form
        id={id}
        key={resetCount}
        onSubmit={submit}
        className="min-w-0 divide-y divide-border-subtle px-4 sm:px-6"
      >
        <fieldset className="min-w-0 py-5">
          <legend className="sr-only">Price range in Taka</legend>
          <p aria-hidden="true" className="mb-3 text-headline-sm font-semibold text-on-surface">
            Price range
          </p>
          <div className="grid grid-cols-2 gap-3">
            {priceFields.map(({ name, label, placeholder }) => (
              <label className="min-w-0 space-y-1.5" key={name}>
                <span className="block text-label-sm font-medium text-on-surface-variant">
                  {label}
                </span>
                <Input
                  autoComplete="off"
                  className="tabular-nums text-base lg:text-body-sm pointer-coarse:text-base"
                  defaultValue={draft[name]}
                  enterKeyHint={name === 'minimumPrice' ? 'next' : 'done'}
                  hasError={priceError?.field === name}
                  aria-describedby={priceError?.field === name ? `${id}-price-error` : undefined}
                  inputMode="decimal"
                  leftIcon={
                    <span className="text-label-md font-semibold text-on-surface-variant">৳</span>
                  }
                  maxLength={21}
                  name={name}
                  onChange={() => setPriceError(null)}
                  placeholder={placeholder}
                  sizeVariant="lg"
                />
              </label>
            ))}
          </div>
          {priceError && (
            <p id={`${id}-price-error`} role="alert" className="mt-2.5 text-body-sm text-error">
              {priceError.message}
            </p>
          )}
        </fieldset>

        {(choices.some(([value]) => availability[value] > 0) || draft.availability) && (
          <fieldset className="min-w-0 py-5">
            <legend className="sr-only">Availability</legend>
            <p aria-hidden="true" className="mb-3 text-headline-sm font-semibold text-on-surface">
              Availability
            </p>
            <div className="flex flex-wrap gap-2">
              <label className="relative">
                <input
                  className={catalogHiddenInputClass}
                  name="availability"
                  value=""
                  type="radio"
                  defaultChecked={!draft.availability}
                />
                <span className={catalogChoicePillClass}>All</span>
              </label>
              {choices
                .filter(([value]) => availability[value] > 0 || draft.availability === value)
                .map(([value, label]) => (
                  <label className="relative" key={value}>
                    <input
                      className={catalogHiddenInputClass}
                      name="availability"
                      value={value}
                      type="radio"
                      defaultChecked={draft.availability === value}
                    />
                    <span className={catalogChoicePillClass}>
                      <span className="wrap-anywhere">{label}</span>
                      <span className="text-[11px] font-medium tabular-nums opacity-70">
                        {availability[value]}
                      </span>
                    </span>
                  </label>
                ))}
            </div>
          </fieldset>
        )}

        {orderedFacets.map((facet) => (
          <CatalogFacetOptions key={facet.key} facet={facet} selected={selected} />
        ))}

        {unavailableSelections.length > 0 && (
          <fieldset className="min-w-0 py-5">
            <legend className="sr-only">Unavailable selections</legend>
            <p aria-hidden="true" className="mb-3 text-headline-sm font-semibold text-on-surface">
              Currently unavailable
            </p>
            <div className="flex flex-wrap gap-2">
              {unavailableSelections.map((value) => (
                <label className="relative" key={value}>
                  <input
                    className={catalogHiddenInputClass}
                    defaultChecked
                    name="facet"
                    type="checkbox"
                    value={value}
                  />
                  <span className={catalogChoicePillClass}>
                    <span className="wrap-anywhere">{value.slice(value.indexOf('=') + 1)}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        {error && (
          <p role="alert" className="py-3 text-body-sm text-error">
            {error}
          </p>
        )}
      </form>
    </BottomSheet>
  );
}
