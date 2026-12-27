import type { ConversationSummary, InboxConversationPage } from '@maevelle/contracts/messaging';
import { describe, expect, it, vi } from 'vitest';
import { claimConversation } from '../components/messaging/api';

import {
  isConversationOperationCurrent,
  isSendKeyboardShortcut,
  latestReadSequence,
  loadInboxWindow,
} from '../components/messaging/client-state';

describe('messaging client state guards', () => {
  it('sends the displayed conversation version when claiming a thread', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ data: { id: 'conversation-a' } }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      await claimConversation('conversation-a', '7');
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/admin/messaging/conversations/conversation-a/claim',
        expect.objectContaining({ method: 'POST', headers: new Headers({ 'If-Match': '"7"' }) }),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('refreshes the loaded inbox window, respecting the API page limit', async () => {
    const ids = Array.from({ length: 120 }, (_, index) => `conversation-${index}`);
    const data = ids.map((id) => ({ id }) as ConversationSummary);
    const scopeCounts = { all: 130, unassigned: 120, mine: 10 };
    const fetchPage = vi.fn()
      .mockResolvedValueOnce({
        data: data.slice(0, 100),
        scopeCounts,
        pagination: { nextCursor: 'page-2', hasMore: true },
      } satisfies InboxConversationPage)
      .mockResolvedValueOnce({
        data: data.slice(100),
        pagination: { nextCursor: 'page-3', hasMore: true },
      } satisfies InboxConversationPage);

    const page = await loadInboxWindow(120, fetchPage, () => true);
    expect(fetchPage.mock.calls).toEqual([[undefined, 100], ['page-2', 20]]);
    expect(page.data.map((item) => item.id)).toEqual(ids);
    expect(page.scopeCounts).toEqual(scopeCounts);
    expect(page.nextCursor).toBe('page-3');
  });

  it('rejects a late result after the selected conversation changes', () => {
    expect(
      isConversationOperationCurrent(
        { conversationId: 'conversation-a', generation: 4 },
        'conversation-b',
        5,
      ),
    ).toBe(false);
  });

  it('rejects an old generation even when the conversation id matches again', () => {
    expect(
      isConversationOperationCurrent(
        { conversationId: 'conversation-a', generation: 4 },
        'conversation-a',
        6,
      ),
    ).toBe(false);
  });

  it('only treats an unmodified, non-composing Enter press as send', () => {
    expect(isSendKeyboardShortcut({ key: 'Enter', shiftKey: false, isComposing: false })).toBe(true);
    expect(isSendKeyboardShortcut({ key: 'Enter', shiftKey: true, isComposing: false })).toBe(false);
    expect(isSendKeyboardShortcut({ key: 'Enter', shiftKey: false, isComposing: true })).toBe(false);
  });

  it('advances a read sequence only after a successful response', () => {
    expect(latestReadSequence(null, '12')).toBe('12');
    expect(latestReadSequence('12', '9')).toBe('12');
    expect(latestReadSequence('12', '18')).toBe('18');
  });
});
