import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createStorefrontRevalidator,
  storefrontTagsForAdminMutation,
} from './storefront-revalidation.js';

describe('storefrontTagsForAdminMutation', () => {
  it('maps public-facing Admin mutations to the right cache tags', () => {
    expect(storefrontTagsForAdminMutation('POST', '/admin/promotions/announcements', 201)).toEqual([
      'storefront:context',
    ]);
    expect(storefrontTagsForAdminMutation('PATCH', '/admin/settings/storefront', 200)).toEqual([
      'storefront:context',
    ]);
    expect(storefrontTagsForAdminMutation('POST', '/admin/catalog/categories', 201)).toEqual([
      'storefront:categories',
      'storefront:catalog',
    ]);
    expect(
      storefrontTagsForAdminMutation('POST', '/admin/catalog/merchandising/homepage/publish', 200),
    ).toEqual(['storefront:merchandising', 'storefront:catalog']);
    expect(storefrontTagsForAdminMutation('PATCH', '/admin/pricing/variants/1', 200)).toEqual([
      'storefront:catalog',
      'storefront:merchandising',
    ]);
    expect(storefrontTagsForAdminMutation('POST', '/admin/media/uploads/1/complete', 200)).toEqual([
      'storefront:catalog',
      'storefront:merchandising',
    ]);
    expect(storefrontTagsForAdminMutation('POST', '/admin/reviews/1/moderate', 200)).toEqual([
      'storefront:reviews',
      'storefront:catalog',
    ]);
  });

  it('ignores reads, failed requests, and unrelated Admin domains', () => {
    expect(storefrontTagsForAdminMutation('GET', '/admin/catalog/products', 200)).toEqual([]);
    expect(storefrontTagsForAdminMutation('POST', '/admin/catalog/products', 400)).toEqual([]);
    expect(storefrontTagsForAdminMutation('POST', '/admin/finance/journals', 201)).toEqual([]);
    expect(storefrontTagsForAdminMutation('POST', '/storefront/v1/carts', 201)).toEqual([]);
  });
});

describe('createStorefrontRevalidator', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('coalesces burst mutations into one authenticated POST request', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}', { status: 200 }));
    const revalidator = createStorefrontRevalidator({
      baseUrl: 'http://127.0.0.1:3000/',
      secret: 'test-secret',
      fetchImpl,
      coalesceMs: 150,
    });

    revalidator.enqueue(['storefront:catalog', 'storefront:merchandising']);
    revalidator.enqueue(['storefront:catalog', 'storefront:context']);
    expect(fetchImpl).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(160);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('http://127.0.0.1:3000/internal/revalidate');
    expect(init?.headers).toMatchObject({
      'content-type': 'application/json',
      'x-revalidate-secret': 'test-secret',
    });
    expect(JSON.parse(String(init?.body))).toEqual({
      tags: ['storefront:catalog', 'storefront:merchandising', 'storefront:context'],
    });
    revalidator.close();
  });

  it('never throws when the Storefront endpoint fails or is unreachable', async () => {
    const warn = vi.fn();
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new Error('ECONNREFUSED'));
    const revalidator = createStorefrontRevalidator({
      baseUrl: 'http://127.0.0.1:3000',
      secret: 'test-secret',
      fetchImpl,
      logger: { warn } as never,
    });

    revalidator.enqueue(['storefront:context']);
    await expect(revalidator.flush()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    revalidator.close();
  });
});
