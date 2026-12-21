import { describe, expect, it, vi } from 'vitest';
import { createInitiationGate } from './initiation-gate';

describe('checkout initiation coordination', () => {
  it('shares the same source and rejects a different source until it settles', async () => {
    const gate = createInitiationGate<string>();
    let resolve!: (value: string) => void;
    const start = vi.fn(
      () =>
        new Promise<string>((done) => {
          resolve = done;
        }),
    );
    const source = { kind: 'CART', cartId: 'cart', cartRevision: '1' } as const;
    const first = gate(source, start);
    const second = gate({ ...source }, start);
    await expect(gate({ ...source, cartRevision: '2' }, start)).rejects.toMatchObject({
      code: 'SOURCE_CHANGED',
    });
    await expect(
      gate({ kind: 'BUY_NOW', variantId: 'v', quantity: '1' }, start),
    ).rejects.toMatchObject({ code: 'CHECKOUT_BUSY' });
    await Promise.resolve();
    expect(start).toHaveBeenCalledTimes(1);
    resolve('review');
    await expect(Promise.all([first, second])).resolves.toEqual(['review', 'review']);
    await expect(gate({ ...source, cartRevision: '2' }, async () => 'next')).resolves.toBe('next');
  });

  it('releases the gate after an unsuccessful attempt', async () => {
    const gate = createInitiationGate<string>();
    const source = { kind: 'CART', cartId: 'cart', cartRevision: '1' } as const;
    await expect(
      gate(source, async () => {
        throw new Error('unavailable');
      }),
    ).rejects.toThrow('unavailable');
    await expect(gate({ ...source, cartRevision: '2' }, async () => 'recovered')).resolves.toBe(
      'recovered',
    );
  });
});
