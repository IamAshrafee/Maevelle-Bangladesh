'use client';

import { useEffect, useMemo, useState } from 'react';
import type {
  CatalogCategoryChoiceDto,
  CatalogVocabularyItemDto,
  CatalogVocabularyKindDto,
  CatalogVocabularyListDto,
} from '@maevelle/contracts';
import { vocabularyListPath } from '@/components/catalog-classification/classification-api';
import { Button } from '@/components/ui/button';
import { catalogData } from '@/lib/catalog/api';

import { rankSimilarOptions, similarOptionQueries } from './similar-options';

type SimilarCatalogOptionsProps = {
  name: string;
  disabled: boolean;
} & (
  | {
      categories: readonly CatalogCategoryChoiceDto[];
      onCategory: (item: CatalogCategoryChoiceDto) => void;
    }
  | { vocabulary: CatalogVocabularyKindDto; onVocabulary: (item: CatalogVocabularyItemDto) => void }
);

export function SimilarCatalogOptions(props: SimilarCatalogOptionsProps) {
  const { name, disabled } = props;
  const kind = 'vocabulary' in props ? props.vocabulary : undefined;
  const categories = 'categories' in props ? props.categories : undefined;
  const [response, setResponse] = useState<{
    name: string;
    kind: CatalogVocabularyKindDto;
    items: CatalogVocabularyItemDto[];
  }>();
  const matchingCategories = useMemo(
    () => (categories ? rankSimilarOptions(name, categories) : []),
    [name, categories],
  );

  useEffect(() => {
    if (!kind || disabled) return;
    const queries = similarOptionQueries(name);
    if (!queries.length) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void Promise.allSettled(
        queries.map((query) =>
          catalogData<CatalogVocabularyListDto>(
            vocabularyListPath({ kind, query, page: 1, pageSize: 30, status: 'ACTIVE' }),
            { signal: controller.signal },
          ),
        ),
      ).then((results) => {
        if (controller.signal.aborted) return;
        const candidates = results.flatMap((result) =>
          result.status === 'fulfilled' ? result.value.items : [],
        );
        setResponse({ name, kind, items: rankSimilarOptions(name, candidates) });
      });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [name, kind, disabled]);

  const vocabulary = response?.name === name && response.kind === kind ? response.items : [];
  const matches =
    'onCategory' in props
      ? matchingCategories.map((item) => ({
          id: item.id,
          label: item.path,
          use: () => props.onCategory(item),
        }))
      : vocabulary.map((item) => ({
          id: item.id,
          label: item.name,
          use: () => props.onVocabulary(item),
        }));

  return matches.length ? (
    <section
      className="space-y-2 rounded-lg border border-border bg-muted/30 p-3"
      aria-label="Similar existing options"
    >
      <p className="text-sm font-medium" role="status">
        Similar existing options
      </p>
      <ul className="space-y-1">
        {matches.map((match) => (
          <li key={match.id} className="flex flex-wrap items-center justify-between gap-x-3">
            <span className="min-w-0 break-words text-sm">{match.label}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled}
              aria-label={'Use existing ' + match.label}
              onClick={match.use}
            >
              Use existing
            </Button>
          </li>
        ))}
      </ul>
    </section>
  ) : null;
}
