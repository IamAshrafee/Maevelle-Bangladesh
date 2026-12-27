import { afterEach, expect, it, vi } from 'vitest';

import { startMessagingRealtime } from '../components/messaging/use-messaging-realtime';

class Stream extends EventTarget {
  static readonly CLOSED = 2;
  static instances: Stream[] = [];
  readyState = 0;
  onopen?: () => void;
  onerror?: () => void;
  constructor(readonly url: string) {
    super();
    Stream.instances.push(this);
  }
  close() {
    this.readyState = Stream.CLOSED;
  }
  ready(cursor: string, liveAfter = cursor) {
    this.readyState = 1;
    this.onopen?.();
    this.dispatchEvent(
      new MessageEvent('messaging.stream.ready.v1', {
        lastEventId: cursor,
        data: JSON.stringify({ liveAfter }),
      }),
    );
  }
  event(cursor: string) {
    this.dispatchEvent(
      new MessageEvent('messaging.message.created.v1', { data: JSON.stringify({ cursor }) }),
    );
  }
}

function setup() {
  vi.useFakeTimers();
  Stream.instances = [];
  const memory = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => memory.set(key, value),
    removeItem: (key: string) => memory.delete(key),
  };
  const doc = Object.assign(new EventTarget(), { visibilityState: 'hidden' });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { localStorage }));
  vi.stubGlobal('document', doc);
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('EventSource', Stream);
  vi.stubGlobal('BroadcastChannel', undefined);
  return {
    doc,
    localStorage,
    handlers: { onEvent: vi.fn(), onRefresh: vi.fn(), onState: vi.fn() },
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('keeps a background connection, suppresses historical alerts, and refreshes after reconnect and visibility changes', () => {
  const { doc, handlers, localStorage } = setup();
  localStorage.setItem('maevelle:messaging:v2:org:member:cursor', '5');
  const stop = startMessagingRealtime('org', 'member', handlers);
  try {
    const stream = Stream.instances[0]!;
    expect(stream.url).toContain('organizationId=org&cursor=5');
    stream.ready('5', '7');
    stream.event('6');
    stream.event('8');
    stream.event('8');
    expect(handlers.onEvent.mock.calls).toEqual([
      [{ cursor: '6' }, false],
      [{ cursor: '8' }, true],
    ]);
    expect(handlers.onRefresh).toHaveBeenCalledTimes(1);
    stream.onerror?.();
    expect(handlers.onState).toHaveBeenLastCalledWith('reconnecting');
    stream.ready('8');
    expect(handlers.onRefresh).toHaveBeenCalledTimes(2);
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(handlers.onRefresh).toHaveBeenCalledTimes(3);
    expect(Stream.instances).toHaveLength(1);
  } finally {
    stop();
  }
});

it('recovers terminal cursors and replaces a connection that stops delivering heartbeats', () => {
  const { handlers, localStorage } = setup();
  localStorage.setItem('maevelle:messaging:v2:org:member:cursor', '5');
  const stop = startMessagingRealtime('org', 'member', handlers);
  try {
    const first = Stream.instances[0]!;
    first.close();
    first.onerror?.();
    expect(handlers.onRefresh).toHaveBeenCalled();
    vi.advanceTimersByTime(750);
    const second = Stream.instances[1]!;
    expect(second.url).not.toContain('cursor=');
    second.ready('20');
    vi.advanceTimersByTime(48_000);
    expect(second.readyState).toBe(Stream.CLOSED);
    expect(Stream.instances[2]?.url).toContain('cursor=20');
  } finally {
    stop();
  }
});

it('reports the elected tab’s actual connection state in a follower', () => {
  const { handlers, localStorage } = setup();
  vi.stubGlobal(
    'BroadcastChannel',
    class {
      postMessage() {}
      close() {}
    },
  );
  const key = 'maevelle:messaging:v2:org:member:leader';
  const lease = (state: string) =>
    localStorage.setItem(
      key,
      JSON.stringify({ tabId: 'another-tab', state, expiresAt: Date.now() + 18_000 }),
    );
  lease('reconnecting');
  const stop = startMessagingRealtime('org', 'member', handlers);
  try {
    expect(handlers.onState).toHaveBeenLastCalledWith('reconnecting');
    expect(handlers.onRefresh).not.toHaveBeenCalled();
    expect(Stream.instances).toHaveLength(0);
    lease('connected');
    vi.advanceTimersByTime(6_000);
    expect(handlers.onState).toHaveBeenLastCalledWith('connected');
    expect(handlers.onRefresh).toHaveBeenCalledOnce();
  } finally {
    stop();
  }
});
