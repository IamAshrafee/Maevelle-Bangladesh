import { expect, it } from 'vitest';

import type { ProductCreatorDraft } from '../components/products/creator/types';
import {
  getDraftStorageKey,
  readDraftSnapshot,
  removeDraftSnapshot,
  writeDraftSnapshot,
} from '../components/products/creator/utils/product-draft-storage';

it('keeps a newer browser snapshot when another tab saves or cancels an older one', () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
  const key = getDraftStorageKey(undefined, 'workspace:editor');
  const draft = {
    timestamp: 100,
    title: 'Original draft',
    requestId: crypto.randomUUID(),
  } as ProductCreatorDraft;
  const original = writeDraftSnapshot(storage, key, draft, null);
  const newer = writeDraftSnapshot(storage, key, { ...draft, title: 'Changed draft' }, original);
  expect(newer?.draft.requestId).toBe(draft.requestId);
  expect(writeDraftSnapshot(storage, key, draft, original)).toBeNull();
  removeDraftSnapshot(storage, original);
  expect(readDraftSnapshot(storage, key)).toEqual(newer);
  expect(
    readDraftSnapshot(storage, getDraftStorageKey(undefined, 'workspace:other-editor')),
  ).toBeNull();

  removeDraftSnapshot(storage, newer);
  expect(writeDraftSnapshot(storage, key, draft, newer)).toBeNull();
  expect(readDraftSnapshot(storage, key)).toBeNull();
});
