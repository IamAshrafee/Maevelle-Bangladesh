import type { InboxConversationPage } from '@maevelle/contracts/messaging';

export async function loadInboxWindow(
  size: number,
  fetchPage: (cursor: string | undefined, limit: number) => Promise<InboxConversationPage>,
  isCurrent: () => boolean,
) {
  const first = await fetchPage(undefined, Math.min(size, 100));
  const byId = new Map(first.data.map((item) => [item.id, item]));
  let cursor = first.pagination.nextCursor;
  while (isCurrent() && cursor && byId.size < size) {
    const next = await fetchPage(cursor, Math.min(size - byId.size, 100));
    for (const item of next.data) byId.set(item.id, item);
    cursor = next.pagination.nextCursor;
  }
  return { data: [...byId.values()], nextCursor: cursor, scopeCounts: first.scopeCounts };
}

export interface ConversationOperationToken {
  readonly conversationId: string;
  readonly generation: number;
}

export function isConversationOperationCurrent(
  operation: ConversationOperationToken,
  selectedConversationId: string | null,
  generation: number,
): boolean {
  return (
    operation.conversationId === selectedConversationId && operation.generation === generation
  );
}

export function isSendKeyboardShortcut(input: {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly isComposing: boolean;
}): boolean {
  return input.key === 'Enter' && !input.shiftKey && !input.isComposing;
}

export function latestReadSequence(current: string | null, candidate: string): string {
  if (!current) return candidate;
  try {
    return BigInt(candidate) > BigInt(current) ? candidate : current;
  } catch {
    return current;
  }
}
