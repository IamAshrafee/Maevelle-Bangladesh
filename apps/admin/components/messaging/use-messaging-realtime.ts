'use client';

import { useEffect, useRef, useState } from 'react';

import type { MessagingEvent } from '@maevelle/contracts/messaging';

const eventTypes = [
  'messaging.conversation.assigned.v1',
  'messaging.conversation.created.v1',
  'messaging.conversation.priority_changed.v1',
  'messaging.conversation.status_changed.v1',
  'messaging.conversation.tags_changed.v1',
  'messaging.conversation.unassigned.v1',
  'messaging.conversation.updated.v1',
  'messaging.follow_up.created.v1',
  'messaging.follow_up.due.v1',
  'messaging.follow_up.status_changed.v1',
  'messaging.follow_up.updated.v1',
  'messaging.inbox.invalidated.v1',
  'messaging.message.created.v1',
  'messaging.message.delivery_changed.v1',
  'messaging.message.updated.v1',
  'messaging.note.created.v1',
  'messaging.note.deleted.v1',
  'messaging.note.updated.v1',
  'messaging.read_cursor.advanced.v1',
  'messaging.saved_reply.changed.v1',
  'messaging.channel.settings_changed.v1',
] as const;

type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'offline';

export interface MessagingTypingEvent {
  readonly conversationId: string;
  readonly sender: 'STAFF' | 'CONTACT';
  readonly name: string | null;
  readonly active: boolean;
  readonly expiresAt: string;
}

interface RealtimeHandlers {
  onEvent(event: MessagingEvent, canNotify: boolean): void;
  onRefresh(): void;
  onState(state: ConnectionState): void;
  onTyping?(event: MessagingTypingEvent): void;
}

type Lease = { tabId: string; state: ConnectionState; expiresAt: number };

export function startMessagingRealtime(
  organizationId: string,
  membershipId: string,
  handlers: RealtimeHandlers,
) {
  const tabId = crypto.randomUUID();
  const scope = `maevelle:messaging:v2:${organizationId}:${membershipId}`;
  const cursorKey = `${scope}:cursor`;
  const leaseKey = `${scope}:leader`;
  let channel: BroadcastChannel | undefined;
  try {
    if (typeof BroadcastChannel !== 'undefined') channel = new BroadcastChannel(scope);
  } catch {
    // Each tab can connect directly when browser coordination is unavailable.
  }

  const read = (key: string) => {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  const write = (key: string, value: string | null) => {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
    } catch {
      /* The in-memory cursor still works in the current tab. */
    }
  };
  const readLease = (): Lease | null => {
    try {
      return JSON.parse(read(leaseKey) ?? 'null') as Lease | null;
    } catch {
      return null;
    }
  };

  const savedCursor = read(cursorKey);
  let cursor = savedCursor && /^\d{1,19}$/.test(savedCursor) ? savedCursor : null;
  let alertAfter: string | null = null;
  let source: EventSource | undefined;
  let state: ConnectionState = 'connecting';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  let lastActivity = 0;

  function report(next: ConnectionState) {
    if (state === next) return;
    state = next;
    handlers.onState(next);
    if (next === 'connected') handlers.onRefresh();
  }

  function publishLease() {
    if (!channel) return;
    write(leaseKey, JSON.stringify({ tabId, state, expiresAt: Date.now() + 18_000 }));
    channel.postMessage({ type: 'state', tabId, state });
  }

  function advance(next: string): boolean {
    if (!/^\d{1,19}$/.test(next) || (cursor && BigInt(next) <= BigInt(cursor))) return false;
    cursor = next;
    const stored = read(cursorKey);
    if (!stored || !/^\d{1,19}$/.test(stored) || BigInt(next) > BigInt(stored))
      write(cursorKey, cursor);
    return true;
  }

  function deliver(event: MessagingEvent, leader: boolean) {
    if (!advance(event.cursor)) return;
    const elected = !channel || (readLease()?.tabId ?? tabId) === tabId;
    handlers.onEvent(
      event,
      leader && elected && alertAfter !== null && BigInt(event.cursor) > BigInt(alertAfter),
    );
    if (leader) channel?.postMessage({ type: 'event', event });
  }

  function closeSource() {
    source?.close();
    source = undefined;
  }

  function openSource() {
    const query = new URLSearchParams({ organizationId });
    if (cursor) query.set('cursor', cursor);
    const stream = new EventSource(`/api/admin/messaging/events?${query}`, {
      withCredentials: true,
    });
    source = stream;
    lastActivity = Date.now();
    publishLease();
    stream.onopen = () => {
      if (source !== stream) return;
      lastActivity = Date.now();
      failures = 0;
      report('connected');
      publishLease();
    };
    stream.onerror = () => {
      if (source !== stream) return;
      report(navigator.onLine ? 'reconnecting' : 'offline');
      publishLease();
      // EventSource retries a lost connection with Last-Event-ID. A terminal response
      // (including an expired cursor) needs a new instance and a canonical refresh.
      if (stream.readyState !== EventSource.CLOSED) return;
      closeSource();
      if (cursor) {
        cursor = null;
        alertAfter = null;
        write(cursorKey, null);
        channel?.postMessage({ type: 'reset' });
        handlers.onRefresh();
      }
      failures += 1;
      timer = setTimeout(
        () => {
          timer = undefined;
          elect();
        },
        Math.min(750 * 2 ** Math.min(failures - 1, 4), 10_000),
      );
    };
    stream.addEventListener('messaging.stream.ready.v1', (raw) => {
      if (source !== stream) return;
      lastActivity = Date.now();
      const { data, lastEventId: initial } = raw as MessageEvent<string>;
      if (alertAfter === null) {
        try {
          const boundary = (JSON.parse(data) as { liveAfter?: string }).liveAfter;
          if (boundary && /^\d{1,19}$/.test(boundary)) alertAfter = boundary;
        } catch {
          /* A malformed boundary cannot trigger notifications. */
        }
      }
      if (advance(initial)) channel?.postMessage({ type: 'cursor', cursor: initial });
    });
    stream.addEventListener('messaging.stream.heartbeat.v1', () => {
      if (source !== stream) return;
      lastActivity = Date.now();
      elect();
    });
    for (const type of eventTypes) {
      stream.addEventListener(type, (raw) => {
        if (source !== stream) return;
        try {
          deliver(JSON.parse((raw as MessageEvent<string>).data) as MessagingEvent, true);
        } catch {
          /* Ignore malformed events. */
        }
      });
    }
    stream.addEventListener('messaging.typing.v1', (raw) => {
      if (source !== stream) return;
      try {
        const event = JSON.parse((raw as MessageEvent<string>).data) as MessagingTypingEvent;
        handlers.onTyping?.(event);
        channel?.postMessage({ type: 'typing', event });
      } catch {
        /* Typing signals expire without a replay. */
      }
    });
  }

  function elect() {
    if (!navigator.onLine) {
      closeSource();
      report('offline');
      if (readLease()?.tabId === tabId) write(leaseKey, null);
      return;
    }
    const lease = channel ? readLease() : null;
    if (lease && lease.tabId !== tabId && lease.expiresAt > Date.now()) {
      closeSource();
      report(lease.state === 'offline' ? 'reconnecting' : lease.state);
      return;
    }
    if (source && state === 'connected' && Date.now() - lastActivity > 45_000) {
      closeSource();
      report('reconnecting');
    }
    if (source || timer) {
      publishLease();
      return;
    }
    // The old leader may have advanced the shared cursor before closing.
    const sharedCursor = read(cursorKey);
    if (sharedCursor) advance(sharedCursor);
    report('reconnecting');
    openSource();
  }

  if (channel)
    channel.onmessage = ({ data }) => {
      if (!data || typeof data !== 'object') return;
      if (data.type === 'event') deliver(data.event as MessagingEvent, false);
      if (data.type === 'typing' && !source)
        handlers.onTyping?.(data.event as MessagingTypingEvent);
      if (data.type === 'cursor' && !source) advance(data.cursor as string);
      if (data.type === 'reset' && !source) {
        cursor = null;
        handlers.onRefresh();
      }
      if (
        data.type === 'state' &&
        !source &&
        readLease()?.tabId === data.tabId &&
        navigator.onLine
      ) {
        report(data.state as ConnectionState);
      }
    };
  const onVisibility = () => {
    if (document.visibilityState !== 'visible') return;
    elect();
    handlers.onRefresh();
  };
  const onOnline = () => {
    elect();
    handlers.onRefresh();
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === leaseKey) elect();
  };

  // Keep the elected stream alive in background tabs so it can deliver notifications.
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', elect);
  window.addEventListener('storage', onStorage);
  document.addEventListener('visibilitychange', onVisibility);
  elect();
  const electionTimer = setInterval(elect, 6_000);
  const fallbackTimer = setInterval(() => {
    if (state !== 'connected' && navigator.onLine) handlers.onRefresh();
  }, 20_000);
  return () => {
    closeSource();
    clearInterval(electionTimer);
    clearInterval(fallbackTimer);
    if (timer) clearTimeout(timer);
    if (readLease()?.tabId === tabId) write(leaseKey, null);
    channel?.close();
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', elect);
    window.removeEventListener('storage', onStorage);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

export function useMessagingRealtime(
  organizationId: string,
  membershipId: string,
  handlers: Omit<RealtimeHandlers, 'onState'>,
) {
  const [state, setState] = useState<ConnectionState>('connecting');
  const current = useRef(handlers);
  current.current = handlers;

  useEffect(() => {
    if (!organizationId || !membershipId) return;
    return startMessagingRealtime(organizationId, membershipId, {
      onEvent: (event, canNotify) => current.current.onEvent(event, canNotify),
      onRefresh: () => current.current.onRefresh(),
      onState: setState,
      onTyping: (event) => current.current.onTyping?.(event),
    });
  }, [organizationId, membershipId]);

  return state;
}
