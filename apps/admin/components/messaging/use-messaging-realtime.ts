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
  'messaging.follow_up.created.v1',
  'messaging.follow_up.due.v1',
  'messaging.follow_up.status_changed.v1',
  'messaging.follow_up.updated.v1',
  'messaging.inbox.invalidated.v1',
  'messaging.message.created.v1',
  'messaging.message.delivery_changed.v1',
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

export function useMessagingRealtime(
  organizationId: string,
  onEvent: (event: MessagingEvent) => void,
  onReplayReset: () => void,
  onTyping?: (event: MessagingTypingEvent) => void,
) {
  const [state, setState] = useState<ConnectionState>('connecting');
  const callbackRef = useRef(onEvent);
  const replayResetRef = useRef(onReplayReset);
  const typingRef = useRef(onTyping);
  callbackRef.current = onEvent;
  replayResetRef.current = onReplayReset;
  typingRef.current = onTyping;

  useEffect(() => {
    if (!organizationId) return;
    const tabId = crypto.randomUUID();
    const cursorKey = `maevelle:messaging:cursor:${organizationId}`;
    const leaseKey = `maevelle:messaging:leader:${organizationId}`;
    const channel =
      typeof BroadcastChannel === 'undefined'
        ? undefined
        : new BroadcastChannel(`maevelle:messaging:${organizationId}`);
    let source: EventSource | undefined;
    let leaseTimer: ReturnType<typeof setInterval> | undefined;
    let consecutiveErrors = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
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
        /* Messaging remains available with storage disabled. */
      }
    };
    const readLease = () => {
      try {
        return JSON.parse(read(leaseKey) ?? 'null') as { tabId: string; expiresAt: number } | null;
      } catch {
        return null;
      }
    };

    const dispatch = (event: MessagingEvent, broadcast: boolean) => {
      write(cursorKey, event.cursor);
      callbackRef.current(event);
      if (broadcast) channel?.postMessage({ type: 'event', event });
    };

    const closeSource = () => {
      source?.close();
      source = undefined;
      if (leaseTimer) clearInterval(leaseTimer);
      leaseTimer = undefined;
      if (readLease()?.tabId === tabId) write(leaseKey, null);
    };

    const writeLease = () => {
      write(leaseKey, JSON.stringify({ tabId, expiresAt: Date.now() + 18_000 }));
    };

    const openSource = () => {
      if (source || document.visibilityState === 'hidden') return;
      if (channel) {
        writeLease();
        leaseTimer = setInterval(writeLease, 6_000);
      }
      const cursor = read(cursorKey);
      source = new EventSource(
        `/api/admin/messaging/events${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
        { withCredentials: true },
      );
      setState('connecting');
      source.onopen = () => {
        consecutiveErrors = 0;
        setState('connected');
        channel?.postMessage({ type: 'state', state: 'connected' });
      };
      source.onerror = () => {
        consecutiveErrors += 1;
        setState(navigator.onLine ? 'reconnecting' : 'offline');
        channel?.postMessage({
          type: 'state',
          state: navigator.onLine ? 'reconnecting' : 'offline',
        });
        const streamClosed = source?.readyState === EventSource.CLOSED;
        if (streamClosed || (consecutiveErrors >= 3 && read(cursorKey))) {
          if (read(cursorKey)) {
            write(cursorKey, null);
            replayResetRef.current();
          }
          closeSource();
          if (reconnectTimer) clearTimeout(reconnectTimer);
          reconnectTimer = setTimeout(elect, Math.min(750 * consecutiveErrors, 7000));
        }
      };
      for (const type of eventTypes) {
        source.addEventListener(type, (raw) => {
          try {
            dispatch(JSON.parse((raw as MessageEvent<string>).data) as MessagingEvent, true);
          } catch {
            // A malformed event is ignored; the next canonical refresh remains authoritative.
          }
        });
      }
      source.addEventListener('messaging.typing.v1', (raw) => {
        try {
          typingRef.current?.(JSON.parse((raw as MessageEvent<string>).data) as MessagingTypingEvent);
        } catch {
          // Ignore malformed typing pulses.
        }
      });
    };

    const elect = () => {
      const current = readLease();
      if (!channel || !current || current.expiresAt < Date.now() || current.tabId === tabId)
        openSource();
      else {
        closeSource();
        setState(navigator.onLine ? 'connected' : 'offline');
      }
    };

    if (channel)
      channel.onmessage = (message: MessageEvent) => {
        const value = message.data as
          { type: 'event'; event: MessagingEvent } | { type: 'state'; state: ConnectionState };
        if (value.type === 'event') dispatch(value.event, false);
        if (value.type === 'state' && !source) setState(value.state);
      };
    const online = () => {
      setState('reconnecting');
      elect();
    };
    const offline = () => setState('offline');
    const visibility = () => {
      if (document.visibilityState === 'hidden') closeSource();
      else elect();
    };
    window.addEventListener('online', online);
    window.addEventListener('offline', offline);
    document.addEventListener('visibilitychange', visibility);
    elect();
    const electionTimer = setInterval(elect, 7_000);

    return () => {
      closeSource();
      clearInterval(electionTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      channel?.close();
      window.removeEventListener('online', online);
      window.removeEventListener('offline', offline);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [organizationId]);

  return state;
}
