'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { CatalogAttributeDefinitionDto, CatalogVocabularyKindDto } from '@maevelle/contracts';
import { Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';

type SimpleKind = 'type' | 'system' | 'size' | 'guide' | 'location';
type SimpleTarget = { [Kind in SimpleKind]: { kind: Kind } }[SimpleKind];

export type ReferenceTarget =
  | SimpleTarget
  | { kind: 'category'; name?: string; parentId?: string }
  | { kind: 'vocabulary'; vocabulary: CatalogVocabularyKindDto; name?: string }
  | { kind: 'attribute'; attribute: CatalogAttributeDefinitionDto }
  | { kind: 'color'; axis?: string; row?: string };

export type OpenReference = (
  target: ReferenceTarget,
  trigger: HTMLButtonElement,
  fallback?: () => HTMLElement | null,
) => void;

export interface RecentReferenceSelection {
  field: 'category' | CatalogVocabularyKindDto;
  id: string;
  name: string;
}

const ReferenceActionsContext = createContext<{
  open: OpenReference;
  allowed: (target: ReferenceTarget) => boolean;
  recentSelection: RecentReferenceSelection | undefined;
  undoSelection: () => void;
  forgetSelection: (field: RecentReferenceSelection['field'], id: string) => void;
} | null>(null);

export function ReferenceActions({
  open,
  allowed,
  recentSelection,
  undoSelection,
  forgetSelection,
  children,
}: {
  open: OpenReference;
  allowed: (target: ReferenceTarget) => boolean;
  recentSelection: RecentReferenceSelection | undefined;
  undoSelection: () => void;
  forgetSelection: (field: RecentReferenceSelection['field'], id: string) => void;
  children: ReactNode;
}) {
  return (
    <ReferenceActionsContext.Provider
      value={{ open, allowed, recentSelection, undoSelection, forgetSelection }}
    >
      {children}
    </ReferenceActionsContext.Provider>
  );
}

export function CreateReferenceButton({
  target,
  label,
  disabled,
  resume,
  focusFallback,
}: {
  target: ReferenceTarget;
  label: string;
  disabled?: boolean;
  resume?: boolean;
  focusFallback?: () => HTMLElement | null;
}) {
  const actions = useContext(ReferenceActionsContext);
  if (!actions?.allowed(target)) return null;

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={disabled}
      className="max-w-full shrink-0 pointer-coarse:min-h-11"
      aria-haspopup="dialog"
      onClick={(event) => actions.open(target, event.currentTarget, focusFallback)}
    >
      {resume ? null : <Plus aria-hidden="true" />}
      <span className="min-w-0 truncate" title={label}>
        {label}
      </span>
    </Button>
  );
}

export function useRecentReferenceSelection(field: RecentReferenceSelection['field']) {
  const actions = useContext(ReferenceActionsContext);
  return {
    forget: (id: string) => actions?.forgetSelection(field, id),
  };
}

export function UndoReferenceSelection({
  field,
  selectedIds,
  focusTargetId,
}: {
  field: RecentReferenceSelection['field'];
  selectedIds: readonly string[];
  focusTargetId: string;
}) {
  const actions = useContext(ReferenceActionsContext);
  const selection = actions?.recentSelection;
  if (!actions || !selection || selection.field !== field || !selectedIds.includes(selection.id))
    return null;
  const target =
    field === 'category'
      ? ({ kind: 'category' } as const)
      : ({ kind: 'vocabulary', vocabulary: field } as const);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-2 rounded-md border border-border bg-muted/30 px-2.5 py-1">
      <p className="min-w-0 break-words text-xs" role="status">
        {selection.name} selected.
      </p>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="pointer-coarse:min-h-11"
        disabled={!actions.allowed(target)}
        onClick={() => {
          actions.undoSelection();
          requestAnimationFrame(() =>
            document.getElementById(focusTargetId)?.focus({ preventScroll: true }),
          );
        }}
      >
        Undo selection
      </Button>
    </div>
  );
}
