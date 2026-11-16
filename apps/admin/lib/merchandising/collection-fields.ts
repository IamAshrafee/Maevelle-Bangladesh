import {
  merchandisingLimits,
  type CollectionMetadataInput,
  type CollectionSummaryDto,
} from '@maevelle/contracts';

export interface CollectionFields {
  name: string;
  handle: string;
  description: string;
  position: string;
  status: 'ACTIVE' | 'INACTIVE';
}

export function collectionFields(collection?: CollectionSummaryDto): CollectionFields {
  return {
    name: collection?.name ?? '',
    handle: collection?.handle ?? '',
    description: collection?.description ?? '',
    position: String(collection?.position ?? 0),
    status: collection?.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
  };
}

export type CollectionFieldErrors = Partial<Record<keyof CollectionFields, string>>;

export function validateCollection(value: CollectionFields): CollectionFieldErrors {
  const errors: CollectionFieldErrors = {};
  if (!value.name.trim() || value.name.trim().length > merchandisingLimits.title)
    errors.name = 'Enter a name of up to 160 characters.';
  if (
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(value.handle.trim()) ||
    value.handle.trim().length > merchandisingLimits.handle
  ) {
    errors.handle = 'Use up to 160 lowercase letters, numbers, or single hyphens.';
  }
  if (value.description.length > merchandisingLimits.description)
    errors.description = 'Use up to 1,000 characters.';
  if (!/^\d+$/u.test(value.position) || Number(value.position) > 2147483647)
    errors.position = 'Enter a whole number from 0 to 2,147,483,647.';
  return errors;
}

export function metadataInput(value: CollectionFields): Required<CollectionMetadataInput> {
  return {
    name: value.name.trim(),
    handle: value.handle.trim(),
    description: value.description.trim() || null,
    position: Number(value.position),
    status: value.status,
  };
}

export function metadataPatch(baseline: CollectionFields, local: CollectionFields) {
  const original = metadataInput(baseline);
  const current = metadataInput(local);
  return Object.fromEntries(
    Object.entries(current).filter(
      ([key, value]) => value !== original[key as keyof CollectionFields],
    ),
  ) as Partial<CollectionMetadataInput>;
}
