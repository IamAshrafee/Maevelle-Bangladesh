import type { ProductCreatorDraft } from '../types';

export const DRAFT_STORAGE_KEY = 'maevelle_product_creator_draft_v2';

export function getDraftStorageKey(productId?: string, scope?: string): string {
  const key = productId
    ? `maevelle_product_draft_${productId}`
    : 'maevelle_product_creator_draft_new';
  return scope ? `${key}:${scope}` : key;
}

export interface DraftSnapshot {
  key: string;
  raw: string;
  draft: ProductCreatorDraft;
}

type DraftStorage = Pick<Storage, 'getItem' | 'removeItem' | 'setItem'>;

export function readDraftSnapshot(storage: DraftStorage, key: string): DraftSnapshot | null {
  const raw = storage.getItem(key);
  if (!raw) return null;
  try {
    const draft = JSON.parse(raw) as ProductCreatorDraft | null;
    return draft && Number.isFinite(draft.timestamp) ? { key, raw, draft } : null;
  } catch {
    return null;
  }
}

export function writeDraftSnapshot(
  storage: DraftStorage,
  key: string,
  draft: ProductCreatorDraft,
  owned: DraftSnapshot | null,
): DraftSnapshot | null {
  const current = readDraftSnapshot(storage, key);
  const expected = owned?.key === key ? owned.raw : undefined;
  if (current?.raw !== expected) return null;
  const raw = JSON.stringify(draft);
  storage.setItem(key, raw);
  return { key, raw, draft };
}

export function removeDraftSnapshot(storage: DraftStorage, snapshot: DraftSnapshot | null) {
  if (snapshot && storage.getItem(snapshot.key) === snapshot.raw) {
    storage.removeItem(snapshot.key);
  }
}
