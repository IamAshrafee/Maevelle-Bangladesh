import type { CollectionDetailDto } from '@maevelle/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CatalogRequestError } from '../lib/catalog/api';
import { pageCapability } from '../lib/auth/access-policy';
import { merchandisingApi } from '../lib/merchandising/api';
import {
  collectionFields,
  metadataPatch,
  validateCollection,
} from '../lib/merchandising/collection-fields';
import {
  moveItem,
  publicationIssues,
  releaseStatus,
  selectionDiff,
  writeFailure,
} from '../lib/merchandising/draft';
import { newSection, selectSource, validateSections } from '../lib/merchandising/homepage-draft';
import { loadCompleteMembership } from '../lib/merchandising/membership';

const details = (page: number, version = 3): CollectionDetailDto => ({
  id: 'collection',
  version,
  publication: null,
  name: 'New edit',
  handle: 'new-edit',
  description: null,
  position: 0,
  status: 'ACTIVE',
  productCount: 501,
  updatedAt: '2026-11-16T00:00:00Z',
  items: Array.from({ length: page === 1 ? 500 : 1 }, (_, index) => {
    const position = (page - 1) * 500 + index;
    return { position, title: `Product ${position}`, productId: `id-${position}` };
  }),
  membershipPagination: { page, pageSize: 500, totalPages: 2, totalItems: 501 },
});

afterEach(() => vi.unstubAllGlobals());

describe('merchandising draft safety', () => {
  it('loads a 501-member draft in full without truncating the second page', async () => {
    const read = vi.fn(async (page: number) => details(page));
    const loaded = await loadCompleteMembership(read);
    expect(read.mock.calls).toEqual([[1], [2]]);
    expect(loaded.items.map(({ productId }) => productId)).toHaveLength(501);
    expect(loaded.items.at(-1)?.productId).toBe('id-500');
  });

  it('rejects a mixed revision, duplicate members, and a failed page', async () => {
    await expect(loadCompleteMembership(async (page) => details(page, page + 2))).rejects.toThrow(
      /changed while/u,
    );
    await expect(
      loadCompleteMembership(async (page) =>
        page === 1
          ? details(page)
          : {
              ...details(page),
              items: [{ productId: 'id-0', position: 500, title: 'Duplicate' }],
            },
      ),
    ).rejects.toThrow(/full product list/u);
    await expect(
      loadCompleteMembership(async (page) => {
        if (page === 2) throw Error('Page failed');
        return details(page);
      }),
    ).rejects.toThrow('Page failed');
  });

  it('moves across rendered page boundaries while preserving the complete selection', () => {
    const ids = details(1).items.map(({ productId }) => productId);
    const reordered = moveItem(ids, 11, 1);
    expect(reordered.slice(10, 14)).toEqual(['id-10', 'id-12', 'id-11', 'id-13']);
    expect(reordered).toHaveLength(ids.length);
    expect(selectionDiff(['a', 'b', 'c'], ['c', 'a', 'd'])).toEqual({
      added: ['d'],
      removed: ['b'],
      reordered: true,
    });
  });

  it('saves only modified metadata fields and validates handle and position', () => {
    const original = collectionFields(details(1));
    expect(metadataPatch(original, { ...original, name: ' Revised ', position: '2' })).toEqual({
      name: 'Revised',
      position: 2,
    });
    expect(
      validateCollection({ ...original, handle: 'Invalid Handle', position: '-1' }),
    ).toMatchObject({ handle: expect.any(String), position: expect.any(String) });
  });

  it('derives live status from the release and classifies stale errors independently', () => {
    const publication = { version: 2, publishedAt: '2026-11-16T00:00:00Z' };
    expect(releaseStatus({ version: 3, publication }, 'INACTIVE').label).toBe(
      'Published with draft changes',
    );
    expect(releaseStatus({ version: 1, publication: null }).label).toBe('Never published');
    expect(releaseStatus({ version: 5, publication: null }, undefined, true).label).toBe(
      'Withdrawn',
    );
    expect(writeFailure(new CatalogRequestError('Stale', 'STALE_VERSION', 409))).toBe('stale');
    expect(writeFailure(new CatalogRequestError('Handle reserved', 'CONFLICT', 409))).toBe(
      'rejected',
    );
    expect(writeFailure(new TypeError('connection dropped'))).toBe('uncertain');
    const issue = { code: 'INELIGIBLE_PRODUCT', field: 'productIds', id: 'id-0' };
    expect(
      publicationIssues(
        new CatalogRequestError('Eligibility', 'VALIDATION_FAILED', 422, { issues: [issue, {}] }),
      ),
    ).toEqual([issue]);
  });

  it('keeps homepage IDs when reordering and permits only supplied automatic sources', () => {
    const one = { ...newSection('a', 'SALE'), title: 'First' };
    const two = { ...newSection('b', 'NEW_ARRIVALS'), title: 'Second' };
    expect(moveItem([one, two], 0, 1).map(({ id }) => id)).toEqual(['b', 'a']);
    expect(validateSections([one, two], ['SALE'])).toMatchObject({
      b: { source: expect.any(String) },
    });
    expect(selectSource('AUTOMATIC', undefined)).toEqual({ type: 'FEATURED', productIds: [] });
    expect(validateSections([one, two], ['SALE', 'NEW_ARRIVALS'])).toEqual({});
  });
});

describe('merchandising transport and access', () => {
  it('uses scoped no-store requests and sends the full ordered versioned list once', async () => {
    const fetch = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>(async () =>
      Response.json({
        data: { version: 7, publication: null, categoryId: 'category', productIds: ['b', 'a'] },
      }),
    );
    vi.stubGlobal('fetch', fetch);
    const api = merchandisingApi('organization');
    await api.saveRanking('category', { version: 6, productIds: ['b', 'a'] });
    await api.ranking();
    expect(fetch.mock.calls.map(([path]) => path)).toEqual([
      '/api/admin/catalog/merchandising/ranking?categoryId=category',
      '/api/admin/catalog/merchandising/ranking',
    ]);
    const [, request] = fetch.mock.calls[0]!;
    expect(request?.cache).toBe('no-store');
    expect(request?.credentials).toBe('include');
    expect(new Headers(request?.headers).get('x-organization-id')).toBe('organization');
    expect(JSON.parse(request?.body as string)).toEqual({ version: 6, productIds: ['b', 'a'] });
  });

  it('uses the existing catalog read guard for every new route under the Admin base path', () => {
    for (const route of [
      '/admin/collections',
      '/admin/collections/id',
      '/admin/merchandising',
      '/admin/merchandising/categories',
      '/admin/merchandising/homepage',
    ]) {
      expect(pageCapability(route)).toBe('catalog.view');
    }
  });
});
