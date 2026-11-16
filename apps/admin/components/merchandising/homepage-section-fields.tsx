'use client';

import { useId } from 'react';
import {
  merchandisingLimits,
  type AutomaticMerchandisingSource,
  type HomepageSectionInput,
} from '@maevelle/contracts';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import type { MerchandisingApi } from '@/lib/merchandising/api';
import {
  automaticSourceLabel,
  selectSource,
  sourceLabels,
  type SectionErrors,
} from '@/lib/merchandising/homepage-draft';
import { CollectionSourcePicker } from './collection-source-picker';
import { OrderedProducts } from './ordered-products';
import type { ProductLabel } from './product-presentation';

export function HomepageSectionFields({
  api,
  section,
  mode,
  errors,
  automatic,
  products,
  onChange,
  onProduct,
  onCollection,
}: {
  api: MerchandisingApi;
  section: HomepageSectionInput;
  mode: 'edit' | 'locked' | 'read';
  errors: SectionErrors;
  automatic: readonly AutomaticMerchandisingSource[];
  products: Readonly<Record<string, ProductLabel>>;
  onChange: (section: HomepageSectionInput) => void;
  onProduct: (product: ProductLabel) => void;
  onCollection: (id: string, name: string) => void;
}) {
  const id = useId();
  const source = section.source;
  const disabled = mode !== 'edit';
  const input = (key: keyof SectionErrors) => ({
    id: `${id}-${key}`,
    'aria-invalid': Boolean(errors[key]),
    'aria-describedby': errors[key] ? `${id}-${key}-error` : undefined,
  });
  const error = (key: keyof SectionErrors) =>
    errors[key] ? <FieldError id={`${id}-${key}-error`}>{errors[key]}</FieldError> : null;

  return (
    <div className="space-y-4 border-t border-border p-3 sm:p-4">
      <fieldset disabled={disabled} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={input('title').id}>Section title</FieldLabel>
          <Input
            {...input('title')}
            value={section.title}
            required
            maxLength={merchandisingLimits.title}
            onChange={(event) => onChange({ ...section, title: event.target.value })}
          />
          {error('title')}
        </Field>
        <Field>
          <FieldLabel htmlFor={input('productLimit').id}>Product limit</FieldLabel>
          <Input
            {...input('productLimit')}
            type="number"
            min={1}
            max={merchandisingLimits.sectionProducts}
            inputMode="numeric"
            value={section.productLimit || ''}
            className="font-mono tabular-nums"
            onChange={(event) => onChange({ ...section, productLimit: Number(event.target.value) })}
          />
          {error('productLimit')}
        </Field>
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor={input('description').id}>Description</FieldLabel>
          <Textarea
            {...input('description')}
            value={section.description ?? ''}
            rows={2}
            maxLength={merchandisingLimits.description}
            onChange={(event) => onChange({ ...section, description: event.target.value })}
          />
          {error('description')}
        </Field>
        <Field>
          <FieldLabel htmlFor={input('source').id}>Source type</FieldLabel>
          <NativeSelect
            {...input('source')}
            className="w-full"
            value={source.type}
            onChange={(event) => {
              const type = event.target.value as HomepageSectionInput['source']['type'];
              onChange({ ...section, source: selectSource(type, automatic[0]) });
            }}
          >
            <NativeSelectOption value="COLLECTION">{sourceLabels.COLLECTION}</NativeSelectOption>
            {automatic.length ? (
              <NativeSelectOption value="AUTOMATIC">{sourceLabels.AUTOMATIC}</NativeSelectOption>
            ) : null}
            <NativeSelectOption value="FEATURED">{sourceLabels.FEATURED}</NativeSelectOption>
          </NativeSelect>
          {error('source')}
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-enabled`}>Section visibility</FieldLabel>
          <NativeSelect
            id={`${id}-enabled`}
            className="w-full"
            value={section.enabled ? 'enabled' : 'disabled'}
            onChange={(event) =>
              onChange({ ...section, enabled: event.target.value === 'enabled' })
            }
          >
            <NativeSelectOption value="enabled">Enabled</NativeSelectOption>
            <NativeSelectOption value="disabled">Disabled</NativeSelectOption>
          </NativeSelect>
        </Field>
        {source.type === 'AUTOMATIC' ? (
          <Field>
            <FieldLabel htmlFor={`${id}-automatic`}>Automatic source</FieldLabel>
            <NativeSelect
              id={`${id}-automatic`}
              className="w-full"
              value={source.source}
              onChange={(event) =>
                onChange({
                  ...section,
                  source: {
                    type: 'AUTOMATIC',
                    source: event.target.value as AutomaticMerchandisingSource,
                  },
                })
              }
            >
              {automatic.map((option) => (
                <NativeSelectOption key={option} value={option}>
                  {automaticSourceLabel[option]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        ) : null}
      </fieldset>
      {source.type === 'COLLECTION' ? (
        <CollectionSourcePicker
          api={api}
          collectionId={source.collectionId}
          disabled={disabled}
          onSelect={(collectionId, name) => {
            onCollection(collectionId, name);
            onChange({ ...section, source: { type: 'COLLECTION', collectionId } });
          }}
        />
      ) : null}
      {source.type === 'FEATURED' ? (
        <OrderedProducts
          api={api}
          ids={source.productIds}
          products={products}
          limit={merchandisingLimits.featuredProducts}
          mode={mode}
          onProduct={onProduct}
          onChange={(productIds) =>
            onChange({ ...section, source: { type: 'FEATURED', productIds } })
          }
        />
      ) : null}
    </div>
  );
}
