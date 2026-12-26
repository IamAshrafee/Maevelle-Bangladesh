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
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { resolveShopperPartition } from '@/lib/auth/shopper-session';
import { ChatApiError, chatApi, streamChatEvents, uploadChatImage } from './api';
import { mergeCanonicalMessages, messageItems, reconcilePending } from './model';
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
  readonly onUnreadChange: (count: number) => void;
}) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [connection, setConnection] = useState<Connection>('idle');
  const [bootstrap, setBootstrap] = useState<StorefrontChatBootstrap | null>(null);
  const [config, setConfig] = useState<StorefrontChatConfig | null>(null);
  const [conversation, setConversation] = useState<StorefrontConversationView | null>(null);
  const conversationRef = useRef<StorefrontConversationView | null>(null);
  conversationRef.current = conversation;
  const conversationId = conversation?.id;
  const visitorSessionId = bootstrap?.session.id;
  const currentConversationId = useRef<string | undefined>(undefined);
  const viewingClosedHistoryRef = useRef(false);
  const refreshingConversation = useRef<string | undefined>(undefined);
  const historyExtended = useRef(false);
  const supportRequest = input.supportRequest;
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
  const [pending, setPending] = useState<readonly PendingMessage[]>([]);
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
  const activeUploads = useRef(new Set<AbortController>());
  const initializeRunning = useRef(false);
  const mounted = useRef(true);

  currentContext.current = input.context;

  const loadLatest = useCallback(async (target: StorefrontConversationView) => {
    const page = await chatApi.messages(target.id);
    if (!mounted.current || currentConversationId.current !== target.id) return;
    setMessages((existing) => mergeCanonicalMessages(existing, page.data));
    setPending((existing) => reconcilePending(existing, page.data));
    if (!historyExtended.current) {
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
      viewingClosedHistoryRef.current = next.conversation?.status === 'CLOSED';
      historyExtended.current = false;
      setConversation(next.conversation);
      readSequence.current = next.conversation?.lastReadSequence ?? '0';
      lastContextSignature.current = JSON.stringify(currentContext.current);
      setMessages([]);
      setPending([]);
      if (next.conversation) {
        await loadLatest(next.conversation);
      }
      if (!mounted.current) return;
      setPhase(next.config.enabled ? 'ready' : 'unavailable');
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
  }, [loadLatest]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      for (const controller of activeUploads.current) controller.abort();
      activeUploads.current.clear();
      if (refreshTimer.current !== null) window.clearTimeout(refreshTimer.current);
      if (typingExpireTimer.current !== null) window.clearTimeout(typingExpireTimer.current);
    };
  }, []);

  useEffect(() => {
    if (input.open) return;
    for (const controller of activeUploads.current) controller.abort();
    activeUploads.current.clear();
  }, [input.open]);

  useEffect(() => {
    if (input.active && phase === 'idle') void initialize();
  }, [initialize, input.active, phase]);

  const refresh = useCallback(async () => {
    if (!conversationId || refreshingConversation.current === conversationId) return;
    refreshingConversation.current = conversationId;
    try {
      // Do not yank a user out of a closed conversation they opened from history.
      if (viewingClosedHistoryRef.current) {
        const current = conversationRef.current;
        if (current) await loadLatest(current);
        if (mounted.current && currentConversationId.current === conversationId) setError(null);
        return;
      }
      const next = await chatApi.currentConversation();
      if (!mounted.current || currentConversationId.current !== conversationId) return;
      if (next.id !== conversationId) {
        currentConversationId.current = next.id;
        viewingClosedHistoryRef.current = next.status === 'CLOSED';
        historyExtended.current = false;
        readSequence.current = next.lastReadSequence;
        setMessages([]);
        setPending([]);
      }
      setConversation(next);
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
        setPending([]);
      } else {
        setError(friendlyError(cause));
      }
    } finally {
      if (refreshingConversation.current === conversationId)
        refreshingConversation.current = undefined;
    }
  }, [conversationId, loadLatest]);

  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current !== null) return;
    refreshTimer.current = window.setTimeout(() => {
      refreshTimer.current = null;
      void refresh();
    }, 120);
  }, [refresh]);

  useEffect(() => {
    if (phase !== 'ready' || !visitorSessionId || !conversationId) return;
    const controller = new AbortController();
    const scope = 'maevelle:website-chat:v2:' + visitorSessionId + ':' + conversationId;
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
    channel?.addEventListener('message', scheduleRefresh);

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
                scheduleRefresh();
              },
              onEvent: (event) => {
                cursor = event.cursor;
                saveChatCursor(scope, cursor);
                channel?.postMessage({ type: 'invalidate' });
                scheduleRefresh();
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
              scheduleRefresh();
              continue;
            }
            if (cause instanceof ChatApiError && cause.status === 401) {
              clearChatCursorScope();
              setPhase('expired');
              setMessages([]);
              setPending([]);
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
      if (document.visibilityState === 'visible') scheduleRefresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', scheduleRefresh);
    return () => {
      controller.abort();
      if (refreshTimer.current !== null) window.clearTimeout(refreshTimer.current);
      if (typingExpireTimer.current !== null) window.clearTimeout(typingExpireTimer.current);
      refreshTimer.current = null;
      channel?.close();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', scheduleRefresh);
    };
    // Only depend on stable session/conversation identity so state refreshes
    // never tear down and reopen the live SSE connection.
  }, [conversationId, phase, scheduleRefresh, visitorSessionId]);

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

  const unreadCount = useMemo(() => {
    if (input.open || !conversation) return 0;
    const read = BigInt(conversation.lastReadSequence);
    return messages.filter(
      (message) => message.direction === 'OUTBOUND' && BigInt(message.sequence) > read,
    ).length;
  }, [conversation, input.open, messages]);

  useEffect(() => input.onUnreadChange(unreadCount), [input.onUnreadChange, unreadCount]);

  const markAsRead = useCallback(
    async (sequence: string) => {
      if (!conversation) return;
      try {
        if (BigInt(sequence) <= BigInt(readSequence.current)) return;
      } catch {
        return;
      }
      try {
        const result = await chatApi.read(conversation.id, sequence);
        readSequence.current = result.lastReadSequence;
        setConversation(
          (current) => current && { ...current, lastReadSequence: result.lastReadSequence },
        );
      } catch {
        // ignore transient network errors
      }
    },
    [conversation],
  );

  const loadOlder = useCallback(async () => {
    if (!conversation || !nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await chatApi.messages(conversation.id, nextCursor);
      if (currentConversationId.current !== conversation.id) return;
      historyExtended.current = true;
      setMessages((existing) => mergeCanonicalMessages(page.data, existing));
      setNextCursor(page.pagination.nextCursor);
      setHasMore(page.pagination.hasMore);
    } catch (cause) {
      setError(friendlyError(cause));
    } finally {
      setLoadingOlder(false);
    }
  }, [conversation, loadingOlder, nextCursor]);

  const send = useCallback(
    async (
      text: string,
      attachments: readonly AttachmentDraft[],
      updateAttachment: (localId: string, update: Partial<AttachmentDraft>) => void,
    ): Promise<ComposerSubmitOutcome> => {
      if (!conversation) return 'not-queued';
      const attachmentIds: string[] = [];
      const controller = new AbortController();
      activeUploads.current.add(controller);
      try {
        for (const attachment of attachments) {
          if (attachment.status === 'ready' && attachment.uploadId) {
            attachmentIds.push(attachment.uploadId);
            continue;
          }
          const uploaded = await uploadChatImage(
            conversation.id,
            attachment.file,
            controller.signal,
            (status) => updateAttachment(attachment.localId, { status }),
          );
          attachmentIds.push(uploaded.id);
          updateAttachment(attachment.localId, { status: 'ready', uploadId: uploaded.id });
        }
      } catch (cause) {
        for (const attachment of attachments)
          updateAttachment(attachment.localId, { status: 'failed', error: friendlyError(cause) });
        setError(friendlyError(cause));
        return 'not-queued';
      } finally {
        activeUploads.current.delete(controller);
      }

      const clientMessageId = crypto.randomUUID();
      const idempotencyKey = crypto.randomUUID();
      const context = currentContext.current;
      const contextSignature = JSON.stringify(context);
      const changedContext = contextSignature !== lastContextSignature.current;
      const optimistic: PendingMessage = {
        clientMessageId,
        idempotencyKey,
        text: text.trim() || null,
        previewUrls: attachments.map((attachment) => attachment.previewUrl),
        attachmentIds,
        ...(changedContext ? { context } : {}),
        createdAt: new Date().toISOString(),
        state: 'sending',
        error: null,
      };
      setPending((current) => [...current, optimistic]);
      const submit = async () => {
        try {
          const accepted = await chatApi.send(conversation.id, {
            clientMessageId,
            idempotencyKey,
            ...(optimistic.text ? { text: optimistic.text } : {}),
            ...(attachmentIds.length ? { attachmentIds } : {}),
            ...(optimistic.context ? { context: optimistic.context } : {}),
          });
          if (currentConversationId.current !== conversation.id) return true;
          if (changedContext) lastContextSignature.current = contextSignature;
          setMessages((current) => mergeCanonicalMessages(current, [accepted]));
          setPending((current) =>
            current.filter((message) => message.clientMessageId !== clientMessageId),
          );
          setError(null);
          return true;
        } catch (cause) {
          const uncertain = !(cause instanceof ChatApiError) || cause.status >= 500;
          setPending((current) =>
            current.map((message) =>
              message.clientMessageId === clientMessageId
                ? {
                    ...message,
                    state: uncertain ? 'uncertain' : 'rejected',
                    error: friendlyError(cause),
                  }
                : message,
            ),
          );
          return false;
        }
      };
      return (await submit()) ? 'accepted' : 'pending';
    },
    [conversation],
  );

  const retry = useCallback(
    async (message: PendingMessage) => {
      if (!conversation) return;
      setPending((current) =>
        current.map((item) =>
          item.clientMessageId === message.clientMessageId
            ? { ...item, state: 'sending', error: null }
            : item,
        ),
      );
      try {
        const accepted = await chatApi.send(conversation.id, {
          clientMessageId: message.clientMessageId,
          idempotencyKey: message.idempotencyKey,
          ...(message.text ? { text: message.text } : {}),
          ...(message.productCard
            ? {
                productId: message.productCard.productId,
                variantId: message.productCard.variantId ?? null,
              }
            : {}),
          ...(message.attachmentIds.length ? { attachmentIds: message.attachmentIds } : {}),
          ...(message.context ? { context: message.context } : {}),
        });
        if (message.context) lastContextSignature.current = JSON.stringify(message.context);
        if (currentConversationId.current !== conversation.id) return;
        setMessages((current) => mergeCanonicalMessages(current, [accepted]));
        setPending((current) =>
          current.filter((item) => item.clientMessageId !== message.clientMessageId),
        );
      } catch (cause) {
        setPending((current) =>
          current.map((item) =>
            item.clientMessageId === message.clientMessageId
              ? { ...item, state: 'uncertain', error: friendlyError(cause) }
              : item,
          ),
        );
      }
    },
    [conversation],
  );

  const sendProductCard = useCallback(
    async (product: ChatProductCardPayload): Promise<boolean> => {
      if (!conversation || conversation.status === 'CLOSED') return false;
      const clientMessageId = crypto.randomUUID();
      const idempotencyKey = crypto.randomUUID();
      const optimistic: PendingMessage = {
        clientMessageId,
        idempotencyKey,
        text: `Hi, I have a question about ${product.title}.`,
        productCard: product,
        previewUrls: [],
        attachmentIds: [],
        createdAt: new Date().toISOString(),
        state: 'sending',
        error: null,
      };
      setPending((current) => [...current, optimistic]);
      try {
        const accepted = await chatApi.send(conversation.id, {
          clientMessageId,
          idempotencyKey,
          ...(optimistic.text ? { text: optimistic.text } : {}),
          productId: product.productId,
          variantId: product.variantId ?? null,
        });
        if (currentConversationId.current !== conversation.id) return true;
        setMessages((current) => mergeCanonicalMessages(current, [accepted]));
        setPending((current) =>
          current.filter((item) => item.clientMessageId !== clientMessageId),
        );
        setError(null);
        return true;
      } catch (cause) {
        const uncertain = !(cause instanceof ChatApiError) || cause.status >= 500;
        setPending((current) =>
          current.map((item) =>
            item.clientMessageId === clientMessageId
              ? {
                  ...item,
                  state: uncertain ? 'uncertain' : 'rejected',
                  error: friendlyError(cause),
                }
              : item,
          ),
        );
        setError(friendlyError(cause));
        return false;
      }
    },
    [conversation],
  );

  const removePending = useCallback((clientMessageId: string) => {
    setPending((current) =>
      current.filter((message) => message.clientMessageId !== clientMessageId),
    );
  }, []);

  const reopen = useCallback(async () => {
    if (!conversation) return;
    try {
      setConversation(await chatApi.reopen(conversation.id));
      setError(null);
    } catch (cause) {
      setError(friendlyError(cause));
    }
  }, [conversation]);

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

  const selectConversation = useCallback(
    async (target: StorefrontConversationListItem) => {
      const next: StorefrontConversationView = {
        id: target.id,
        status: target.status,
        lastMessageSequence: '0',
        lastReadSequence: '0',
        capabilities: conversation?.capabilities ??
          config?.capabilities ?? {
            text: true,
            attachments: true,
            replies: true,
            readReceipts: true,
            maximumTextLength: 10_000,
          },
        context: target.context,
        createdAt: target.createdAt,
        updatedAt: target.updatedAt,
      };
      currentConversationId.current = next.id;
      viewingClosedHistoryRef.current = next.status === 'CLOSED';
      historyExtended.current = false;
      readSequence.current = '0';
      setConversation(next);
      setMessages([]);
      setPending([]);
      setNextCursor(null);
      setHasMore(false);
      setError(null);
      try {
        await loadLatest(next);
      } catch (cause) {
        if (mounted.current) setError(friendlyError(cause));
      }
    },
    [config?.capabilities, conversation?.capabilities, loadLatest],
  );

  const startNew = useCallback(async () => {
    try {
      const next = await chatApi.startConversation(currentContext.current);
      currentConversationId.current = next.id;
      viewingClosedHistoryRef.current = next.status === 'CLOSED';
      historyExtended.current = false;
      readSequence.current = next.lastReadSequence;
      setConversation(next);
      setMessages([]);
      setPending([]);
      await loadLatest(next);
      setError(null);
    } catch (cause) {
      setError(friendlyError(cause));
    }
  }, [loadLatest]);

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
    if (!conversationId || conversation?.status === 'CLOSED') return;
    const now = Date.now();
    if (now - lastTypingEmitRef.current < 2_500) return;
    lastTypingEmitRef.current = now;
    void chatApi.sendTyping(conversationId, true);
  }, [conversation?.status, conversationId]);

  const submitFeedback = useCallback(
    async (rating: ConversationFeedbackRating, note?: string) => {
      if (!conversationId) return;
      const saved = await chatApi.submitFeedback(conversationId, rating, note);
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
    items: messageItems(messages, pending),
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
    retry,
    removePending,
    reopen,
    startNew,
    saveContact,
    markAsRead,
  };
}
