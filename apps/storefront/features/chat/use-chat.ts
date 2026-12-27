'use client';

import type {
  ChatOrderSummaryItem,
  ChatProductCardPayload,
  ConversationFeedbackRating,
  MessageView,
  StorefrontChatBootstrap,
  StorefrontChatConfig,
  StorefrontConversationListItem,
  StorefrontConversationView,
} from '@maevelle/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';

import { resolveShopperPartition } from '@/lib/auth/shopper-session';
import { ChatApiError, chatApi, streamChatEvents } from './api';
import { loadMessageCatchup, mergeCanonicalMessages, messageItems } from './model';
import { useChatSend } from './use-chat-send';
import type {
  AttachmentDraft,
  ChatPageContext,
  ComposerSubmitOutcome,
  ContactDetails,
  PendingMessage,
} from './types';

type Phase = 'idle' | 'initializing' | 'ready' | 'expired' | 'unavailable' | 'error';
type Connection = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'offline' | 'standby';

const FALLBACK_REFRESH_INTERVAL_MS = 15_000;
const STANDBY_REFRESH_INTERVAL_MS = 30_000;

function clearChatCursorScope() {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith('maevelle:website-chat:')) keys.push(key);
    }
    for (const key of keys) window.localStorage.removeItem(key);
  } catch {
    // Ignore storage errors when storage is unavailable.
  }
}

function readChatCursor(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function saveChatCursor(key: string, cursor: string | null) {
  try {
    if (cursor === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, cursor);
  } catch {
    // A visitor can still receive live messages when browser storage is blocked.
  }
}

function friendlyError(error: unknown): string {
  if (typeof navigator !== 'undefined' && !navigator.onLine)
    return 'You are offline. Check your connection and try again.';
  if (error instanceof ChatApiError) {
    if (error.code === 'RATE_LIMITED')
      return 'Chat is busy right now. Please wait a moment and try again.';
    if (error.code === 'CONVERSATION_CLOSED')
      return 'This conversation is closed. Start a new chat to continue.';
    if (error.code === 'CONNECTION_UNAVAILABLE') return error.message;
    if (error.code === 'ATTACHMENT_NOT_READY') return error.message;
    if (error.code === 'VALIDATION_FAILED') return error.message;
    if (error.status >= 500) return 'Chat is temporarily unavailable. Please try again shortly.';
  }
  return 'Something went wrong. Please try again.';
}

export function useChat(input: {
  readonly active: boolean;
  readonly open: boolean;
  readonly context: ChatPageContext;
  readonly supportRequest?: { orderId?: string } | null;
  readonly onUnreadInvalidated: () => void;
}) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [connection, setConnection] = useState<Connection>('idle');
  const [bootstrap, setBootstrap] = useState<StorefrontChatBootstrap | null>(null);
  const [config, setConfig] = useState<StorefrontChatConfig | null>(null);
  const [conversation, setConversation] = useState<StorefrontConversationView | null>(null);
  const conversationId = conversation?.id;
  const visitorSessionId = bootstrap?.session.id;
  const currentConversationId = useRef<string | undefined>(undefined);
  const refreshingConversation = useRef<string | undefined>(undefined);
  const refreshAgain = useRef<string | undefined>(undefined);
  const lastSyncedSequence = useRef<string | undefined>(undefined);
  const selectingConversation = useRef(0);
  const supportRequest = input.supportRequest;
  const invalidateUnread = input.onUnreadInvalidated;
  useEffect(() => {
    if (!supportRequest || !conversationId) return;
    const abort = new AbortController();
    void resolveShopperPartition(abort.signal)
      .then((partition) => {
        if (partition && !abort.signal.aborted)
          return chatApi.attachAccountSupport(
            conversationId,
            partition,
            supportRequest,
            abort.signal,
          );
      })
      .catch(() => {});
    return () => abort.abort();
  }, [conversationId, supportRequest]);
  const [messages, setMessages] = useState<readonly MessageView[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [history, setHistory] = useState<readonly StorefrontConversationListItem[]>([]);
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [orders, setOrders] = useState<readonly ChatOrderSummaryItem[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [staffTyping, setStaffTyping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [contactSaved, setContactSaved] = useState(false);
  const currentContext = useRef(input.context);
  const refreshTimer = useRef<number | null>(null);
  const typingExpireTimer = useRef<number | null>(null);
  const lastTypingEmitRef = useRef(0);
  const readSequence = useRef('0');
  const lastContextSignature = useRef('');
  const initializeRunning = useRef(false);
  const mounted = useRef(true);

  currentContext.current = input.context;

  const loadLatest = useCallback(async (target: StorefrontConversationView) => {
    const previous = lastSyncedSequence.current;
    const page = await loadMessageCatchup(
      (before) => chatApi.messages(target.id, before),
      previous,
      () => mounted.current && currentConversationId.current === target.id,
    );
    if (!page) return;
    lastSyncedSequence.current = page.data.at(-1)?.sequence ?? previous;
    setMessages((existing) => mergeCanonicalMessages(existing, page.data));
    if (previous === undefined) {
      setNextCursor(page.pagination.nextCursor);
      setHasMore(page.pagination.hasMore);
    }
  }, []);

  const initialize = useCallback(async () => {
    if (initializeRunning.current) return;
    initializeRunning.current = true;
    setPhase('initializing');
    setError(null);
    try {
      const next = await chatApi.bootstrap(currentContext.current);
      if (!mounted.current) return;
      setBootstrap(next);
      setConfig(next.config);
      currentConversationId.current = next.conversation?.id;
      lastSyncedSequence.current = undefined;
      setConversation(next.conversation);
      readSequence.current = next.conversation?.lastReadSequence ?? '0';
      lastContextSignature.current = JSON.stringify(currentContext.current);
      setMessages([]);
      if (next.conversation) {
        await loadLatest(next.conversation);
      }
      if (!mounted.current) return;
      setPhase('ready');
      invalidateUnread();
    } catch (cause) {
      if (!mounted.current) return;
      if (
        cause instanceof ChatApiError &&
        ['SESSION_EXPIRED', 'UNAUTHENTICATED'].includes(cause.code)
      ) {
        clearChatCursorScope();
        setPhase('expired');
      } else if (cause instanceof ChatApiError && cause.status === 503) {
        setPhase('unavailable');
      } else {
        setPhase('error');
      }
      setError(friendlyError(cause));
    } finally {
      initializeRunning.current = false;
    }
  }, [invalidateUnread, loadLatest]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (refreshTimer.current !== null) window.clearTimeout(refreshTimer.current);
      if (typingExpireTimer.current !== null) window.clearTimeout(typingExpireTimer.current);
    };
  }, []);

  useEffect(() => {
    if (input.active && phase === 'idle') void initialize();
  }, [initialize, input.active, phase]);

  const refreshConfig = useCallback(async () => {
    try {
      const next = await chatApi.config();
      if (mounted.current) setConfig(next);
    } catch {
      // The last known policy remains visible. The server rechecks every send.
    }
  }, []);

  useEffect(() => {
    if (!input.open || phase !== 'ready') return;
    void refreshConfig();
    const timer = window.setInterval(() => void refreshConfig(), 30_000);
    return () => window.clearInterval(timer);
  }, [input.open, phase, refreshConfig]);

  const refresh = useCallback(
    async function refreshSelected() {
      if (!conversationId || currentConversationId.current !== conversationId) return;
      if (refreshingConversation.current === conversationId) {
        refreshAgain.current = conversationId;
        return;
      }
      refreshingConversation.current = conversationId;
      try {
        const next = await chatApi.conversation(conversationId);
        if (!mounted.current || currentConversationId.current !== conversationId) return;
        if (BigInt(next.lastReadSequence) > BigInt(readSequence.current))
          readSequence.current = next.lastReadSequence;
        const lastReadSequence = readSequence.current;
        setConversation((current) => ({
          ...next,
          lastReadSequence,
          ...(current?.id === next.id && current.feedback && !next.feedback
            ? { feedback: current.feedback }
            : {}),
        }));
        await loadLatest(next);
        if (mounted.current && currentConversationId.current === next.id) setError(null);
      } catch (cause) {
        if (!mounted.current || currentConversationId.current !== conversationId) return;
        if (
          cause instanceof ChatApiError &&
          ['SESSION_EXPIRED', 'UNAUTHENTICATED'].includes(cause.code)
        ) {
          clearChatCursorScope();
          setPhase('expired');
          setMessages([]);
        } else {
          setError(friendlyError(cause));
        }
      } finally {
        if (refreshingConversation.current === conversationId) {
          refreshingConversation.current = undefined;
          if (refreshAgain.current === conversationId) {
            refreshAgain.current = undefined;
            if (mounted.current && currentConversationId.current === conversationId)
              void refreshSelected();
          }
        }
      }
    },
    [conversationId, loadLatest],
  );

  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current !== null) return;
    refreshTimer.current = window.setTimeout(() => {
      refreshTimer.current = null;
      void refresh();
    }, 120);
  }, [refresh]);
  const scheduleSelectedRefresh = useRef(scheduleRefresh);
  scheduleSelectedRefresh.current = scheduleRefresh;

  useEffect(() => {
    if (phase !== 'ready' || !visitorSessionId) return;
    const controller = new AbortController();
    const scope = 'maevelle:website-chat:v3:' + visitorSessionId;
    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(scope);
      }
    } catch {
      channel = null;
    }
    const locks = channel ? navigator.locks : undefined;
    let cursor = readChatCursor(scope);
    const refreshSelected = () => scheduleSelectedRefresh.current();
    const onSiblingEvent = ({
      data,
    }: MessageEvent<{ conversationId: string | null; unreadChanged: boolean }>) => {
      if (data.conversationId === currentConversationId.current) refreshSelected();
      if (data.unreadChanged) invalidateUnread();
    };
    channel?.addEventListener('message', onSiblingEvent);

    const connect = async () => {
      let attempt = 0;
      while (!controller.signal.aborted) {
        if (!navigator.onLine) {
          setConnection('offline');
        } else {
          setConnection(attempt === 0 ? 'connecting' : 'reconnecting');
          try {
            await streamChatEvents({
              cursor,
              signal: controller.signal,
              onOpen: () => {
                attempt = 0;
                setConnection('connected');
                refreshSelected();
                invalidateUnread();
              },
              onEvent: (event) => {
                cursor = event.cursor;
                saveChatCursor(scope, cursor);
                const unreadChanged =
                  (event.type === 'messaging.message.created.v1' &&
                    event.payload.direction === 'OUTBOUND') ||
                  (event.type === 'messaging.read_cursor.advanced.v1' &&
                    event.payload.readerScope === 'CONTACT_IDENTITY');
                channel?.postMessage({ conversationId: event.conversationId, unreadChanged });
                if (event.conversationId === currentConversationId.current) refreshSelected();
                if (unreadChanged) invalidateUnread();
              },
              onTyping: (typing) => {
                if (
                  typing.sender !== 'STAFF' ||
                  typing.conversationId !== currentConversationId.current
                ) {
                  return;
                }
                if (typingExpireTimer.current !== null) {
                  window.clearTimeout(typingExpireTimer.current);
                  typingExpireTimer.current = null;
                }
                if (!typing.active) {
                  setStaffTyping(false);
                  return;
                }
                setStaffTyping(true);
                typingExpireTimer.current = window.setTimeout(() => {
                  setStaffTyping(false);
                  typingExpireTimer.current = null;
                }, 4_500);
              },
            });
          } catch (cause) {
            if (controller.signal.aborted) return;
            if (cause instanceof ChatApiError && cause.code === 'EVENT_CURSOR_EXPIRED' && cursor) {
              cursor = null;
              saveChatCursor(scope, null);
              refreshSelected();
              continue;
            }
            if (cause instanceof ChatApiError && cause.status === 401) {
              clearChatCursorScope();
              setPhase('expired');
              setMessages([]);
              return;
            }
            setConnection(
              cause instanceof ChatApiError && cause.status === 429 ? 'standby' : 'reconnecting',
            );
          }
        }
        if (controller.signal.aborted) return;
        attempt++;
        await new Promise<void>((resolve) => {
          const finish = () => {
            window.clearTimeout(timer);
            controller.signal.removeEventListener('abort', finish);
            resolve();
          };
          const timer = window.setTimeout(finish, Math.min(500 * 2 ** attempt, 10_000));
          controller.signal.addEventListener('abort', finish, { once: true });
        });
      }
    };

    if (locks) {
      setConnection('standby');
      void locks
        .request(scope, { signal: controller.signal }, async () => {
          if (controller.signal.aborted) return;
          cursor = readChatCursor(scope);
          await connect();
        })
        .catch(() => {
          if (!controller.signal.aborted) void connect();
        });
    } else {
      void connect();
    }

    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshSelected();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', refreshSelected);
    return () => {
      controller.abort();
      if (refreshTimer.current !== null) window.clearTimeout(refreshTimer.current);
      if (typingExpireTimer.current !== null) window.clearTimeout(typingExpireTimer.current);
      refreshTimer.current = null;
      channel?.close();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', refreshSelected);
    };
    // Only depend on stable session/conversation identity so state refreshes
    // never tear down and reopen the live SSE connection.
  }, [invalidateUnread, phase, visitorSessionId]);

  useEffect(() => {
    if (!input.open || phase !== 'ready' || !conversationId) return;
    scheduleRefresh();
  }, [conversationId, input.open, phase, scheduleRefresh]);

  useEffect(() => {
    if (!input.open || phase !== 'ready' || !conversationId) return;
    // Skip periodic polling while SSE is actively connected; keep only a light
    // fallback for reconnecting/standby tabs to minimize API and DB load.
    if (connection === 'connected') return;
    const intervalMs =
      connection === 'standby' ? STANDBY_REFRESH_INTERVAL_MS : FALLBACK_REFRESH_INTERVAL_MS;
    const timer = window.setInterval(() => {
      if (navigator.onLine) scheduleRefresh();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [connection, conversationId, input.open, phase, scheduleRefresh]);

  const readRequests = useRef(new Map<string, Promise<boolean>>());
  const markAsRead = useCallback(
    (sequence: string): Promise<boolean> => {
      if (!conversationId || conversationId !== currentConversationId.current)
        return Promise.resolve(true);
      if (BigInt(sequence) <= BigInt(readSequence.current)) return Promise.resolve(true);
      const key = `${conversationId}:${sequence}`;
      const existing = readRequests.current.get(key);
      if (existing) return existing;
      const request = chatApi
        .read(conversationId, sequence)
        .then((result) => {
          invalidateUnread();
          if (!mounted.current || currentConversationId.current !== conversationId) return true;
          if (BigInt(result.lastReadSequence) > BigInt(readSequence.current)) {
            readSequence.current = result.lastReadSequence;
            setConversation((current) =>
              current?.id === conversationId &&
              BigInt(result.lastReadSequence) > BigInt(current.lastReadSequence)
                ? { ...current, lastReadSequence: result.lastReadSequence }
                : current,
            );
          }
          return true;
        })
        .catch(() => false)
        .finally(() => readRequests.current.delete(key));
      readRequests.current.set(key, request);
      return request;
    },
    [conversationId, invalidateUnread],
  );

  const loadOlder = useCallback(async () => {
    if (!conversation || !nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await chatApi.messages(conversation.id, nextCursor);
      if (currentConversationId.current !== conversation.id) return;
      setMessages((existing) => mergeCanonicalMessages(page.data, existing));
      setNextCursor(page.pagination.nextCursor);
      setHasMore(page.pagination.hasMore);
    } catch (cause) {
      setError(friendlyError(cause));
    } finally {
      setLoadingOlder(false);
    }
  }, [conversation, loadingOlder, nextCursor]);

  const outbox = useChatSend({
    owner: phase === 'ready' ? visitorSessionId : undefined,
    conversationId,
    messages,
    onAccepted: (target, accepted, sent) => {
      if (!mounted.current || currentConversationId.current !== target) return;
      if (sent.context) lastContextSignature.current = JSON.stringify(sent.context);
      setMessages((current) => mergeCanonicalMessages(current, [accepted]));
      setError(null);
    },
    onRejected: (cause) => {
      if (cause instanceof ChatApiError && cause.code === 'CONNECTION_UNAVAILABLE')
        void refreshConfig();
      if (cause instanceof ChatApiError && cause.code === 'CONVERSATION_CLOSED') void refresh();
      return friendlyError(cause);
    },
  });

  function send(
    text: string,
    attachments: readonly AttachmentDraft[],
  ): Promise<ComposerSubmitOutcome> {
    const context = currentContext.current;
    return outbox.send({
      clientMessageId: crypto.randomUUID(),
      idempotencyKey: crypto.randomUUID(),
      text: text.trim() || null,
      previewUrls: [],
      attachmentIds: [],
      files: attachments.map(({ file, uploadId }) => ({ file, ...(uploadId ? { uploadId } : {}) })),
      ...(JSON.stringify(context) !== lastContextSignature.current ? { context } : {}),
      createdAt: new Date().toISOString(),
      state: 'sending',
      error: null,
    });
  }

  async function sendProductCard(product: ChatProductCardPayload): Promise<boolean> {
    if (!conversation || conversation.status === 'CLOSED') return false;
    return (
      (await outbox.send({
        clientMessageId: crypto.randomUUID(),
        idempotencyKey: crypto.randomUUID(),
        text: `Hi, I have a question about ${product.title}.`,
        productCard: product,
        previewUrls: [],
        attachmentIds: [],
        createdAt: new Date().toISOString(),
        state: 'sending',
        error: null,
      })) === 'accepted'
    );
  }

  const reopen = useCallback(async () => {
    if (!conversation) return;
    try {
      const next = await chatApi.reopen(conversation.id);
      if (currentConversationId.current !== next.id) return;
      setConversation(next);
      setError(null);
    } catch (cause) {
      if (cause instanceof ChatApiError && cause.code === 'CONNECTION_UNAVAILABLE')
        void refreshConfig();
      if (currentConversationId.current === conversation.id) setError(friendlyError(cause));
    }
  }, [conversation, refreshConfig]);

  const loadHistory = useCallback(
    async (reset = false) => {
      if (historyLoading) return;
      const cursor = reset ? undefined : (historyCursor ?? undefined);
      if (!reset && !historyHasMore && history.length > 0) return;
      setHistoryLoading(true);
      setHistoryError(null);
      try {
        const page = await chatApi.conversations(cursor);
        if (!mounted.current) return;
        setHistory((existing) => {
          if (reset) return page.data;
          const byId = new Map(existing.map((item) => [item.id, item]));
          for (const item of page.data) byId.set(item.id, item);
          return [...byId.values()];
        });
        setHistoryCursor(page.pagination.nextCursor);
        setHistoryHasMore(page.pagination.hasMore);
      } catch (cause) {
        if (!mounted.current) return;
        setHistoryError(friendlyError(cause));
      } finally {
        if (mounted.current) setHistoryLoading(false);
      }
    },
    [history.length, historyCursor, historyHasMore, historyLoading],
  );

  const selectConversation = useCallback(async (target: StorefrontConversationListItem) => {
    const selection = ++selectingConversation.current;
    setHistoryError(null);
    try {
      const [next, page] = await Promise.all([
        chatApi.conversation(target.id),
        chatApi.messages(target.id),
      ]);
      if (!mounted.current || selectingConversation.current !== selection) return false;
      currentConversationId.current = next.id;
      lastSyncedSequence.current = page.data.at(-1)?.sequence;
      readSequence.current = next.lastReadSequence;
      setConversation(next);
      setMessages(page.data);
      setNextCursor(page.pagination.nextCursor);
      setHasMore(page.pagination.hasMore);
      setError(null);
      return true;
    } catch (cause) {
      if (mounted.current && selectingConversation.current === selection)
        setHistoryError(friendlyError(cause));
      return false;
    }
  }, []);

  const startNew = useCallback(async () => {
    const selection = ++selectingConversation.current;
    try {
      const next = await chatApi.startConversation(currentContext.current);
      if (!mounted.current || selectingConversation.current !== selection) return false;
      if (currentConversationId.current !== next.id) {
        currentConversationId.current = next.id;
        lastSyncedSequence.current = undefined;
        readSequence.current = next.lastReadSequence;
        lastContextSignature.current = JSON.stringify(currentContext.current);
        setMessages([]);
        setNextCursor(null);
        setHasMore(false);
      }
      setConversation(next);
      await loadLatest(next);
      setError(null);
      return true;
    } catch (cause) {
      if (cause instanceof ChatApiError && cause.code === 'CONNECTION_UNAVAILABLE')
        void refreshConfig();
      if (mounted.current && selectingConversation.current === selection) {
        const error = friendlyError(cause);
        setError(error);
        setHistoryError(error);
      }
      return false;
    }
  }, [loadLatest, refreshConfig]);

  const loadOrders = useCallback(async () => {
    if (!bootstrap?.customer || ordersLoading) return;
    setOrdersLoading(true);
    try {
      setOrders(await chatApi.orders());
    } catch {
      setOrders([]);
    } finally {
      setOrdersLoading(false);
    }
  }, [bootstrap?.customer, ordersLoading]);

  const attachOrderContext = useCallback(
    async (orderId: string) => {
      if (!conversationId) return;
      const partition = await resolveShopperPartition();
      if (!partition) return;
      await chatApi.attachAccountSupport(
        conversationId,
        partition,
        { orderId },
        new AbortController().signal,
      );
    },
    [conversationId],
  );

  const notifyTyping = useCallback(() => {
    if (!conversationId || !config?.acceptsMessages || conversation?.status === 'CLOSED') return;
    const now = Date.now();
    if (now - lastTypingEmitRef.current < 2_500) return;
    lastTypingEmitRef.current = now;
    void chatApi.sendTyping(conversationId, true);
  }, [config?.acceptsMessages, conversation?.status, conversationId]);

  const submitFeedback = useCallback(
    async (rating: ConversationFeedbackRating, note?: string) => {
      if (!conversationId) return;
      let saved;
      try {
        saved = await chatApi.submitFeedback(conversationId, rating, note);
      } catch (cause) {
        throw new Error(friendlyError(cause), { cause });
      }
      setConversation((current) =>
        current && current.id === conversationId ? { ...current, feedback: saved } : current,
      );
    },
    [conversationId],
  );

  const saveContact = useCallback(async (details: ContactDetails) => {
    await chatApi.updateContact(details);
    setContactSaved(true);
  }, []);

  return {
    phase,
    connection,
    bootstrap,
    customer: bootstrap?.customer ?? null,
    config,
    responseExpectation: config?.responseExpectation ?? null,
    conversation,
    items: messageItems(messages, outbox.pending),
    hasMore,
    loadingOlder,
    history,
    historyHasMore,
    historyLoading,
    historyError,
    orders,
    ordersLoading,
    staffTyping,
    error,
    contactSaved,
    initialize,
    refresh,
    loadOlder,
    loadHistory,
    loadOrders,
    attachOrderContext,
    selectConversation,
    notifyTyping,
    submitFeedback,
    send,
    sendProductCard,
    retry: (message: PendingMessage) => outbox.send(message),
    removePending: outbox.remove,
    reopen,
    startNew,
    saveContact,
    markAsRead,
  };
}
