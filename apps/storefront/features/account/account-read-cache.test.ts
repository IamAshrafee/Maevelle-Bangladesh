import { describe, expect, it } from 'vitest';
import { createAccountReadCache } from './account-read-cache';

describe('account read cache', () => {
  it('requires a verified owner and clears data on an owner change', () => {
    const cache = createAccountReadCache(() => 0);
    cache.authorize('owner-a');
    cache.write('owner-a', 'orders', ['private'], cache.ticket());
    expect(cache.read('owner-a', 'orders')).toEqual(['private']);
    cache.authorize('owner-a');
    expect(cache.read('owner-a', 'orders')).toEqual(['private']);
    expect(cache.read('owner-b', 'orders')).toBeUndefined();
    cache.authorize('owner-b');
    expect(cache.read('owner-a', 'orders')).toBeUndefined();
    expect(cache.read('owner-b', 'orders')).toBeUndefined();
  });

  it('rejects late responses after invalidation or sign-out', () => {
    const cache = createAccountReadCache(() => 0);
    cache.authorize('owner-a');
    const oldTicket = cache.ticket();
    cache.invalidate();
    cache.write('owner-a', 'orders', ['stale'], oldTicket);
    expect(cache.read('owner-a', 'orders')).toBeUndefined();
    const ticket = cache.ticket();
    cache.clear();
    cache.authorize('owner-a');
    cache.write('owner-a', 'orders', ['stale'], ticket);
    expect(cache.read('owner-a', 'orders')).toBeUndefined();
  });

  it('expires cached data and clears it when the session is unavailable', () => {
    let now = 0;
    const cache = createAccountReadCache(() => now);
    cache.authorize('owner-a');
    cache.write('owner-a', 'orders', ['private'], cache.ticket());
    now = 60_000;
    expect(cache.read('owner-a', 'orders')).toEqual(['private']);
    now = 5 * 60_000;
    expect(cache.read('owner-a', 'orders')).toBeUndefined();
    cache.write('owner-a', 'orders', ['private'], cache.ticket());
    cache.authorize(null);
    cache.authorize('owner-a');
    expect(cache.read('owner-a', 'orders')).toBeUndefined();
  });
});
