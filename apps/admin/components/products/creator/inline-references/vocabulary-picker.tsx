'use client';

import { useDeferredValue, useEffect, useId, useState } from 'react';
import type {
  CatalogVocabularyItemDto,
  CatalogVocabularyKindDto,
  CatalogVocabularyListDto,
} from '@maevelle/contracts';
import { vocabularyListPath } from '@/components/catalog-classification/classification-api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { catalogData } from '@/lib/catalog/api';

import {
  CreateReferenceButton,
  UndoReferenceSelection,
  useRecentReferenceSelection,
} from './actions';

const labels = {
  TAG: { title: 'Marketing tags', noun: 'tag' },
  OCCASION: { title: 'Occasions', noun: 'occasion' },
  COLLECTION: { title: 'Collections', noun: 'collection' },
};

export function VocabularyPicker({
  kind,
  selectedIds,
  recent,
  onToggle,
}: {
  kind: CatalogVocabularyKindDto;
  selectedIds: readonly string[];
  recent: readonly CatalogVocabularyItemDto[];
  onToggle: (id: string) => void;
}) {
  const { title, noun } = labels[kind];
  const searchId = useId();
  const { forget } = useRecentReferenceSelection(kind);
  const [query, setQuery] = useState('');
  const search = useDeferredValue(query.trim());
  const [page, setPage] = useState(1);
  const [response, setResponse] = useState<{
    search: string;
    page: number;
    data: CatalogVocabularyListDto;
  }>();
  const [selected, setSelected] = useState<readonly CatalogVocabularyItemDto[]>([]);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const selectedKey = selectedIds.join(',');

  useEffect(() => {
    if (!selectedKey) return;
    const controller = new AbortController();
    const ids = selectedKey.split(',');
    const batches: string[][] = [];
    for (let index = 0; index < ids.length; index += 100)
      batches.push(ids.slice(index, index + 100));
    void Promise.all(
      batches.map((batch) =>
        catalogData<CatalogVocabularyListDto>(
          vocabularyListPath({ kind, page: 1, pageSize: 100 }) +
            '&ids=' +
            encodeURIComponent(batch.join(',')),
          { signal: controller.signal },
        ),
      ),
    )
      .then((responses) => {
        if (!controller.signal.aborted) setSelected(responses.flatMap(({ items }) => items));
      })
      .catch(() => {
        // Keep selected IDs visible and removable while a reference lookup is unavailable.
      });
    return () => controller.abort();
  }, [kind, selectedKey, retry]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    void catalogData<CatalogVocabularyListDto>(
      vocabularyListPath({ kind, page, pageSize: 15, query: search, status: 'ACTIVE' }),
      { signal: controller.signal },
    )
      .then((data) => {
        if (!controller.signal.aborted) setResponse({ search, page, data });
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted)
          setError(caught instanceof Error ? caught.message : 'Options could not be loaded.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [kind, page, search, retry]);

  const result = response?.search === search && response.page === page ? response.data : undefined;
  const waiting = loading || (!error && (!result || query.trim() !== search));
  const available = new Map(
    [...selected, ...recent, ...(result?.items ?? [])].map((item) => [item.id, item]),
  );
  const normalizedSearch = search.toLowerCase();
  const matchingRecent = normalizedSearch
    ? recent.filter(
        (item) =>
          item.name.toLowerCase().includes(normalizedSearch) ||
          item.handle.includes(normalizedSearch),
      )
    : [];
  const pageItems = new Map(
    [...(result?.items ?? []), ...(page === 1 ? matchingRecent : [])].map((item) => [
      item.id,
      item,
    ]),
  );
  const options = [...pageItems.values()].filter((item) => !selectedIds.includes(item.id));
  const canCreateFromSearch =
    !waiting &&
    !error &&
    search.length > 0 &&
    result?.pagination.totalItems === 0 &&
    matchingRecent.length === 0;

  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="sr-only">{title}</legend>
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <span className="text-xs font-medium">{title}</span>
        <CreateReferenceButton
          target={{ kind: 'vocabulary', vocabulary: kind }}
          label={'Create ' + noun}
        />
      </div>
      {selectedIds.length > 0 ? (
        <div className="flex flex-wrap gap-1.5" aria-label={'Selected ' + title.toLowerCase()}>
          {selectedIds.map((id) => (
            <Button
              key={id}
              variant="secondary"
              size="sm"
              type="button"
              aria-pressed
              className="h-auto min-h-8 max-w-full whitespace-normal pointer-coarse:min-h-11"
              onClick={() => {
                forget(id);
                onToggle(id);
              }}
            >
              {available.get(id)?.name ?? 'Selected ' + noun}
            </Button>
          ))}
        </div>
      ) : null}
      <UndoReferenceSelection field={kind} selectedIds={selectedIds} focusTargetId={searchId} />
      <Input
        id={searchId}
        aria-label={'Search ' + title.toLowerCase()}
        placeholder={'Search ' + title.toLowerCase()}
        value={query}
        maxLength={120}
        onChange={(event) => {
          setQuery(event.target.value);
          setPage(1);
        }}
      />
      {error ? (
        <div className="space-y-1 text-xs text-destructive" role="alert">
          <p>{error}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setRetry((value) => value + 1)}
          >
            Retry
          </Button>
        </div>
      ) : waiting ? (
        <p className="text-xs text-muted-foreground" role="status">
          Loading options…
        </p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {options.map((item) => (
            <Button
              key={item.id}
              variant="outline"
              size="sm"
              type="button"
              aria-pressed={false}
              className="h-auto min-h-8 max-w-full whitespace-normal pointer-coarse:min-h-11"
              onClick={() => {
                setSelected((current) => [
                  ...current.filter((entry) => entry.id !== item.id),
                  item,
                ]);
                onToggle(item.id);
              }}
            >
              {item.name}
            </Button>
          ))}
          {canCreateFromSearch ? (
            <div className="min-w-0 space-y-1">
              <p className="text-xs text-muted-foreground">No matching {title.toLowerCase()}.</p>
              <CreateReferenceButton
                target={{ kind: 'vocabulary', vocabulary: kind, name: search }}
                label={'Create “' + search + '”'}
                focusFallback={() => document.getElementById(searchId)}
              />
            </div>
          ) : options.length === 0 ? (
            <p className="text-xs text-muted-foreground">No additional options on this page.</p>
          ) : null}
        </div>
      )}
      {!error && (page > 1 || (result?.pagination.totalPages ?? 1) > 1) ? (
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={waiting || page <= 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </Button>
          <span className="font-mono text-xs tabular-nums">
            {page} / {result?.pagination.totalPages ?? page}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={waiting || page >= (result?.pagination.totalPages ?? 1)}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      ) : null}
    </fieldset>
  );
}
