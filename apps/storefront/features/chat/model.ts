import type { CursorPage, MessageView } from '@maevelle/contracts';

import type { ChatMessageItem, PendingMessage } from './types';

function sequence(message: MessageView): bigint {
  return BigInt(message.sequence);
}

export function mergeCanonicalMessages(
  previous: readonly MessageView[],
  incoming: readonly MessageView[],
): readonly MessageView[] {
  const byId = new Map(previous.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((left, right) =>
    sequence(left) < sequence(right) ? -1 : sequence(left) > sequence(right) ? 1 : 0,
  );
}

export async function loadMessageCatchup(
  loadPage: (before?: string) => Promise<CursorPage<MessageView>>,
  lastSyncedSequence: string | undefined,
  isCurrent: () => boolean,
): Promise<CursorPage<MessageView> | undefined> {
  let page = await loadPage();
  const pages = [page.data];
  const boundary = lastSyncedSequence === undefined ? undefined : BigInt(lastSyncedSequence);
  while (isCurrent() && boundary !== undefined && page.pagination.nextCursor) {
    const oldest = page.data[0];
    if (oldest && sequence(oldest) <= boundary + 1n) break;
    page = await loadPage(page.pagination.nextCursor);
    pages.push(page.data);
  }
  if (!isCurrent()) return undefined;
  return { data: pages.reverse().flat(), pagination: page.pagination };
}

export function reconcilePending(
  pending: readonly PendingMessage[],
  canonical: readonly MessageView[],
): readonly PendingMessage[] {
  const accepted = new Set(
    canonical.flatMap((message) =>
      message.direction === 'INBOUND' && message.clientMessageId ? [message.clientMessageId] : [],
    ),
  );
  return pending.filter((message) => !accepted.has(message.clientMessageId));
}

export function messageItems(
  canonical: readonly MessageView[],
  pending: readonly PendingMessage[],
): readonly ChatMessageItem[] {
  return [
    ...canonical.map((message) => ({ key: message.id, canonical: message, pending: null })),
    ...reconcilePending(pending, canonical).map((message) => ({
      key: message.clientMessageId,
      canonical: null,
      pending: message,
    })),
  ];
}

export function latestStaffSequence(messages: readonly MessageView[]): string | null {
  return messages.filter((message) => message.direction === 'OUTBOUND').at(-1)?.sequence ?? null;
}

export function findFirstUnreadStaffIndex(
  items: readonly ChatMessageItem[],
  lastReadSequence?: string | null | undefined,
): number {
  if (items.length === 0) return -1;
  const readSeq = BigInt(lastReadSequence ?? '0');
  return items.findIndex((item) => {
    if (!item.canonical || item.canonical.direction !== 'OUTBOUND') return false;
    try {
      return BigInt(item.canonical.sequence) > readSeq;
    } catch {
      return false;
    }
  });
}

export function countUnreadStaffMessages(
  items: readonly ChatMessageItem[],
  lastReadSequence?: string | null | undefined,
): number {
  if (items.length === 0) return 0;
  const readSeq = BigInt(lastReadSequence ?? '0');
  let count = 0;
  for (const item of items) {
    if (item.canonical && item.canonical.direction === 'OUTBOUND') {
      try {
        if (BigInt(item.canonical.sequence) > readSeq) {
          count++;
        }
      } catch {
        // ignore invalid sequence format
      }
    }
  }
  return count;
}
