'use client';

import { useId } from 'react';
import { merchandisingLimits } from '@maevelle/contracts';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import type {
  CollectionFieldErrors,
  CollectionFields,
} from '@/lib/merchandising/collection-fields';

export function CollectionMetadataFields({
  value,
  errors,
  disabled,
  archived,
  onChange,
}: {
  value: CollectionFields;
  errors: CollectionFieldErrors;
  disabled: boolean;
  archived?: boolean;
  onChange: (draft: CollectionFields) => void;
}) {
  const prefix = useId();
  function field(key: keyof CollectionFields) {
    return {
      id: `${prefix}-${key}`,
      'aria-invalid': Boolean(errors[key]),
      'aria-describedby': errors[key] ? `${prefix}-${key}-error` : undefined,
    };
  }
  function error(key: keyof CollectionFields) {
    return errors[key] ? (
      <FieldError id={`${prefix}-${key}-error`}>{errors[key]}</FieldError>
    ) : null;
  }
  function update(key: keyof CollectionFields, next: string) {
    onChange({ ...value, [key]: next });
  }
  return (
    <fieldset disabled={disabled} className="grid min-w-0 gap-4 sm:grid-cols-2">
      <Field>
        <FieldLabel htmlFor={field('name').id}>Name</FieldLabel>
        <Input
          {...field('name')}
          required
          maxLength={merchandisingLimits.title}
          value={value.name}
          onChange={(event) => update('name', event.target.value)}
        />
        {error('name')}
      </Field>
      <Field>
        <FieldLabel htmlFor={field('handle').id}>Handle</FieldLabel>
        <Input
          {...field('handle')}
          autoCapitalize="none"
          spellCheck={false}
          required
          maxLength={merchandisingLimits.handle}
          value={value.handle}
          onChange={(event) => update('handle', event.target.value)}
        />
        {error('handle')}
      </Field>
      <Field className="sm:col-span-2">
        <FieldLabel htmlFor={field('description').id}>Description</FieldLabel>
        <Textarea
          {...field('description')}
          rows={3}
          maxLength={merchandisingLimits.description}
          value={value.description}
          onChange={(event) => update('description', event.target.value)}
        />
        {error('description')}
      </Field>
      <Field>
        <FieldLabel htmlFor={field('position').id}>Directory position</FieldLabel>
        <Input
          {...field('position')}
          inputMode="numeric"
          required
          value={value.position}
          className="font-mono tabular-nums"
          onChange={(event) => update('position', event.target.value)}
        />
        {error('position')}
      </Field>
      <Field>
        <FieldLabel htmlFor={field('status').id}>Draft status</FieldLabel>
        <NativeSelect
          {...field('status')}
          className="w-full"
          value={archived ? 'ARCHIVED' : value.status}
          onChange={(event) => update('status', event.target.value)}
        >
          <NativeSelectOption value="ACTIVE">Active</NativeSelectOption>
          <NativeSelectOption value="INACTIVE">Inactive</NativeSelectOption>
          {archived ? <NativeSelectOption value="ARCHIVED">Archived</NativeSelectOption> : null}
        </NativeSelect>
        {error('status')}
      </Field>
    </fieldset>
  );
}
