import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkoutDeliveryDraftKey,
  clearAllCheckoutDeliveryDrafts,
  clearCheckoutDeliveryDraft,
  clearPartitionCheckoutDeliveryDrafts,
  createDebouncedDraftWriter,
  readCheckoutDeliveryDraft,
  sanitizeCheckoutDeliveryDraft,
  writeCheckoutDeliveryDraft,
} from './delivery-draft';

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

describe('checkout delivery draft persistence', () => {
  let sessionStorage: Storage;

  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage = createMemoryStorage();
    vi.stubGlobal('window', { sessionStorage });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('persists only allow-listed non-sensitive fields and drops sensitive keys', () => {
    const sanitized = sanitizeCheckoutDeliveryDraft({
      recipientName: 'Nadia Karim',
      mobile: '01712345678',
      email: 'nadia@example.com',
      geographyNodeId: 'dhaka',
      addressLine1: 'House 12, Road 4',
      addressLine2: 'Flat 3B',
      instructions: 'Call on arrival',
      cardNumber: '4242',
      cvv: '123',
      password: 'secret',
      otp: '998877',
      token: 'abc',
    });

    expect(sanitized).toEqual({
      recipientName: 'Nadia Karim',
      mobile: '01712345678',
      email: 'nadia@example.com',
      geographyNodeId: 'dhaka',
      addressLine1: 'House 12, Road 4',
      addressLine2: 'Flat 3B',
      instructions: 'Call on arrival',
      isGift: false,
      giftMessage: null,
      hidePricesOnParcel: false,
      billingSameAsDelivery: true,
      billingAddress: null,
    });
    expect(Object.keys(sanitized ?? {})).not.toContain('cardNumber');
    expect(Object.keys(sanitized ?? {})).not.toContain('cvv');
    expect(Object.keys(sanitized ?? {})).not.toContain('password');
    expect(Object.keys(sanitized ?? {})).not.toContain('otp');
    expect(Object.keys(sanitized ?? {})).not.toContain('token');
  });

  it('writes versioned envelopes, reads them back, and migrates legacy flat drafts', () => {
    const key = checkoutDeliveryDraftKey('acct-1', 'draft-1')!;
    const ok = writeCheckoutDeliveryDraft(
      key,
      {
        recipientName: 'Farhana',
        mobile: '01800000000',
        email: null,
        geographyNodeId: 'dhaka',
        addressLine1: 'Banani 11',
        addressLine2: null,
        instructions: null,
      },
      1_000_000,
    );
    expect(ok).toBe(true);
    expect(readCheckoutDeliveryDraft(key, 1_005_000)?.recipientName).toBe('Farhana');

    // Expired drafts self-clean
    expect(readCheckoutDeliveryDraft(key, 1_000_000 + 25 * 60 * 60 * 1000)).toBeNull();
    expect(sessionStorage.getItem(key)).toBeNull();

    // Legacy flat JSON draft still restores cleanly
    sessionStorage.setItem(
      key,
      JSON.stringify({ recipientName: 'Legacy User', mobile: '01711111111' }),
    );
    expect(readCheckoutDeliveryDraft(key)?.recipientName).toBe('Legacy User');
  });

  it('debounces writes, flushes immediately on demand, and cancels pending writes on clear', () => {
    const key = checkoutDeliveryDraftKey('guest', 'draft-2')!;
    const writer = createDebouncedDraftWriter(250);

    writer.schedule(key, {
      recipientName: 'A',
      mobile: '',
      email: null,
      geographyNodeId: '',
      addressLine1: '',
      addressLine2: null,
      instructions: null,
    });
    writer.schedule(key, {
      recipientName: 'Ayesha',
      mobile: '',
      email: null,
      geographyNodeId: '',
      addressLine1: '',
      addressLine2: null,
      instructions: null,
    });

    expect(sessionStorage.getItem(key)).toBeNull();
    vi.advanceTimersByTime(250);
    expect(readCheckoutDeliveryDraft(key)?.recipientName).toBe('Ayesha');

    writer.schedule(key, {
      recipientName: 'Ayesha Siddika',
      mobile: '',
      email: null,
      geographyNodeId: '',
      addressLine1: '',
      addressLine2: null,
      instructions: null,
    });
    writer.flush();
    expect(readCheckoutDeliveryDraft(key)?.recipientName).toBe('Ayesha Siddika');

    writer.schedule(key, {
      recipientName: 'Should cancel',
      mobile: '',
      email: null,
      geographyNodeId: '',
      addressLine1: '',
      addressLine2: null,
      instructions: null,
    });
    writer.cancel();
    clearCheckoutDeliveryDraft(key);
    vi.advanceTimersByTime(1000);
    expect(sessionStorage.getItem(key)).toBeNull();
  });

  it('clears drafts by partition and globally on sign-out', () => {
    const a1 = checkoutDeliveryDraftKey('acct-a', '1')!;
    const a2 = checkoutDeliveryDraftKey('acct-a', '2')!;
    const b1 = checkoutDeliveryDraftKey('acct-b', '1')!;
    const value = {
      recipientName: 'Shopper',
      mobile: '01700000000',
      email: null,
      geographyNodeId: 'dhaka',
      addressLine1: 'Gulshan 2',
      addressLine2: null,
      instructions: null,
    };
    writeCheckoutDeliveryDraft(a1, value);
    writeCheckoutDeliveryDraft(a2, value);
    writeCheckoutDeliveryDraft(b1, value);

    expect(clearPartitionCheckoutDeliveryDrafts('acct-a')).toBe(2);
    expect(readCheckoutDeliveryDraft(a1)).toBeNull();
    expect(readCheckoutDeliveryDraft(b1)?.recipientName).toBe('Shopper');

    expect(clearAllCheckoutDeliveryDrafts()).toBe(1);
    expect(readCheckoutDeliveryDraft(b1)).toBeNull();
  });

  it('fails silently when sessionStorage throws (private browsing / disabled storage)', () => {
    const throwingStorage = {
      get length() {
        throw new Error('blocked');
      },
      clear: () => {
        throw new Error('blocked');
      },
      getItem: () => {
        throw new Error('blocked');
      },
      key: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    } as unknown as Storage;
    vi.stubGlobal('window', { sessionStorage: throwingStorage });

    const key = checkoutDeliveryDraftKey('guest', 'private-draft');
    expect(readCheckoutDeliveryDraft(key)).toBeNull();
    expect(
      writeCheckoutDeliveryDraft(key, {
        recipientName: 'Nadia',
        mobile: '',
        email: null,
        geographyNodeId: '',
        addressLine1: '',
        addressLine2: null,
        instructions: null,
      }),
    ).toBe(false);
    expect(clearAllCheckoutDeliveryDrafts()).toBe(0);
  });
});
