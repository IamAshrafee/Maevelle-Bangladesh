'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import * as React from 'react';
import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import type {
  ConversationDetail,
  ConversationPriority,
  ConversationStatus,
  ConversationSummary,
  InboxCounts,
  MessageView,
  MessagingEvent,
} from '@maevelle/contracts/messaging';

import { useAdminContext } from '@/components/admin-capabilities';
import { toast } from '@/components/ui/toast';
import { ApiRequestError } from '@/lib/api';
import {
  playAdminMessageChime,
  readAdminSoundEnabled,
  showAdminMessageNotification,
} from './admin-notifications';
import * as api from './api';
import * as facebookApi from './facebook/facebook-api';
import type { InboxFilters, PendingMessage } from './types';
import { adminSendJournalKey, canQueueAdminSend, persistAdminSends, readAdminSends } from './send-journal';
import { useMessagingRealtime, type MessagingTypingEvent } from './use-messaging-realtime';
import {
  isConversationOperationCurrent,
  latestReadSequence,
  loadInboxWindow,
  type ConversationOperationToken,
} from './client-state';

const initialFilters: InboxFilters = { scope: 'mine', sort: 'newest' };

interface MessagingContextValue {
  readonly capabilities: readonly string[];
  readonly filters: InboxFilters;
  readonly setFilters: (filters: InboxFilters) => void;
  readonly counts: InboxCounts | null;
  readonly conversations: readonly ConversationSummary[];
  readonly inboxState: 'loading' | 'ready' | 'error';
  readonly inboxError: string;
  readonly hasMoreConversations: boolean;
  readonly selectedConversationId: string | null;
  readonly conversation: ConversationDetail | null;
  readonly messages: readonly MessageView[];
  readonly pendingMessages: readonly PendingMessage[];
  readonly conversationState: 'idle' | 'loading' | 'ready' | 'error';
  readonly conversationError: string;
  readonly hasOlderMessages: boolean;
  readonly realtimeState: 'connecting' | 'connected' | 'reconnecting' | 'offline';
  readonly contactTyping: boolean;
  readonly selectConversation: (conversationId: string | null) => void;
  readonly loadMoreConversations: () => Promise<void>;
  readonly loadOlderMessages: () => Promise<void>;
  readonly refreshInbox: () => Promise<void>;
  readonly refreshConversation: () => Promise<void>;
  readonly send: (
    text: string,
    attachmentIds?: readonly string[],
    productCard?: { productId: string; variantId?: string | null },
    replyToMessageId?: string | null,
  ) => Promise<boolean>;
  readonly retryPending: (key: string) => Promise<boolean>;
  readonly removePending: (key: string) => void;
  readonly claim: () => Promise<void>;
  readonly assign: (membershipId: string | null, reason?: string) => Promise<void>;
  readonly setStatus: (status: ConversationStatus, reason?: string) => Promise<void>;
  readonly setPriority: (priority: ConversationPriority, isStarred?: boolean) => Promise<void>;
  readonly replaceConversation: (conversation: ConversationDetail) => void;
  readonly markAsRead: (sequence: string) => Promise<void>;
  readonly ensureMessageLoaded: (messageId: string) => Promise<boolean>;
}

const MessagingContext = createContext<MessagingContextValue | null>(null);

function mergeMessages(
  current: readonly MessageView[],
  incoming: readonly MessageView[],
): readonly MessageView[] {
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((left, right) => {
    const difference = BigInt(left.sequence) - BigInt(right.sequence);
    return difference < 0n ? -1 : difference > 0n ? 1 : 0;
  });
}

function friendlyError(error: unknown, fallback: string) {
  if (error instanceof ApiRequestError) {
    if (error.status === 401) return 'Your session expired. Sign in again to continue.';
    if (error.status === 403) return 'Your messaging permissions changed. Refresh your access.';
    if (['STALE_VERSION', 'ASSIGNMENT_CONFLICT'].includes(error.code))
      return 'Another agent changed this conversation. The latest state has been loaded.';
    if (error.status === 429) return 'Messaging is temporarily rate limited. Try again shortly.';
    return error.message;
  }
  return error instanceof Error ? error.message : fallback;
}

export function MessagingProvider({ children }: { children: ReactNode }) {
  const context = useAdminContext();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [filters, setFiltersState] = useState<InboxFilters>(initialFilters);
  const inboxScope = useMemo(
    () => ({ organizationId: context.organizationId, filters }),
    [context.organizationId, filters],
  );
  const currentInboxScope = useRef(inboxScope);
  currentInboxScope.current = inboxScope;
  const inboxRequest = useRef(0);
  const inboxWindow = useRef({ scope: inboxScope, size: api.inboxPageSize });
  const refreshingInbox = useRef<number | null>(null);
  const pagingInbox = useRef(false);
  const olderHistoryLoaded = useRef(false);
  const [counts, setCounts] = useState<InboxCounts | null>(null);
  const [conversations, setConversations] = useState<readonly ConversationSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [inboxState, setInboxState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [inboxError, setInboxError] = useState('');
  const selectedConversationId = searchParams.get('conversation');
  const [conversation, setConversation] = useState<ConversationDetail | null>(null);
  const [messages, setMessages] = useState<readonly MessageView[]>([]);
  const [messageCursor, setMessageCursor] = useState<string | null>(null);
  const journalKey = adminSendJournalKey(context.organizationId, context.membershipId);
  const [pendingJournal, setPendingJournal] = useState<{ key: string; items: readonly PendingMessage[] }>({ key: '', items: [] });
  const journal = useRef(pendingJournal);
  const activeJournalKey = useRef(journalKey);
  activeJournalKey.current = journalKey;
  const sendsInFlight = useRef(new Set<string>());
  const pendingMessages = useMemo(() => pendingJournal.key === journalKey
    ? pendingJournal.items.filter((item) => item.conversationId === selectedConversationId)
    : [], [journalKey, pendingJournal, selectedConversationId]);

  const updateJournal = useCallback((key: string, update: (current: readonly PendingMessage[]) => readonly PendingMessage[]) => {
    const current = journal.current.key === key ? journal.current.items : readAdminSends(key);
    const items = update(current);
    const persistent = persistAdminSends(key, items);
    if (activeJournalKey.current === key) {
      journal.current = { key, items };
      setPendingJournal(journal.current);
    }
    return persistent;
  }, []);

  useEffect(() => {
    const items = readAdminSends(journalKey);
    journal.current = { key: journalKey, items };
    setPendingJournal(journal.current);
    persistAdminSends(journalKey, items);
  }, [journalKey]);

  useEffect(() => {
    const accepted = new Set(messages.filter((message) => message.conversationId === selectedConversationId && message.direction === 'OUTBOUND')
      .map((message) => message.clientMessageId));
    if (pendingMessages.some((item) => accepted.has(item.clientMessageId))) {
      updateJournal(journalKey, (items) => items.filter((item) =>
        item.conversationId !== selectedConversationId || !accepted.has(item.clientMessageId)));
    }
  }, [journalKey, messages, pendingMessages, selectedConversationId, updateJournal]);
  const [conversationState, setConversationState] = useState<
    'idle' | 'loading' | 'ready' | 'error'
  >('idle');
  const [conversationError, setConversationError] = useState('');
  const conversationCacheRef = useRef(
    new Map<
      string,
      {
        detail: ConversationDetail;
        messages: readonly MessageView[];
        nextCursor: string | null;
      }
    >(),
  );
  const saveConversationCache = useCallback(
    (
      orgId: string,
      id: string,
      entry: {
        detail: ConversationDetail;
        messages: readonly MessageView[];
        nextCursor: string | null;
      },
    ) => {
      const cache = conversationCacheRef.current;
      const cacheKey = `${orgId}:${id}`;
      cache.delete(cacheKey);
      cache.set(cacheKey, entry);
      if (cache.size > 25) {
        const oldest = cache.keys().next().value;
        if (oldest) cache.delete(oldest);
      }
    },
    [],
  );
  const [typingConversationId, setTypingConversationId] = useState<string | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const baseTitleRef = useRef<string | null>(null);
  const lastMarkedSequenceRef = useRef<string | null>(null);
  const lastMetaSeenSequenceRef = useRef<string | null>(null);
  const markReadInFlightRef = useRef(new Set<string>());
  const selectedConversationRef = useRef<string | null>(selectedConversationId);
  const selectionGenerationRef = useRef(0);
  const selectedOrganizationRef = useRef(context.organizationId);
  if (
    selectedConversationRef.current !== selectedConversationId ||
    selectedOrganizationRef.current !== context.organizationId
  ) {
    selectedOrganizationRef.current = context.organizationId;
    selectedConversationRef.current = selectedConversationId;
    selectionGenerationRef.current += 1;
  }

  const operationFor = useCallback(
    (conversationId: string): ConversationOperationToken => ({
      conversationId,
      generation: selectionGenerationRef.current,
    }),
    [],
  );
  const operationIsCurrent = useCallback(
    (operation: ConversationOperationToken) =>
      isConversationOperationCurrent(
        operation,
        selectedConversationRef.current,
        selectionGenerationRef.current,
      ),
    [],
  );

  const setFilters = useCallback((value: InboxFilters) => {
    if (value === currentInboxScope.current.filters) return;
    inboxRequest.current += 1;
    setFiltersState(value);
    setConversations([]);
    setNextCursor(null);
    setInboxState('loading');
  }, []);

  const refreshInbox = useCallback(
    async (signal?: AbortSignal) => {
      if (currentInboxScope.current !== inboxScope) return;
      const request = ++inboxRequest.current;
      refreshingInbox.current = request;
      const isCurrent = () =>
        !signal?.aborted &&
        request === inboxRequest.current &&
        currentInboxScope.current === inboxScope;
      if (signal) setInboxState('loading');
      try {
        const size = inboxWindow.current.scope === inboxScope
          ? inboxWindow.current.size
          : api.inboxPageSize;
        const [page, nextCounts] = await Promise.all([
          loadInboxWindow(
            size,
            (cursor, limit) => api.listConversations(inboxScope.filters, cursor, signal, limit),
            isCurrent,
          ),
          api.getInboxCounts(signal),
        ]);
        if (!isCurrent()) return;
        setConversations(page.data);
        setNextCursor(page.nextCursor);
        setCounts({ ...nextCounts, ...page.scopeCounts });
        setInboxError('');
        setInboxState('ready');
      } catch (error) {
        if (!isCurrent()) return;
        setInboxError(friendlyError(error, 'The inbox could not be loaded.'));
        setInboxState('error');
      } finally {
        if (refreshingInbox.current === request) refreshingInbox.current = null;
      }
    },
    [inboxScope],
  );
  const refreshCurrentInbox = useRef(refreshInbox);
  refreshCurrentInbox.current = refreshInbox;

  useEffect(() => {
    const controller = new AbortController();
    void refreshInbox(controller.signal);
    return () => controller.abort();
  }, [refreshInbox]);

  const refreshConversation = useCallback(async () => {
    if (!selectedConversationId) return;
    const operation = operationFor(selectedConversationId);
    const orgId = context.organizationId;
    try {
      const [detail, page] = await Promise.all([
        api.getConversation(selectedConversationId),
        api.listMessages(selectedConversationId),
      ]);
      if (!operationIsCurrent(operation)) return;
      setConversation(detail);
      setMessages((current) => {
        const merged = mergeMessages(current, page.data);
        saveConversationCache(orgId, selectedConversationId, {
          detail,
          messages: merged,
          nextCursor: olderHistoryLoaded.current
            ? (conversationCacheRef.current.get(`${orgId}:${selectedConversationId}`)?.nextCursor ??
              page.pagination.nextCursor)
            : page.pagination.nextCursor,
        });
        return merged;
      });
      if (!olderHistoryLoaded.current) setMessageCursor(page.pagination.nextCursor);
      setConversationError('');
      setConversationState('ready');
    } catch (error) {
      if (!operationIsCurrent(operation)) return;
      setConversationError(friendlyError(error, 'The conversation could not be loaded.'));
      setConversationState('error');
      if (error instanceof ApiRequestError && [403, 404].includes(error.status)) {
        conversationCacheRef.current.delete(`${orgId}:${selectedConversationId}`);
        setConversation(null);
        setMessages([]);
      }
    }
  }, [context.organizationId, operationFor, operationIsCurrent, saveConversationCache, selectedConversationId]);

  useEffect(() => {
    olderHistoryLoaded.current = false;
    lastMarkedSequenceRef.current = null;
    lastMetaSeenSequenceRef.current = null;
    markReadInFlightRef.current.clear();
    if (!selectedConversationId) {
      setConversation(null);
      setMessages([]);
      setMessageCursor(null);
      setConversationState('idle');
      return;
    }
    const orgId = context.organizationId;
    const cached = conversationCacheRef.current.get(`${orgId}:${selectedConversationId}`);
    if (cached) {
      // Render cached conversation immediately with zero skeleton flash, then revalidate silently.
      setConversation(cached.detail);
      setMessages(cached.messages);
      setMessageCursor(cached.nextCursor);
      setConversationError('');
      setConversationState('ready');
    } else {
      setConversation(null);
      setMessages([]);
      setMessageCursor(null);
      setConversationState('loading');
    }
    const controller = new AbortController();
    const operation = operationFor(selectedConversationId);
    void Promise.all([
      api.getConversation(selectedConversationId, controller.signal),
      api.listMessages(selectedConversationId, undefined, controller.signal),
    ])
      .then(([detail, page]) => {
        if (controller.signal.aborted || !operationIsCurrent(operation)) return;
        setConversation(detail);
        setMessages((current) => {
          const merged = cached ? mergeMessages(current, page.data) : mergeMessages(page.data, current);
          saveConversationCache(orgId, selectedConversationId, {
            detail,
            messages: merged,
            nextCursor: olderHistoryLoaded.current
              ? (conversationCacheRef.current.get(`${orgId}:${selectedConversationId}`)?.nextCursor ??
                page.pagination.nextCursor)
              : page.pagination.nextCursor,
          });
          return merged;
        });
        if (!olderHistoryLoaded.current) setMessageCursor(page.pagination.nextCursor);
        setConversationError('');
        setConversationState('ready');
      })
      .catch((error) => {
        if (controller.signal.aborted || !operationIsCurrent(operation)) return;
        if (!cached) {
          setConversationError(friendlyError(error, 'The conversation could not be loaded.'));
          setConversationState('error');
        }
      });
    return () => controller.abort();
  }, [context.organizationId, operationFor, operationIsCurrent, saveConversationCache, selectedConversationId]);

  useEffect(() => {
    conversationCacheRef.current.clear();
    setConversations([]);
    setConversation(null);
    setMessages([]);
  }, [context.organizationId]);

  const refreshSelectedConversation = useRef(false);
  const onRealtimeEvent = useCallback(
    (event: MessagingEvent, canNotify: boolean) => {
      if (
        canNotify &&
        event.type === 'messaging.message.created.v1' &&
        event.payload.direction === 'INBOUND' &&
        typeof document !== 'undefined'
      ) {
        const isBackground = document.visibilityState === 'hidden';
        const isDifferentThread =
          Boolean(event.conversationId) && event.conversationId !== selectedConversationRef.current;
        if (isBackground || isDifferentThread) {
          if (readAdminSoundEnabled()) playAdminMessageChime();
          if (isBackground) {
            const preview =
              typeof event.payload.preview === 'string' && event.payload.preview.trim()
                ? event.payload.preview.trim().slice(0, 120)
                : 'A customer sent a new message.';
            showAdminMessageNotification({
              title: 'New customer message',
              body: preview,
              tag: `maevelle-msg-${event.conversationId ?? event.eventId}`,
              onClick: () => {
                if (event.conversationId) {
                  const params = new URLSearchParams(window.location.search);
                  params.set('conversation', event.conversationId);
                  router.replace(`/messaging?${params.toString()}`, { scroll: false });
                }
              },
            });
          }
        }
      }
      if (!event.conversationId || event.conversationId === selectedConversationId)
        refreshSelectedConversation.current = true;
      if (refreshTimer.current) return;
      refreshTimer.current = setTimeout(() => {
        refreshTimer.current = null;
        const refreshSelected = refreshSelectedConversation.current;
        refreshSelectedConversation.current = false;
        void refreshCurrentInbox.current();
        if (refreshSelected) void refreshConversation();
      }, 180);
    },
    [refreshConversation, router, selectedConversationId],
  );

  // Browser tab-title nudge reflecting unread inbox conversations.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const unread = counts?.unread ?? 0;
    if (unread > 0) {
      if (baseTitleRef.current === null) {
        baseTitleRef.current = document.title.replace(/^\(\d+\+?\)\s*/, '');
      }
      document.title = `(${unread > 99 ? '99+' : unread}) ${baseTitleRef.current}`;
    } else if (baseTitleRef.current !== null) {
      document.title = baseTitleRef.current;
      baseTitleRef.current = null;
    }
  }, [counts?.unread]);
  const onReplayReset = useCallback(() => {
    void refreshInbox();
    void refreshConversation();
  }, [refreshConversation, refreshInbox]);
  const onTyping = useCallback((event: MessagingTypingEvent) => {
    if (event.sender !== 'CONTACT') return;
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    if (!event.active) {
      setTypingConversationId(null);
      return;
    }
    setTypingConversationId(event.conversationId);
    typingTimerRef.current = setTimeout(() => {
      setTypingConversationId(null);
      typingTimerRef.current = null;
    }, 4_500);
  }, []);
  const realtimeState = useMessagingRealtime(context.organizationId, context.membershipId, {
    onEvent: onRealtimeEvent,
    onRefresh: onReplayReset,
    onTyping,
  });

  useEffect(
    () => () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
      refreshTimer.current = null;
      refreshSelectedConversation.current = false;
    },
    [context.organizationId, selectedConversationId],
  );

  const selectConversation = useCallback(
    (conversationId: string | null) => {
      const params = new URLSearchParams(searchParams.toString());
      if (conversationId) params.set('conversation', conversationId);
      else params.delete('conversation');
      startTransition(() => router.replace(`/messaging?${params.toString()}`, { scroll: false }));
    },
    [router, searchParams],
  );

  const loadMoreConversations = useCallback(async () => {
    if (!nextCursor || pagingInbox.current || currentInboxScope.current !== inboxScope) return;
    pagingInbox.current = true;
    const request = inboxRequest.current;
    const previousWindow = inboxWindow.current;
    const size = previousWindow.scope === inboxScope ? previousWindow.size : api.inboxPageSize;
    inboxWindow.current = { scope: inboxScope, size: size + api.inboxPageSize };
    try {
      if (refreshingInbox.current !== null) {
        await refreshInbox();
        return;
      }
      const page = await api.listConversations(inboxScope.filters, nextCursor);
      if (request !== inboxRequest.current || currentInboxScope.current !== inboxScope) return;
      setConversations((current) => {
        const byId = new Map(current.map((item) => [item.id, item]));
        for (const item of page.data) byId.set(item.id, item);
        return [...byId.values()];
      });
      setNextCursor(page.pagination.nextCursor);
    } catch (error) {
      if (request !== inboxRequest.current || currentInboxScope.current !== inboxScope) return;
      inboxWindow.current = previousWindow;
      toast.add({
        title: 'Could not load more conversations',
        description: friendlyError(error, 'Try again.'),
        type: 'error',
      });
    } finally {
      pagingInbox.current = false;
    }
  }, [inboxScope, nextCursor, refreshInbox]);

  const loadOlderMessages = useCallback(async () => {
    if (!selectedConversationId || !messageCursor) return;
    const operation = operationFor(selectedConversationId);
    try {
      const page = await api.listMessages(selectedConversationId, messageCursor);
      if (!operationIsCurrent(operation)) return;
      olderHistoryLoaded.current = true;
      setMessages((current) => mergeMessages(page.data, current));
      setMessageCursor(page.pagination.nextCursor);
    } catch (error) {
      if (!operationIsCurrent(operation)) return;
      toast.add({
        title: 'Could not load older messages',
        description: friendlyError(error, 'Try again.'),
        type: 'error',
      });
    }
  }, [messageCursor, operationFor, operationIsCurrent, selectedConversationId]);

  const markAsRead = useCallback(
    async (sequence: string) => {
      if (!selectedConversationId) return;
      if (
        lastMarkedSequenceRef.current &&
        BigInt(sequence) <= BigInt(lastMarkedSequenceRef.current)
      ) {
        return;
      }
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }
      if (markReadInFlightRef.current.has(sequence)) return;
      const operation = operationFor(selectedConversationId);
      markReadInFlightRef.current.add(sequence);
      try {
        await api.markRead(selectedConversationId, sequence);
        if (operationIsCurrent(operation)) {
          lastMarkedSequenceRef.current = latestReadSequence(
            lastMarkedSequenceRef.current,
            sequence,
          );
          if (
            conversation?.id === selectedConversationId &&
            conversation.channel.kind === 'FACEBOOK' &&
            lastMetaSeenSequenceRef.current !== sequence
          ) {
            lastMetaSeenSequenceRef.current = sequence;
            void facebookApi.sendFacebookSenderAction(selectedConversationId, 'mark_seen').catch(() => undefined);
          }
        }
      } catch {
        // ignore transient mark-read network failure
      } finally {
        markReadInFlightRef.current.delete(sequence);
      }
    },
    [conversation?.channel.kind, conversation?.id, operationFor, operationIsCurrent, selectedConversationId],
  );

  const ensureMessageLoaded = useCallback(
    async (targetMessageId: string): Promise<boolean> => {
      if (!selectedConversationId) return false;
      if (messages.some((m) => m.id === targetMessageId)) return true;
      const operation = operationFor(selectedConversationId);
      let currentCursor = messageCursor;
      for (let i = 0; i < 3 && currentCursor; i++) {
        try {
          const page = await api.listMessages(selectedConversationId, currentCursor);
          if (!operationIsCurrent(operation)) return false;
          olderHistoryLoaded.current = true;
          setMessages((current) => mergeMessages(page.data, current));
          setMessageCursor(page.pagination.nextCursor);
          currentCursor = page.pagination.nextCursor;
          if (page.data.some((m) => m.id === targetMessageId)) {
            return true;
          }
        } catch {
          break;
        }
      }
      return false;
    },
    [messageCursor, messages, operationFor, operationIsCurrent, selectedConversationId],
  );

  const submitPending = useCallback(
    async (pending: PendingMessage) => {
      if (sendsInFlight.current.has(pending.key)) return true;
      sendsInFlight.current.add(pending.key);
      const operation = operationFor(pending.conversationId);
      const sending = { ...pending, state: 'SENDING' } satisfies PendingMessage;
      const persistent = updateJournal(journalKey, (items) => items.some((item) => item.key === pending.key)
        ? items.map((item) => item.key === pending.key ? sending : item)
        : [...items, sending]);
      try {
        const canonical = await api.sendMessage(pending.conversationId, {
          clientMessageId: pending.clientMessageId,
          idempotencyKey: pending.idempotencyKey,
          organizationId: context.organizationId,
          ...(pending.text ? { text: pending.text } : {}),
          ...(pending.productId ? { productId: pending.productId } : {}),
          ...(pending.variantId ? { variantId: pending.variantId } : {}),
          ...(pending.replyToMessageId ? { replyToMessageId: pending.replyToMessageId } : {}),
          attachmentIds: pending.attachmentIds,
        });
        updateJournal(journalKey, (items) => items.filter((item) => item.key !== pending.key));
        if (activeJournalKey.current === journalKey && operationIsCurrent(operation)) {
          setMessages((current) => mergeMessages(current, [canonical]));
          void refreshInbox();
        }
      } catch (error) {
        const definite = error instanceof ApiRequestError && error.status < 500 &&
          !['IDEMPOTENCY_IN_PROGRESS', 'RATE_LIMITED'].includes(error.code);
        const description = friendlyError(error, 'The send result is uncertain.');
        updateJournal(journalKey, (items) => items.map((item) => item.key === pending.key
          ? { ...item, state: definite ? 'REJECTED' : 'UNCERTAIN', error: persistent ? description : `${description} Browser storage is unavailable. Retry before reloading.` }
          : item));
      } finally {
        sendsInFlight.current.delete(pending.key);
      }
      return true;
    },
    [context.organizationId, journalKey, operationFor, operationIsCurrent, refreshInbox, updateJournal],
  );

  const send = useCallback(
    async (
      text: string,
      attachmentIds: readonly string[] = [],
      productCard?: { productId: string; variantId?: string | null },
      replyToMessageId?: string | null,
    ) => {
      if (!selectedConversationId || (!text.trim() && attachmentIds.length === 0 && !productCard)) return false;
      if (!canQueueAdminSend(journal.current.items)) {
        toast.add({ title: 'Pending replies are full', description: 'Retry or remove an earlier reply before sending a new one.', type: 'error' });
        return false;
      }
      const clientMessageId = crypto.randomUUID();
      return submitPending({
        key: clientMessageId,
        conversationId: selectedConversationId,
        clientMessageId,
        idempotencyKey: crypto.randomUUID(),
        text: text.trim(),
        attachmentIds,
        ...(productCard?.productId ? { productId: productCard.productId } : {}),
        ...(productCard?.variantId ? { variantId: productCard.variantId } : {}),
        ...(replyToMessageId ? { replyToMessageId } : {}),
        createdAt: new Date().toISOString(),
        state: 'SENDING',
      });
    },
    [selectedConversationId, submitPending],
  );

  const retryPending = useCallback(
    (key: string) => {
      const pending = pendingMessages.find((item) => item.key === key);
      return pending ? submitPending(pending) : Promise.resolve(false);
    },
    [pendingMessages, submitPending],
  );

  const removePending = useCallback((key: string) => {
    updateJournal(journalKey, (items) => items.filter((item) => item.key !== key));
  }, [journalKey, updateJournal]);

  const canonicalMutation = useCallback(
    async (conversationId: string, operation: () => Promise<ConversationDetail>, success: string) => {
      const token = operationFor(conversationId);
      try {
        const updated = await operation();
        if (operationIsCurrent(token)) setConversation(updated);
        void refreshCurrentInbox.current();
        toast.add({ title: success, type: 'success' });
      } catch (error) {
        if (error instanceof ApiRequestError && [409, 403, 404].includes(error.status)) {
          if (operationIsCurrent(token)) void refreshConversation();
          void refreshCurrentInbox.current();
        }
        toast.add({
          title: 'Conversation was not updated',
          description: friendlyError(error, 'Try again.'),
          type: 'error',
        });
      }
    },
    [operationFor, operationIsCurrent, refreshConversation],
  );

  const value = useMemo<MessagingContextValue>(
    () => ({
      capabilities: context.capabilities,
      filters,
      setFilters,
      counts,
      conversations,
      inboxState,
      inboxError,
      hasMoreConversations: Boolean(nextCursor),
      selectedConversationId,
      conversation,
      messages,
      pendingMessages,
      conversationState,
      conversationError,
      hasOlderMessages: Boolean(messageCursor),
      realtimeState,
      contactTyping: Boolean(selectedConversationId && typingConversationId === selectedConversationId),
      selectConversation,
      loadMoreConversations,
      loadOlderMessages,
      refreshInbox,
      refreshConversation,
      send,
      retryPending,
      removePending,
      claim: async () => {
        if (!conversation || conversation.id !== selectedConversationId || conversation.assignee)
          return;
        await canonicalMutation(
          conversation.id,
          () => api.claimConversation(conversation.id, conversation.version),
          'Conversation claimed',
        );
      },
      assign: async (membershipId, reason) => {
        if (!conversation) return;
        await canonicalMutation(
          conversation.id,
          () => api.assignConversation(conversation.id, conversation.version, membershipId, reason),
          membershipId ? 'Conversation assigned' : 'Conversation released',
        );
      },
      setStatus: async (status, reason) => {
        if (!conversation) return;
        await canonicalMutation(
          conversation.id,
          () => api.updateConversationStatus(conversation.id, conversation.version, status, reason),
          `Conversation marked ${status.toLowerCase()}`,
        );
      },
      setPriority: async (priority, isStarred) => {
        if (!conversation) return;
        await canonicalMutation(
          conversation.id,
          () =>
            api.updateConversationPriority(
              conversation.id,
              conversation.version,
              priority,
              isStarred,
            ),
          'Conversation priority updated',
        );
      },
      replaceConversation: setConversation,
      markAsRead,
      ensureMessageLoaded,
    }),
    [
      context.capabilities,
      filters,
      setFilters,
      counts,
      conversations,
      inboxState,
      inboxError,
      nextCursor,
      selectedConversationId,
      conversation,
      messages,
      pendingMessages,
      conversationState,
      conversationError,
      messageCursor,
      realtimeState,
      typingConversationId,
      selectConversation,
      loadMoreConversations,
      loadOlderMessages,
      refreshInbox,
      refreshConversation,
      send,
      retryPending,
      removePending,
      canonicalMutation,
      markAsRead,
      ensureMessageLoaded,
    ],
  );

  return <MessagingContext.Provider value={value}>{children}</MessagingContext.Provider>;
}

export function useMessaging() {
  const value = useContext(MessagingContext);
  if (!value) throw new Error('useMessaging must be used inside MessagingProvider.');
  return value;
}
