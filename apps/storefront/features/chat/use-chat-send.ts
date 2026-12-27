'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { MessageView } from '@maevelle/contracts';

import { ChatApiError } from './api';
import {
  cleanChatSendJournal,
  persistChatSend,
  removeChatSend,
  restoreChatSends,
} from './send-journal';
import { submitChatSend } from './submit-chat-send';
import type { ComposerSubmitOutcome, PendingMessage } from './types';

type Entry = { owner: string; conversationId: string; message: PendingMessage };

export function useChatSend(input: {
  owner: string | undefined;
  conversationId: string | undefined;
  messages: readonly MessageView[];
  onAccepted(conversationId: string, message: MessageView, sent: PendingMessage): void;
  onRejected(error: unknown): string;
}) {
  const { owner, conversationId, messages } = input;
  const [entries, setEntries] = useState<readonly Entry[]>([]);
  const currentInput = useRef(input);
  currentInput.current = input;
  const active = useRef(new Map<string, AbortController>());
  const acknowledged = useRef(new Set<string>());

  useEffect(() => {
    if (!owner) return;
    let cancelled = false;
    const operations = active.current;
    void restoreChatSends(owner).then((restored) => {
      if (cancelled) return;
      setEntries((existing) => {
        const known = new Set(existing.map(({ message }) => message.clientMessageId));
        return [
          ...existing.filter((entry) => entry.owner === owner),
          ...restored
            .filter(
              ({ message }) =>
                !known.has(message.clientMessageId) &&
                !acknowledged.current.has(message.clientMessageId),
            )
            .map((entry) => ({ ...entry, owner })),
        ];
      });
    });
    void cleanChatSendJournal();
    return () => {
      cancelled = true;
      for (const controller of operations.values()) controller.abort();
    };
  }, [owner]);

  const forget = useCallback((scope: string, clientMessageId: string) => {
    acknowledged.current.add(clientMessageId);
    setEntries((existing) =>
      existing.filter(
        (entry) => entry.owner !== scope || entry.message.clientMessageId !== clientMessageId,
      ),
    );
    void removeChatSend(scope, clientMessageId);
  }, []);

  useEffect(() => {
    if (!owner || !conversationId) return;
    const canonical = new Set(
      messages
        .filter(
          (message) => message.direction === 'INBOUND' && message.conversationId === conversationId,
        )
        .map((message) => message.clientMessageId),
    );
    for (const entry of entries) {
      if (
        entry.owner === owner &&
        entry.conversationId === conversationId &&
        canonical.has(entry.message.clientMessageId)
      ) {
        forget(owner, entry.message.clientMessageId);
      }
    }
  }, [conversationId, entries, forget, messages, owner]);

  const submit = useCallback(
    async (
      scope: string,
      target: string,
      original: PendingMessage,
    ): Promise<ComposerSubmitOutcome> => {
      const id = original.clientMessageId;
      if (active.current.has(id) || acknowledged.current.has(id)) return 'pending';
      const controller = new AbortController();
      active.current.set(id, controller);
      let message: PendingMessage = { ...original, state: 'sending', error: null };
      let persistent = false;
      const checkpoint = async (updated: PendingMessage) => {
        message = updated;
        if (
          controller.signal.aborted ||
          currentInput.current.owner !== scope ||
          acknowledged.current.has(id)
        )
          return;
        setEntries((existing) => [
          ...existing.filter((entry) => entry.message.clientMessageId !== id),
          { owner: scope, conversationId: target, message: updated },
        ]);
        persistent = await persistChatSend(scope, target, updated);
        if (acknowledged.current.has(id)) await removeChatSend(scope, id);
      };
      try {
        await checkpoint(message);
        const accepted = await submitChatSend({
          conversationId: target,
          message,
          signal: controller.signal,
          checkpoint,
        });
        forget(scope, id);
        if (currentInput.current.owner === scope)
          currentInput.current.onAccepted(target, accepted, message);
        return 'accepted';
      } catch (error) {
        if (
          controller.signal.aborted ||
          currentInput.current.owner !== scope ||
          acknowledged.current.has(id)
        )
          return 'pending';
        const uncertain =
          message.submitted &&
          (!(error instanceof ChatApiError) ||
            error.status >= 500 ||
            error.code === 'IDEMPOTENCY_IN_PROGRESS');
        const description = currentInput.current.onRejected(error);
        await checkpoint({
          ...message,
          state: uncertain ? 'uncertain' : 'rejected',
          error: persistent
            ? description
            : `${description} Browser storage is unavailable. Retry before reloading.`,
        });
        return 'pending';
      } finally {
        active.current.delete(id);
      }
    },
    [forget],
  );

  return {
    pending: entries
      .filter((entry) => entry.owner === owner && entry.conversationId === conversationId)
      .map((entry) => entry.message),
    send: (message: PendingMessage) =>
      owner && conversationId
        ? submit(owner, conversationId, message)
        : Promise.resolve('not-queued' as const),
    remove: (clientMessageId: string) => {
      if (owner) forget(owner, clientMessageId);
    },
  };
}
