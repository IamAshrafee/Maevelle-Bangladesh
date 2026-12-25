'use client';

import type {
  MessageView,
  StorefrontChatBootstrap,
  StorefrontChatConfig,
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

const LIVE_REFRESH_INTERVAL_MS = 5_000;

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
  const conversationId = conversation?.id;
  const visitorSessionId = bootstrap?.session.id;
  const currentConversationId = useRef<string | undefined>(undefined);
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
  const [error, setError] = useState<string | null>(null);
  const [contactSaved, setContactSaved] = useState(false);
  const currentContext = useRef(input.context);
  const refreshTimer = useRef<number | null>(null);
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
      const next = await chatApi.currentConversation();
      if (!mounted.current || currentConversationId.current !== conversationId) return;
      if (next.id !== conversationId) {
        currentConversationId.current = next.id;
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
      refreshTimer.current = null;
      channel?.close();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', scheduleRefresh);
    };
  }, [conversationId, phase, scheduleRefresh, visitorSessionId]);

  useEffect(() => {
    if (!input.open || phase !== 'ready' || !conversationId) return;
    scheduleRefresh();
    const timer = window.setInterval(() => {
      if (navigator.onLine) scheduleRefresh();
    }, LIVE_REFRESH_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [conversationId, input.open, phase, scheduleRefresh]);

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

  const startNew = useCallback(async () => {
    try {
      const next = await chatApi.startConversation(currentContext.current);
      currentConversationId.current = next.id;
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

  const saveContact = useCallback(async (details: ContactDetails) => {
    await chatApi.updateContact(details);
    setContactSaved(true);
  }, []);

  return {
    phase,
    connection,
    bootstrap,
    config,
    conversation,
    items: messageItems(messages, pending),
    hasMore,
    loadingOlder,
    error,
    contactSaved,
    initialize,
    refresh,
    loadOlder,
    send,
    retry,
    removePending,
    reopen,
    startNew,
    saveContact,
    markAsRead,
  };
}
