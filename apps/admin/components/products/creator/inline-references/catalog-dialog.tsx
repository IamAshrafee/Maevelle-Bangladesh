'use client';

import type { ProductGuideOption } from '../types';

import { useRef, useState } from 'react';
import type {
  CatalogCategoryChoiceDto,
  CatalogProductTypeDefinitionDto,
  CatalogReferenceOptionDto,
  CatalogVocabularyItemDto,
  CatalogVocabularyKindDto,
  CatalogVocabularyListDto,
} from '@maevelle/contracts';

import {
  ClassificationDialog,
  type ClassificationFormValue,
} from '@/components/catalog-classification/classification-dialog';
import { vocabularyListPath } from '@/components/catalog-classification/classification-api';
import { ProductTypeDialog } from '@/components/product-types/product-type-dialog';
import { ReferenceOptionDialog } from '@/components/product-types/reference-option-dialog';
import { Button } from '@/components/ui/button';
import { catalogData, CatalogRequestError } from '@/lib/catalog/api';

import type { ReferenceTarget } from './actions';
import { SimilarCatalogOptions } from './similar-catalog-options';

export type CatalogTarget = Extract<
  ReferenceTarget,
  { kind: 'vocabulary' | 'attribute' | 'category' | 'type' }
>;
export type CatalogCreated =
  | { kind: 'category'; item: CatalogCategoryChoiceDto }
  | { kind: 'type'; item: CatalogProductTypeDefinitionDto }
  | { kind: 'vocabulary'; item: CatalogVocabularyItemDto }
  | { kind: 'attribute'; item: CatalogReferenceOptionDto; type: CatalogProductTypeDefinitionDto };

export async function findVocabulary(
  kind: CatalogVocabularyKindDto,
  handle: string,
  id?: string,
): Promise<CatalogVocabularyItemDto | undefined> {
  if (id) {
    const result = await catalogData<CatalogVocabularyListDto>(
      vocabularyListPath({ kind, page: 1, pageSize: 5, status: 'ACTIVE' }) +
        '&ids=' +
        encodeURIComponent(id),
    );
    return result.items.find((item) => item.id === id);
  }
  for (let page = 1; ; page++) {
    const result = await catalogData<CatalogVocabularyListDto>(
      vocabularyListPath({ kind, query: handle, page, pageSize: 50, status: 'ACTIVE' }),
    );
    const match = result.items.find((item) => item.handle === handle);
    if (match || page >= result.pagination.totalPages) return match;
  }
}

export function CatalogReferenceDialog({
  target,
  categories,
  sizeGuides,
  onClose,
  onUse,
}: {
  target: CatalogTarget;
  categories: readonly CatalogCategoryChoiceDto[];
  sizeGuides: readonly ProductGuideOption[];
  onClose: () => void;
  onUse: (created: CatalogCreated) => void;
}) {
  const lock = useRef(false);
  const pending = useRef<{ identity: string; id?: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [existing, setExisting] = useState<CatalogCreated>();
  const [needsCheck, setNeedsCheck] = useState(false);

  async function resolve(identity: string, id?: string): Promise<CatalogCreated | undefined> {
    if (target.kind === 'category') {
      const items = await catalogData<readonly CatalogCategoryChoiceDto[]>(
        '/admin/catalog/categories',
      );
      const item = items.find((item) => (id ? item.id === id : item.handle === identity));
      return item ? { kind: 'category', item } : undefined;
    }
    if (target.kind === 'vocabulary') {
      const item = await findVocabulary(target.vocabulary, identity, id);
      return item ? { kind: 'vocabulary', item } : undefined;
    }
    const types = await catalogData<readonly CatalogProductTypeDefinitionDto[]>(
      '/admin/catalog/product-type-definitions',
    );
    if (target.kind === 'type') {
      const item = types.find(
        (item) => item.status === 'ACTIVE' && (id ? item.id === id : item.code === identity),
      );
      return item ? { kind: 'type', item } : undefined;
    }
    if (target.kind === 'attribute') {
      const type = types.find((type) =>
        type.attributes.some((attribute) => attribute.id === target.attribute.id),
      );
      const attribute = type?.attributes.find((attribute) => attribute.id === target.attribute.id);
      const item = attribute?.referenceOptions.find(
        (option) =>
          option.status === 'ACTIVE' && (id ? option.id === id : option.code === identity),
      );
      return type && item ? { kind: 'attribute', item, type } : undefined;
    }
  }

  async function run(operation?: () => Promise<unknown>, identity?: string) {
    if (lock.current) return;
    lock.current = true;
    setSaving(true);
    setError('');
    setExisting(undefined);
    try {
      const previous = pending.current;
      if (previous) {
        const found = await resolve(previous.identity, previous.id);
        if (found && previous.id) {
          onUse(found);
        } else if (found) {
          setExisting(found);
          setError('An eligible option with this identifier already exists.');
        } else if (previous.id) {
          setError(
            'The option was saved but is currently unavailable. Check again before continuing.',
          );
          return;
        } else {
          setError('No eligible option was found. You can check the details and submit again.');
        }
        pending.current = null;
        setNeedsCheck(false);
        return;
      }
      if (!operation || !identity) return;

      const match = await resolve(identity);
      if (match) {
        setExisting(match);
        setError('An eligible option with this identifier already exists.');
        return;
      }

      pending.current = { identity };
      const result = (await operation()) as { id?: string } | undefined;
      if (result?.id) pending.current = { identity, id: result.id };
      const created = await resolve(identity, result?.id);
      if (!created)
        throw new Error('The saved option could not be loaded. Check before trying again.');
      pending.current = null;
      onUse(created);
    } catch (caught) {
      if (caught instanceof CatalogRequestError && caught.status < 500 && !pending.current?.id) {
        const conflict = caught.status === 409;
        if (conflict && pending.current) {
          setNeedsCheck(true);
        } else {
          pending.current = null;
          setNeedsCheck(false);
        }
      } else if (pending.current) {
        setNeedsCheck(true);
      }
      setError(caught instanceof Error ? caught.message : 'The option could not be saved.');
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }

  const recoveryAction = existing ? (
    <Button type="button" variant="outline" onClick={() => onUse(existing)}>
      Use existing {target.kind === 'attribute' ? 'option' : 'item'}
    </Button>
  ) : needsCheck ? (
    <Button type="button" variant="outline" disabled={saving} onClick={() => void run()}>
      Check whether it was saved
    </Button>
  ) : undefined;

  if (target.kind === 'type') {
    return (
      <ProductTypeDialog
        editor={{ kind: 'TYPE' }}
        saving={saving}
        error={error}
        selectOnCreate
        recoveryAction={recoveryAction}
        onClose={onClose}
        onSaved={run}
      />
    );
  }
  if (target.kind === 'attribute') {
    return (
      <ReferenceOptionDialog
        editor={{ kind: 'OPTION', attribute: target.attribute }}
        saving={saving}
        error={error}
        selectOnCreate
        recoveryAction={recoveryAction}
        onClose={onClose}
        onSaved={run}
      />
    );
  }

  function saveClassification(value: ClassificationFormValue) {
    const { description, defaultSizeGuideId, parentCategoryId, ...fields } = value;
    const category = target.kind === 'category';
    const path = category
      ? '/admin/catalog/categories'
      : '/admin/catalog/vocabulary/' + (target.kind === 'vocabulary' ? target.vocabulary : '');
    return run(
      () =>
        catalogData(path, {
          method: 'POST',
          body: JSON.stringify({
            ...fields,
            ...(category ? { parentCategoryId, defaultSizeGuideId } : { description }),
          }),
        }),
      value.handle,
    );
  }

  return (
    <ClassificationDialog
      open
      categoryMode={target.kind === 'category'}
      kind={target.kind === 'vocabulary' ? target.vocabulary : 'TAG'}
      categories={categories}
      {...(target.name ? { initialName: target.name } : {})}
      {...(target.kind === 'category' && target.parentId
        ? { initialParentId: target.parentId }
        : {})}
      renderNameAssist={(name) =>
        target.kind === 'category' ? (
          <SimilarCatalogOptions
            name={name}
            disabled={saving || needsCheck}
            categories={categories}
            onCategory={(item) => onUse({ kind: 'category', item })}
          />
        ) : (
          <SimilarCatalogOptions
            name={name}
            disabled={saving || needsCheck}
            vocabulary={target.vocabulary}
            onVocabulary={(item) => onUse({ kind: 'vocabulary', item })}
          />
        )
      }
      sizeGuides={sizeGuides.filter(
        (guide) => guide.status === 'ACTIVE' && guide.hasPublishedRevision,
      )}
      saving={saving}
      error={error}
      selectOnCreate
      recoveryAction={recoveryAction}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onSave={saveClassification}
    />
  );
}
