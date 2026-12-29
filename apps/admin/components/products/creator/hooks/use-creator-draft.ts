'use client';

import { useEffect, useRef, useState } from 'react';
import type { ProductCreatorDraft } from '../types';

import {
  DRAFT_STORAGE_KEY,
  getDraftStorageKey,
  readDraftSnapshot,
  removeDraftSnapshot,
  writeDraftSnapshot,
  type DraftSnapshot,
} from '../utils/product-draft-storage';

export { DRAFT_STORAGE_KEY, getDraftStorageKey };

interface UseCreatorDraftOptions {
  readonly productId?: string | undefined;
  readonly scope: string;
  readonly isDirty: boolean;
  readonly loading: boolean;
  readonly canRestoreLegacy: (draft: ProductCreatorDraft) => boolean;
  readonly getDraftData: () => Omit<ProductCreatorDraft, 'timestamp' | 'requestId'>;
  readonly onRestore: (draft: ProductCreatorDraft) => void;
  readonly onError?: (message: string) => void;
}

export function useCreatorDraft({
  productId,
  scope,
  isDirty,
  loading,
  canRestoreLegacy,
  getDraftData,
  onRestore,
  onError,
}: UseCreatorDraftOptions) {
  const legacyKey = getDraftStorageKey(productId);
  const activeKey = getDraftStorageKey(productId, scope);
  const [candidate, setCandidate] = useState<DraftSnapshot | null>(null);
  const owned = useRef<DraftSnapshot | null>(null);
  const requestId = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (loading) return;
    const refresh = () => {
      try {
        const current = readDraftSnapshot(localStorage, activeKey);
        const legacy = current
          ? null
          : (readDraftSnapshot(localStorage, legacyKey) ??
            (!productId ? readDraftSnapshot(localStorage, DRAFT_STORAGE_KEY) : null));
        const next = current ?? (legacy && canRestoreLegacy(legacy.draft) ? legacy : null);
        setCandidate(next && next.raw !== owned.current?.raw ? next : null);
      } catch {
        // Browser storage can be blocked.
      }
    };
    refresh();
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [activeKey, legacyKey, productId, loading, canRestoreLegacy]);

  const persistDraft = () => {
    const id = (requestId.current ??= crypto.randomUUID());
    try {
      const previous = owned.current;
      const draft: ProductCreatorDraft = {
        ...getDraftData(),
        timestamp: Date.now(),
        requestId: id,
      };
      const saved = writeDraftSnapshot(localStorage, activeKey, draft, previous);
      if (!saved) return id;
      owned.current = saved;
      if (previous && previous.key !== activeKey) removeDraftSnapshot(localStorage, previous);
    } catch {
      // The in-memory request ID still protects retries in the current tab.
    }
    return id;
  };

  useEffect(() => {
    if (!isDirty || loading) return;
    timer.current = setTimeout(persistDraft, 1500);
    return () => clearTimeout(timer.current);
  });

  const handleRestoreDraft = () => {
    if (!candidate) return;
    clearTimeout(timer.current);
    try {
      const current = readDraftSnapshot(localStorage, candidate.key);
      if (!current || current.raw !== candidate.raw) {
        setCandidate(current);
        onError?.(
          'This browser draft changed in another tab. Review the latest draft before restoring.',
        );
        return;
      }
      onRestore(current.draft);
      const id = current.draft.requestId ?? crypto.randomUUID();
      requestId.current = id;
      owned.current = current;
      if (!current.draft.requestId) {
        const draft = { ...current.draft, requestId: id };
        try {
          owned.current = writeDraftSnapshot(localStorage, current.key, draft, current) ?? current;
        } catch {
          // The restored draft can still be saved with the in-memory request ID.
        }
      }
      setCandidate(null);
    } catch (error) {
      onError?.(
        error instanceof Error ? error.message : 'This browser draft could not be restored.',
      );
    }
  };

  const handleDiscardDraft = () => {
    clearTimeout(timer.current);
    try {
      removeDraftSnapshot(localStorage, candidate);
    } catch {
      onError?.('This browser draft could not be discarded.');
      return;
    }
    setCandidate(null);
  };

  const clearDraft = () => {
    clearTimeout(timer.current);
    try {
      removeDraftSnapshot(localStorage, owned.current);
    } catch {
      // The server has already saved the product.
    }
    owned.current = null;
    requestId.current = null;
    setCandidate(null);
  };

  return {
    draftTimestamp: candidate?.draft.timestamp ?? null,
    handleRestoreDraft,
    handleDiscardDraft,
    persistDraft,
    clearDraft,
  };
}
