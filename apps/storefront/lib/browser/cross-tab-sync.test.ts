import { describe, expect, it, vi } from 'vitest';
import {
  CROSS_TAB_FALLBACK_KEY,
  CROSS_TAB_REVISIONS_KEY,
  CROSS_TAB_SCHEMA_VERSION,
  createCrossTabSync,
  isValidCrossTabEnvelope,
} from './cross-tab-sync';

class MemoryStorage {
  private readonly map = new Map<string, string>();
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
}

class FakeEventTarget {
  readonly listeners = new Map<string, Set<EventListener>>();
  addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
    const fn =
      typeof listener === 'function' ? listener : (event: Event) => listener.handleEvent(event);
    const set = this.listeners.get(type) ?? new Set();
    set.add(fn);
    this.listeners.set(type, set);
  }
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
    const fn = typeof listener === 'function' ? listener : null;
    if (fn) this.listeners.get(type)?.delete(fn);
  }
  dispatch(type: string, event: Record<string, unknown>) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event as unknown as Event);
    }
  }
}

class FakeBroadcastHub {
  private readonly channels = new Set<FakeBroadcastChannel>();
  connect() {
    const channel = new FakeBroadcastChannel(this);
    this.channels.add(channel);
    return channel;
  }
  broadcast(sender: FakeBroadcastChannel, message: unknown) {
    for (const channel of this.channels) {
      if (channel !== sender && !channel.closed) {
        channel.onmessage?.({ data: message });
      }
    }
  }
  remove(channel: FakeBroadcastChannel) {
    this.channels.delete(channel);
  }
}

class FakeBroadcastChannel {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  closed = false;
  constructor(private readonly hub: FakeBroadcastHub) {}
  postMessage(message: unknown) {
    if (this.closed) return;
    this.hub.broadcast(this, message);
  }
  close() {
    this.closed = true;
    this.hub.remove(this);
  }
}

describe('storefront cross-tab sync engine', () => {
  it('delivers updates to peer tabs, suppresses self echoes, and dedupes dual transport', () => {
    const hub = new FakeBroadcastHub();
    const storage = new MemoryStorage();
    const winA = new FakeEventTarget();
    const winB = new FakeEventTarget();
    let clock = 1000;

    const tabA = createCrossTabSync({
      tabId: 'tab-a',
      createChannel: () => hub.connect(),
      getStorage: () => storage,
      getWindow: () => winA,
      now: () => (clock += 10),
    });
    const tabB = createCrossTabSync({
      tabId: 'tab-b',
      createChannel: () => hub.connect(),
      getStorage: () => storage,
      getWindow: () => winB,
      now: () => (clock += 10),
    });

    const receivedA = vi.fn();
    const receivedB = vi.fn();
    tabA.subscribe(receivedA);
    tabB.subscribe(receivedB);

    const envelope = tabA.publish({
      type: 'CART_UPDATED',
      context: '11111111-1111-4111-8111-111111111111',
      revision: 3,
    });
    expect(envelope).not.toBeNull();
    expect(receivedA).not.toHaveBeenCalled();
    expect(receivedB).toHaveBeenCalledTimes(1);

    // Simulate duplicate storage fallback delivery of the exact same envelope.
    winB.dispatch('storage', {
      key: CROSS_TAB_FALLBACK_KEY,
      newValue: JSON.stringify(envelope),
    });
    expect(receivedB).toHaveBeenCalledTimes(1);

    // Simulate self-echo coming back into tabA.
    tabA.receiveForTest(envelope);
    expect(receivedA).not.toHaveBeenCalled();

    tabA.dispose();
    tabB.dispose();
  });

  it('blocks re-broadcasting inside an incoming subscriber callback (zero echo loops)', () => {
    const hub = new FakeBroadcastHub();
    const storage = new MemoryStorage();
    const winA = new FakeEventTarget();
    const winB = new FakeEventTarget();

    const tabA = createCrossTabSync({
      tabId: 'tab-a',
      createChannel: () => hub.connect(),
      getStorage: () => storage,
      getWindow: () => winA,
    });
    const tabB = createCrossTabSync({
      tabId: 'tab-b',
      createChannel: () => hub.connect(),
      getStorage: () => storage,
      getWindow: () => winB,
    });

    const receivedA = vi.fn();
    tabA.subscribe(receivedA);
    tabB.subscribe(() => {
      expect(tabB.isReceiving()).toBe(true);
      const echoed = tabB.publish({ type: 'WISHLIST_UPDATED', mode: 'account', version: 2 });
      expect(echoed).toBeNull();
    });

    tabA.publish({ type: 'WISHLIST_UPDATED', mode: 'account', version: 2 });
    expect(receivedA).not.toHaveBeenCalled();

    tabA.dispose();
    tabB.dispose();
  });

  it('works cleanly via storage fallback when BroadcastChannel is unavailable', () => {
    const storage = new MemoryStorage();
    const winA = new FakeEventTarget();
    const winB = new FakeEventTarget();

    const tabA = createCrossTabSync({
      tabId: 'tab-a',
      createChannel: () => null,
      getStorage: () => storage,
      getWindow: () => winA,
    });
    const tabB = createCrossTabSync({
      tabId: 'tab-b',
      createChannel: () => null,
      getStorage: () => storage,
      getWindow: () => winB,
    });

    const receivedB = vi.fn();
    tabB.subscribe(receivedB);

    const envelope = tabA.publish({ type: 'SESSION_SIGNED_OUT' });
    expect(envelope).not.toBeNull();

    winB.dispatch('storage', {
      key: CROSS_TAB_FALLBACK_KEY,
      newValue: storage.getItem(CROSS_TAB_FALLBACK_KEY),
    });
    expect(receivedB).toHaveBeenCalledTimes(1);
    expect(receivedB.mock.calls[0]?.[0]).toEqual({ type: 'SESSION_SIGNED_OUT' });

    tabA.dispose();
    tabB.dispose();
  });

  it('rejects unknown schema versions, invalid UUIDs, and unknown event types', () => {
    expect(
      isValidCrossTabEnvelope({
        version: 999,
        tabId: 'tab-x',
        seq: 1,
        nonce: 'abc',
        timestamp: 123,
        payload: { type: 'SESSION_SIGNED_OUT' },
      }),
    ).toBe(false);

    expect(
      isValidCrossTabEnvelope({
        version: CROSS_TAB_SCHEMA_VERSION,
        tabId: 'tab-x',
        seq: 1,
        nonce: 'abc',
        timestamp: 123,
        payload: { type: 'CART_UPDATED', context: 'not-a-uuid', revision: 1 },
      }),
    ).toBe(false);

    expect(
      isValidCrossTabEnvelope({
        version: CROSS_TAB_SCHEMA_VERSION,
        tabId: 'tab-x',
        seq: 1,
        nonce: 'abc',
        timestamp: 123,
        payload: { type: 'RAW_TOKEN_LEAK', token: 'secret' },
      }),
    ).toBe(false);
  });

  it('tracks revision ledger stamps for suspended mobile tab wake-up checks', () => {
    const storage = new MemoryStorage();
    const winA = new FakeEventTarget();
    const winB = new FakeEventTarget();
    let clock = 5000;

    const tabA = createCrossTabSync({
      tabId: 'tab-a',
      createChannel: () => null,
      getStorage: () => storage,
      getWindow: () => winA,
      now: () => (clock += 50),
    });
    const tabB = createCrossTabSync({
      tabId: 'tab-b',
      createChannel: () => null,
      getStorage: () => storage,
      getWindow: () => winB,
      now: () => (clock += 50),
    });

    tabB.subscribe(() => undefined);
    expect(tabB.hasRemoteRevision('wishlist')).toBe(false);

    // Tab A updates wishlist while Tab B is frozen in background (no event dispatched).
    tabA.publish({ type: 'WISHLIST_UPDATED', mode: 'guest', count: 4 });
    expect(storage.getItem(CROSS_TAB_REVISIONS_KEY)).not.toBeNull();

    expect(tabB.hasRemoteRevision('wishlist')).toBe(true);
    expect(tabB.hasRemoteRevision('cart')).toBe(false);

    tabB.acknowledgeRevision('wishlist');
    expect(tabB.hasRemoteRevision('wishlist')).toBe(false);

    // Never registers legacy `unload` listener that breaks bfcache.
    expect(winB.listeners.has('unload')).toBe(false);

    tabA.dispose();
    tabB.dispose();
  });
});
