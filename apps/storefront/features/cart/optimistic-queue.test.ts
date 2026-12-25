import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GuestCartViewDto } from '@maevelle/contracts';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import type { CartApi } from './api';
import { createCartController } from './controller';
import {
  addMoneyExact,
  multiplyMoneyExact,
  projectOptimisticCart,
  subtractMoneyClampedExact,
} from './optimistic-money';
import { createOptimisticCartQueue } from './optimistic-queue';
import { createCartJournal } from './pending-journal';
import {
  cartDiscountPending,
  cartHasOptimisticPending,
  cartSessionLocked,
  confirmedCartCount,
  displayCart,
} from './types';

const OWNER = '11111111-1111-4111-8111-111111111111';
const LINE_A = '22222222-2222-4222-8222-222222222222';
const LINE_B = '33333333-3333-4333-8333-333333333333';
const VAR_A = '44444444-4444-4444-8444-444444444444';
const VAR_B = '55555555-5555-4555-8555-555555555555';
const RECEIPT = '66666666-6666-4666-8666-666666666666';

function makeCart(overrides: Partial<GuestCartViewDto> = {}): GuestCartViewDto {
  return {
    id: OWNER,
    ownerContext: OWNER,
    intentRevision: '1',
    evaluatedAt: '2026-12-26T00:00:00.000Z',
    currency: 'BDT',
    version: 1,
    expiresAt: '2027-01-26T00:00:00.000Z',
    calculationVersion: 1,
    calculationFingerprint: 'fp-1',
    lines: [
      {
        id: LINE_A,
        variantId: VAR_A,
        sku: 'SKU-A',
        productTitle: 'Silk Scarf',
        productHandle: 'silk-scarf',
        mediaAssetId: null,
        options: [],
        quantity: '1',
        unitPrice: '1250.0000',
        compareAtUnitPrice: null,
        gross: '1250.0000',
        discount: '0.0000',
        net: '1250.0000',
        availability: 'AVAILABLE',
      },
      {
        id: LINE_B,
        variantId: VAR_B,
        sku: 'SKU-B',
        productTitle: 'Pearl Clip',
        productHandle: 'pearl-clip',
        mediaAssetId: null,
        options: [],
        quantity: '2',
        unitPrice: '450.0000',
        compareAtUnitPrice: null,
        gross: '900.0000',
        discount: '0.0000',
        net: '900.0000',
        availability: 'AVAILABLE',
      },
    ],
    appliedCoupons: [],
    merchandiseGross: '2150.0000',
    discountTotal: '0.0000',
    merchandiseNet: '2150.0000',
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

describe('exact optimistic money math', () => {
  it('avoids floating-point drift when projecting decimal prices', () => {
    expect(multiplyMoneyExact('19.99', 3)).toBe('59.97');
    expect(multiplyMoneyExact('1250.5000', 3)).toBe('3751.5000');
    expect(addMoneyExact('1250.5000', '450.2500')).toBe('1700.7500');
    expect(subtractMoneyClampedExact('100.0000', '250.0000')).toBe('0.0000');
  });

  it('projects quantities, collapsed removals, and flags coupon recalculations honestly', () => {
    const base = makeCart({
      appliedCoupons: ['WELCOME10'],
      discountTotal: '215.0000',
      merchandiseNet: '1935.0000',
    });

    const edited = projectOptimisticCart(base, {
      revision: 1,
      lineQuantities: { [LINE_A]: 3 },
      hiddenLineIds: [LINE_B],
      addCountDelta: 0,
      syncingLineIds: [],
      queuedCount: 2,
    });

    expect(edited.isOptimistic).toBe(true);
    expect(edited.discountPending).toBe(true);
    expect(edited.view.lines).toHaveLength(1);
    expect(edited.view.lines[0]?.quantity).toBe('3');
    expect(edited.view.lines[0]?.gross).toBe('3750.0000');
    expect(edited.view.merchandiseGross).toBe('3750.0000');
    // Server-verified discount stays untouched until server recalculates.
    expect(edited.view.discountTotal).toBe('215.0000');
    expect(edited.view.merchandiseNet).toBe('3535.0000');
  });
});

describe('createOptimisticCartQueue', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('coalesces rapid + taps (1 -> 6) into a single PATCH with the settled quantity', async () => {
    let confirmed = makeCart();
    const commitQuantity = vi.fn(async (lineId: string, qty: number) => {
      confirmed = makeCart({
        version: confirmed.version + 1,
        lines: confirmed.lines.map((l) => (l.id === lineId ? { ...l, quantity: String(qty) } : l)),
      });
      return confirmed;
    });
    const queue = createOptimisticCartQueue({
      commitQuantity,
      commitRemove: vi.fn(async () => confirmed),
      refreshCart: vi.fn(async () => confirmed),
      getConfirmed: () => confirmed,
      onChange: vi.fn(),
      quantityDebounceMs: 300,
    });

    for (const qty of [2, 3, 4, 5, 6]) {
      expect(queue.queueQuantity(LINE_A, qty)).toBe(true);
      expect(queue.getSnapshot().lineQuantities[LINE_A]).toBe(qty);
    }
    expect(commitQuantity).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(300);
    expect(commitQuantity).toHaveBeenCalledTimes(1);
    expect(commitQuantity).toHaveBeenCalledWith(LINE_A, 6);
    expect(queue.hasPending()).toBe(false);
  });

  it('sends zero network requests when edits return to the confirmed quantity before debounce fires', async () => {
    const confirmed = makeCart();
    const commitQuantity = vi.fn(async () => confirmed);
    const queue = createOptimisticCartQueue({
      commitQuantity,
      commitRemove: vi.fn(async () => confirmed),
      refreshCart: vi.fn(async () => confirmed),
      getConfirmed: () => confirmed,
      onChange: vi.fn(),
      quantityDebounceMs: 300,
    });

    queue.queueQuantity(LINE_A, 2);
    queue.queueQuantity(LINE_A, 3);
    queue.queueQuantity(LINE_A, 1);

    await vi.advanceTimersByTimeAsync(350);
    expect(commitQuantity).not.toHaveBeenCalled();
    expect(queue.hasPending()).toBe(false);
  });

  it('prevents an older in-flight PATCH response from snapping quantity backward', async () => {
    let confirmed = makeCart();
    const first = deferred<GuestCartViewDto>();
    const second = deferred<GuestCartViewDto>();
    const commitQuantity = vi
      .fn<(lineId: string, qty: number) => Promise<GuestCartViewDto>>()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);

    const queue = createOptimisticCartQueue({
      commitQuantity,
      commitRemove: vi.fn(async () => confirmed),
      refreshCart: vi.fn(async () => confirmed),
      getConfirmed: () => confirmed,
      onChange: vi.fn(),
      quantityDebounceMs: 200,
    });

    queue.queueQuantity(LINE_A, 3);
    await vi.advanceTimersByTimeAsync(200);
    expect(commitQuantity).toHaveBeenCalledTimes(1);

    // User taps up to 5 while PATCH(3) is still in flight.
    queue.queueQuantity(LINE_A, 5);
    expect(queue.getSnapshot().lineQuantities[LINE_A]).toBe(5);

    // Older PATCH(3) completes: confirmed becomes 3, overlay MUST stay at 5!
    confirmed = makeCart({
      version: 2,
      lines: confirmed.lines.map((l) => (l.id === LINE_A ? { ...l, quantity: '3' } : l)),
    });
    first.resolve(confirmed);
    await vi.advanceTimersByTimeAsync(200);

    expect(queue.getSnapshot().lineQuantities[LINE_A]).toBe(5);
    expect(commitQuantity).toHaveBeenCalledTimes(2);
    expect(commitQuantity).toHaveBeenLastCalledWith(LINE_A, 5);

    confirmed = makeCart({
      version: 3,
      lines: confirmed.lines.map((l) => (l.id === LINE_A ? { ...l, quantity: '5' } : l)),
    });
    second.resolve(confirmed);
    await vi.advanceTimersByTimeAsync(0);
    expect(queue.hasPending()).toBe(false);
  });

  it('rolls back cleanly on 500 error and provides a working idempotent retry', async () => {
    let confirmed = makeCart();
    const onRejection = vi.fn();
    const commitQuantity = vi
      .fn<(lineId: string, qty: number) => Promise<GuestCartViewDto>>()
      .mockRejectedValueOnce(new StorefrontClientApiError(500, 'UNAVAILABLE', 'Server busy'))
      .mockImplementationOnce(async (lineId, qty) => {
        confirmed = makeCart({
          version: 2,
          lines: confirmed.lines.map((l) => (l.id === lineId ? { ...l, quantity: String(qty) } : l)),
        });
        return confirmed;
      });

    const queue = createOptimisticCartQueue({
      commitQuantity,
      commitRemove: vi.fn(async () => confirmed),
      refreshCart: vi.fn(async () => confirmed),
      getConfirmed: () => confirmed,
      onChange: vi.fn(),
      onRejection,
      quantityDebounceMs: 200,
    });

    queue.queueQuantity(LINE_A, 4);
    await vi.advanceTimersByTimeAsync(200);

    // Rolled back — no stuck optimistic quantity.
    expect(queue.getSnapshot().lineQuantities[LINE_A]).toBeUndefined();
    expect(onRejection).toHaveBeenCalledTimes(1);
    const event = onRejection.mock.calls[0]![0];
    expect(event.attemptedQuantity).toBe(4);
    expect(event.retry).toBeTypeOf('function');

    await event.retry();
    expect(commitQuantity).toHaveBeenCalledTimes(2);
    expect(commitQuantity).toHaveBeenLastCalledWith(LINE_A, 4);
  });

  it('clamps to server-suggestedQuantity on stock conflict (422 UNAVAILABLE)', async () => {
    const confirmed = makeCart();
    const refreshedWithSuggestion = makeCart({
      commerceReview: {
        merchandiseReady: false,
        deliveryEligibility: 'NOT_EVALUATED',
        coupons: [],
        issues: [
          {
            code: 'INSUFFICIENT_CURRENT_STOCK',
            lineId: LINE_A,
            action: 'REDUCE_OR_REPLACE_OR_REMOVE',
            suggestedQuantity: 2,
          },
        ],
      },
    });
    const onRejection = vi.fn();
    const refreshCart = vi.fn(async () => refreshedWithSuggestion);
    const queue = createOptimisticCartQueue({
      commitQuantity: vi.fn(async () => {
        throw new StorefrontClientApiError(422, 'UNAVAILABLE', 'Requested quantity is not available.');
      }),
      commitRemove: vi.fn(async () => confirmed),
      refreshCart,
      getConfirmed: () => confirmed,
      onChange: vi.fn(),
      onRejection,
      quantityDebounceMs: 100,
    });

    queue.queueQuantity(LINE_A, 5);
    await vi.advanceTimersByTimeAsync(100);

    expect(refreshCart).toHaveBeenCalledTimes(1);
    expect(queue.hasPending()).toBe(false);
    expect(onRejection).toHaveBeenCalledTimes(1);
    expect(onRejection.mock.calls[0]![0]).toMatchObject({
      kind: 'set-quantity',
      lineId: LINE_A,
      attemptedQuantity: 5,
      clampedQuantity: 2,
    });
    expect(onRejection.mock.calls[0]![0].issue.message).toContain('2');
  });

  it('defers DELETE during Undo window and cancels with zero network requests on Undo', async () => {
    const confirmed = makeCart();
    const commitRemove = vi.fn(async () => confirmed);
    const queue = createOptimisticCartQueue({
      commitQuantity: vi.fn(async () => confirmed),
      commitRemove,
      refreshCart: vi.fn(async () => confirmed),
      getConfirmed: () => confirmed,
      onChange: vi.fn(),
      removeUndoMs: 5500,
    });

    expect(queue.scheduleRemove(LINE_A)).toBe(true);
    expect(queue.getSnapshot().hiddenLineIds).toEqual([LINE_A]);

    await vi.advanceTimersByTimeAsync(2000);
    expect(commitRemove).not.toHaveBeenCalled();

    // Undo restores item cleanly with zero network requests!
    expect(queue.undoRemove(LINE_A)).toBe(true);
    expect(queue.getSnapshot().hiddenLineIds).toEqual([]);
    await vi.advanceTimersByTimeAsync(6000);
    expect(commitRemove).not.toHaveBeenCalled();
  });

  it('cancels deferred Undo and flushes immediately on Checkout Flush Barrier', async () => {
    let confirmed = makeCart();
    const callOrder: string[] = [];
    const onForceCommit = vi.fn();
    const commitQuantity = vi.fn(async (lineId: string, qty: number) => {
      callOrder.push(`patch:${lineId}:${qty}`);
      confirmed = makeCart({
        version: confirmed.version + 1,
        lines: confirmed.lines.map((l) => (l.id === lineId ? { ...l, quantity: String(qty) } : l)),
      });
      return confirmed;
    });
    const commitRemove = vi.fn(async (lineId: string) => {
      callOrder.push(`delete:${lineId}`);
      confirmed = makeCart({
        version: confirmed.version + 1,
        lines: confirmed.lines.filter((l) => l.id !== lineId),
      });
      return confirmed;
    });
    const queue = createOptimisticCartQueue({
      commitQuantity,
      commitRemove,
      refreshCart: vi.fn(async () => confirmed),
      getConfirmed: () => confirmed,
      onChange: vi.fn(),
      quantityDebounceMs: 300,
      removeUndoMs: 5500,
    });

    queue.queueQuantity(LINE_A, 4);
    queue.scheduleRemove(LINE_B, undefined, { onForceCommit });

    const flushResult = await queue.flush();
    expect(flushResult).toEqual({ ok: true });
    expect(onForceCommit).toHaveBeenCalledTimes(1);
    expect(callOrder).toEqual([`patch:${LINE_A}:4`, `delete:${LINE_B}`]);
    expect(queue.hasPending()).toBe(false);
  });

  it('fails fast when offline without leaving stuck ghost state', () => {
    const confirmed = makeCart();
    const onRejection = vi.fn();
    const queue = createOptimisticCartQueue({
      commitQuantity: vi.fn(async () => confirmed),
      commitRemove: vi.fn(async () => confirmed),
      refreshCart: vi.fn(async () => confirmed),
      getConfirmed: () => confirmed,
      onChange: vi.fn(),
      onRejection,
      isOnline: () => false,
    });

    expect(queue.queueQuantity(LINE_A, 3)).toBe(false);
    expect(queue.scheduleRemove(LINE_B)).toBe(false);
    expect(queue.hasPending()).toBe(false);
    expect(onRejection).toHaveBeenCalledTimes(2);
    expect(onRejection.mock.calls[0]![0].issue.message).toMatch(/offline/i);
  });
});

describe('createCartController optimistic integration', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('projects optimistic count, line totals, and fences background refreshes while dirty', async () => {
    const initial = makeCart({
      appliedCoupons: ['SAVE10'],
      discountTotal: '100.0000',
      merchandiseNet: '2050.0000',
    });
    const api: CartApi = {
      forgetSession: vi.fn(async () => ({ sessionForgotten: true as const })),
      get: vi.fn(async () => initial),
      initialize: vi.fn(async () => initial),
      mutate: vi.fn(async (intent) => {
        const nextQty = intent.command.kind === 'set' ? intent.command.quantity : '1';
        return {
          ...initial,
          version: intent.version + 1,
          intentRevision: String(intent.version + 1),
          lines: initial.lines.map((l) =>
            l.id === LINE_A ? { ...l, quantity: nextQty, gross: '5000.0000', net: '5000.0000' } : l,
          ),
          outcome: {
            receiptId: RECEIPT,
            operation: intent.command.kind,
            committedVersion: String(intent.version + 1),
            eventIds: [RECEIPT],
            replayed: false,
            changes: [],
          },
        };
      }),
    };

    const controller = createCartController({
      api,
      journal: createCartJournal(memoryStorage(), () => 1000),
      coordinate: (task) => task(),
      notify: vi.fn(),
      uuid: () => crypto.randomUUID(),
      now: () => 1000,
      quantityDebounceMs: 300,
    });

    await controller.refresh();
    expect(confirmedCartCount(controller.getSnapshot())).toBe(3);

    controller.queueQuantity(LINE_A, 4);
    const snap = controller.getSnapshot();
    expect(cartHasOptimisticPending(snap)).toBe(true);
    expect(cartSessionLocked(snap)).toBe(false);
    expect(cartDiscountPending(snap)).toBe(true);
    expect(confirmedCartCount(snap)).toBe(6);
    expect(displayCart(snap)?.lines[0]?.quantity).toBe('4');
    // Authoritative confirmed state remains strictly untouched until server confirms.
    expect(snap.confirmed?.lines[0]?.quantity).toBe('1');

    // Non-forced background refresh while dirty MUST NOT trigger a clobbering GET.
    const getCallsBefore = vi.mocked(api.get).mock.calls.length;
    await controller.refresh(false);
    expect(vi.mocked(api.get).mock.calls.length).toBe(getCallsBefore);

    // Flush settles cleanly into server-confirmed state.
    const flushed = await controller.flushOptimistic();
    expect(flushed).toEqual({ ok: true });
    expect(cartHasOptimisticPending(controller.getSnapshot())).toBe(false);
    expect(controller.getSnapshot().confirmed?.lines[0]?.quantity).toBe('4');
  });
});
