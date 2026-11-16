import type { MerchandisingDraftDto, MerchandisingPreviewDto } from '@maevelle/contracts';
import { CatalogRequestError } from '@/lib/catalog/api';

export type Issue = MerchandisingPreviewDto['issues'][number];

function detailsOf(error: unknown) {
  if (
    !(error instanceof CatalogRequestError) ||
    !error.details ||
    typeof error.details !== 'object'
  )
    return {};
  return error.details as { field?: unknown; issues?: unknown };
}

export function operationError(error: unknown) {
  if (!(error instanceof CatalogRequestError)) {
    if (error instanceof Error && error.name === 'MembershipLoadError') return error.message;
    return 'The server could not be reached. Check your connection and try again.';
  }
  if (error.status === 401) return 'Your Admin session has expired. Sign in again to continue.';
  if (error.status === 403) return 'Your current permissions do not allow this action.';
  if (error.status === 404) return 'This record is missing or you no longer have access.';
  return error.message;
}

export function writeFailure(error: unknown): 'stale' | 'uncertain' | 'rejected' {
  if (error instanceof CatalogRequestError) {
    if (error.status === 409 && error.code === 'STALE_VERSION') return 'stale';
    if (error.status < 500) return 'rejected';
  }
  return 'uncertain';
}

export function publicationIssues(error: unknown): Issue[] {
  const { issues } = detailsOf(error);
  if (!Array.isArray(issues)) return [];
  return issues.filter((issue): issue is Issue =>
    Boolean(
      issue &&
      typeof issue.field === 'string' &&
      typeof issue.id === 'string' &&
      ['INELIGIBLE_PRODUCT', 'UNPUBLISHED_COLLECTION', 'HIDDEN_CATEGORY'].includes(issue.code),
    ),
  );
}

export function fieldError(error: unknown, field: string) {
  return detailsOf(error).field === field ? operationError(error) : undefined;
}

export function sameOrder(first: readonly string[], second: readonly string[]) {
  return first.length === second.length && first.every((id, index) => id === second[index]);
}

export function moveItem<T>(items: readonly T[], index: number, offset: -1 | 1): readonly T[] {
  const target = index + offset;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return items;
  const updated = [...items];
  [updated[index], updated[target]] = [updated[target]!, updated[index]!];
  return updated;
}

export function selectionDiff(latest: readonly string[], proposed: readonly string[]) {
  const latestIds = new Set(latest);
  const proposedIds = new Set(proposed);
  return {
    added: proposed.filter((id) => !latestIds.has(id)),
    removed: latest.filter((id) => !proposedIds.has(id)),
    reordered: !sameOrder(
      latest.filter((id) => proposedIds.has(id)),
      proposed.filter((id) => latestIds.has(id)),
    ),
  };
}

export function releaseStatus(draft: MerchandisingDraftDto, status?: string, withdrew = false) {
  if (status === 'ARCHIVED') return { label: 'Archived', tone: 'neutral' } as const;
  if (draft.publication) {
    if (draft.version !== draft.publication.version)
      return { label: 'Published with draft changes', tone: 'warning' } as const;
    return { label: 'Published', tone: 'success' } as const;
  }
  return {
    label: withdrew
      ? 'Withdrawn'
      : draft.version === 0
        ? 'No saved draft'
        : draft.version === 1
          ? 'Never published'
          : 'Unpublished',
    tone: 'neutral',
  } as const;
}
