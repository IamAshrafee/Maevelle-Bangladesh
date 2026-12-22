import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import { requestWithDeadline } from '@/lib/api/client/deadline';
import { announceShopperTransition } from './shopper-transitions';
import {
  invalidateShopperSessionCache,
  resetShopperSessionCoordinatorForTest,
  resolveShopperPartition,
  SHOPPER_SESSION_CACHE_TTL_MS,
} from './shopper-session';

vi.mock('@/lib/api/client/deadline', () => ({
  requestWithDeadline: vi.fn(),
}));

const mockedRequest = vi.mocked(requestWithDeadline);
const PARTITION_A = 'A'.repeat(43);
const PARTITION_B = 'B'.repeat(43);

describe('resolveShopperPartition coordinator', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-23T00:00:00Z'));
    vi.stubGlobal('window', new EventTarget());
    mockedRequest.mockReset();
    resetShopperSessionCoordinatorForTest();
  });

  afterEach(() => {
    resetShopperSessionCoordinatorForTest();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('deduplicates concurrent lookups onto one network request', async () => {
    let resolveServer!: (value: { authenticated: true; partition: string }) => void;
    mockedRequest.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveServer = resolve;
        }),
    );

    const first = resolveShopperPartition(new AbortController().signal);
    const second = resolveShopperPartition(new AbortController().signal);

    expect(mockedRequest).toHaveBeenCalledTimes(1);
    resolveServer({ authenticated: true, partition: PARTITION_A });

    await expect(Promise.all([first, second])).resolves.toEqual([PARTITION_A, PARTITION_A]);
  });

  it('does not abort the shared request when only one caller aborts', async () => {
    let resolveServer!: (value: { authenticated: true; partition: string }) => void;
    let sharedSignal: AbortSignal | undefined;
    mockedRequest.mockImplementation((_path, init) => {
      sharedSignal = init?.signal as AbortSignal | undefined;
      return new Promise((resolve) => {
        resolveServer = resolve;
      });
    });

    const callerA = new AbortController();
    const callerB = new AbortController();
    const first = resolveShopperPartition(callerA.signal);
    const second = resolveShopperPartition(callerB.signal);

    callerA.abort();
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(sharedSignal?.aborted).toBe(false);

    resolveServer({ authenticated: true, partition: PARTITION_A });
    await expect(second).resolves.toBe(PARTITION_A);
    expect(mockedRequest).toHaveBeenCalledTimes(1);
  });

  it('caches guest null and account partition within TTL and refreshes after expiry', async () => {
    mockedRequest.mockRejectedValueOnce(
      new StorefrontClientApiError(401, 'UNAUTHENTICATED', 'Not signed in'),
    );

    await expect(resolveShopperPartition()).resolves.toBeNull();
    await expect(resolveShopperPartition()).resolves.toBeNull();
    expect(mockedRequest).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(SHOPPER_SESSION_CACHE_TTL_MS + 1);
    mockedRequest.mockResolvedValueOnce({ authenticated: true, partition: PARTITION_A });
    await expect(resolveShopperPartition()).resolves.toBe(PARTITION_A);
    await expect(resolveShopperPartition()).resolves.toBe(PARTITION_A);
    expect(mockedRequest).toHaveBeenCalledTimes(2);
  });

  it('never caches SESSION_EXPIRED or transient errors', async () => {
    mockedRequest
      .mockRejectedValueOnce(
        new StorefrontClientApiError(401, 'SESSION_EXPIRED', 'Session expired'),
      )
      .mockRejectedValueOnce(new StorefrontClientApiError(503, 'UNAVAILABLE', 'Down'))
      .mockResolvedValueOnce({ authenticated: true, partition: PARTITION_A });

    await expect(resolveShopperPartition()).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    await expect(resolveShopperPartition()).rejects.toMatchObject({ status: 503 });
    await expect(resolveShopperPartition()).resolves.toBe(PARTITION_A);
    expect(mockedRequest).toHaveBeenCalledTimes(3);
  });

  it('invalidates immediately on shopper transition or force=true', async () => {
    mockedRequest
      .mockResolvedValueOnce({ authenticated: true, partition: PARTITION_A })
      .mockResolvedValueOnce({ authenticated: true, partition: PARTITION_B })
      .mockResolvedValueOnce({ authenticated: true, partition: PARTITION_A });

    await expect(resolveShopperPartition()).resolves.toBe(PARTITION_A);
    announceShopperTransition('settled');
    await expect(resolveShopperPartition()).resolves.toBe(PARTITION_B);
    await expect(resolveShopperPartition(undefined, { force: true })).resolves.toBe(PARTITION_A);
    expect(mockedRequest).toHaveBeenCalledTimes(3);
  });

  it('prevents an invalidated in-flight response from poisoning the cache', async () => {
    let resolveOld!: (value: { authenticated: true; partition: string }) => void;
    mockedRequest
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOld = resolve;
          }),
      )
      .mockResolvedValueOnce({ authenticated: true, partition: PARTITION_B });

    const stale = resolveShopperPartition();
    invalidateShopperSessionCache();
    resolveOld({ authenticated: true, partition: PARTITION_A });
    await stale;

    await expect(resolveShopperPartition()).resolves.toBe(PARTITION_B);
    expect(mockedRequest).toHaveBeenCalledTimes(2);
  });
});
