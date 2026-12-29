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

  it('invalidates targeted keys and prefixes without wiping unrelated cache entries', () => {
    const cache = createAccountReadCache(() => 0);
    cache.authorize('owner-a');
    const ordersTicket = cache.ticket();
    const profileTicket = cache.ticket();
    cache.write('owner-a', 'addresses', ['addr-1'], cache.ticket());
    cache.write('owner-a', 'overview', { addressesCount: 1 }, cache.ticket());
    cache.write('owner-a', 'orders:', ['order-1'], cache.ticket());
    cache.write('owner-a', 'orders:status=CONFIRMED', ['order-2'], cache.ticket());

    cache.invalidateKey('addresses');
    cache.invalidateKey('overview');
    expect(cache.read('owner-a', 'addresses')).toBeUndefined();
    expect(cache.read('owner-a', 'overview')).toBeUndefined();
    expect(cache.read('owner-a', 'orders:')).toEqual(['order-1']);
    expect(cache.read('owner-a', 'orders:status=CONFIRMED')).toEqual(['order-2']);

    // Unrelated in-flight response started before invalidateKey('addresses') still succeeds.
    cache.write('owner-a', 'profile', { name: 'Nadia' }, profileTicket);
    expect(cache.read('owner-a', 'profile')).toEqual({ name: 'Nadia' });

    // Stale response for invalidated prefix is rejected while profile stays warm.
    cache.invalidatePrefix('orders:');
    cache.write('owner-a', 'orders:status=PENDING', ['stale'], ordersTicket);
    expect(cache.read('owner-a', 'orders:')).toBeUndefined();
    expect(cache.read('owner-a', 'orders:status=CONFIRMED')).toBeUndefined();
    expect(cache.read('owner-a', 'orders:status=PENDING')).toBeUndefined();
    expect(cache.read('owner-a', 'profile')).toEqual({ name: 'Nadia' });
  });
});
