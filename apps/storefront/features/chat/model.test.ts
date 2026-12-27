import type { MessageView } from '@maevelle/contracts';
import { describe, expect, it, vi } from 'vitest';

import {
  latestStaffSequence,
  loadMessageCatchup,
  mergeCanonicalMessages,
  reconcilePending,
} from './model';
import type { PendingMessage } from './types';

function message(input: Partial<MessageView> & Pick<MessageView, 'id' | 'sequence'>): MessageView {
  return {
    conversationId: 'conversation',
    direction: 'INBOUND',
    sender: { type: 'CONTACT', id: null, name: null },
    type: 'TEXT',
    clientMessageId: null,
    text: 'Hello',
    attachments: [],
    delivery: { state: 'RECEIVED', canRetry: false },
    createdAt: '2026-10-21T00:00:00.000Z',
    editedAt: null,
    retractedAt: null,
    ...input,
    id: input.id,
    sequence: input.sequence,
  };
}

const pending: PendingMessage = {
  clientMessageId: 'client-1',
  idempotencyKey: 'idem-1',
  text: 'Hello',
  previewUrls: [],
  attachmentIds: [],
  createdAt: '2026-10-21T00:00:00.000Z',
  state: 'sending',
  error: null,
};

describe('chat message reconciliation', () => {
  it('deduplicates canonical messages and keeps sequence order', () => {
    const result = mergeCanonicalMessages(
      [message({ id: 'two', sequence: '2', text: 'old' })],
      [message({ id: 'one', sequence: '1' }), message({ id: 'two', sequence: '2', text: 'new' })],
    );

    expect(result.map((item) => item.id)).toEqual(['one', 'two']);
    expect(result[1]?.text).toBe('new');
  });

  it('recovers every missed page before merging the latest replies after a reconnect', async () => {
    const page = (sequences: number[], nextCursor: string | null) => ({
      data: sequences.map((number) => message({ id: String(number), sequence: String(number) })),
      pagination: { hasMore: nextCursor !== null, nextCursor },
    });
    const load = vi
      .fn<(before?: string) => Promise<ReturnType<typeof page>>>()
      .mockResolvedValueOnce(page([7, 8], 'before-7'))
      .mockResolvedValueOnce(page([5, 6], 'before-5'))
      .mockResolvedValueOnce(page([3, 4], 'before-3'));
    const caughtUp = await loadMessageCatchup(load, '2', () => true);
    expect(caughtUp?.data.map(({ sequence }) => sequence)).toEqual(['3', '4', '5', '6', '7', '8']);
    expect(load.mock.calls).toEqual([[], ['before-7'], ['before-5']]);
  });

  it('removes an optimistic item when its canonical client id arrives', () => {
    expect(
      reconcilePending(
        [pending],
        [message({ id: 'canonical', sequence: '3', clientMessageId: 'client-1' })],
      ),
    ).toEqual([]);
  });

  it('finds the highest visible staff sequence for read acknowledgement', () => {
    expect(
      latestStaffSequence([
        message({ id: 'one', sequence: '1' }),
        message({ id: 'two', sequence: '2', direction: 'OUTBOUND' }),
        message({ id: 'three', sequence: '3', direction: 'OUTBOUND' }),
      ]),
    ).toBe('3');
  });

  it('returns null if there are no outbound staff messages', () => {
    expect(
      latestStaffSequence([
        message({ id: 'one', sequence: '1', direction: 'INBOUND' }),
        message({ id: 'two', sequence: '2', direction: 'INBOUND' }),
      ]),
    ).toBeNull();
  });

  it('preserves pending messages whose clientMessageId has not yet been accepted', () => {
    const pendingTwo: PendingMessage = {
      clientMessageId: 'client-2',
      idempotencyKey: 'idem-2',
      text: 'Second message',
      previewUrls: [],
      attachmentIds: [],
      createdAt: '2026-10-21T00:01:00.000Z',
      state: 'sending',
      error: null,
    };
    const reconciled = reconcilePending(
      [pending, pendingTwo],
      [message({ id: 'canonical-1', sequence: '10', clientMessageId: 'client-1' })],
    );
    expect(reconciled).toEqual([pendingTwo]);
  });
});
