import { beforeEach, expect, it, vi } from 'vitest';

import { ChatApiError, chatApi, uploadChatImage } from './api';
import type * as ChatApi from './api';
import { restoreChatSend } from './send-journal';
import { submitChatSend } from './submit-chat-send';
import type { PendingMessage } from './types';

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof ChatApi>()),
  chatApi: { send: vi.fn() },
  uploadChatImage: vi.fn(),
}));

const file = new File(['example'], 'chat.png', { type: 'image/png' });
const message: PendingMessage = {
  clientMessageId: 'client',
  idempotencyKey: 'original-intent',
  text: 'Photo',
  previewUrls: [],
  attachmentIds: ['old-upload'],
  files: [{ file, uploadId: 'old-upload' }],
  submitted: true,
  createdAt: new Date().toISOString(),
  state: 'sending',
  error: null,
};
const send = vi.mocked(chatApi.send);
const upload = vi.mocked(uploadChatImage);
beforeEach(() => vi.resetAllMocks());

it('replays an interrupted send before trying to replace any attachments', async () => {
  const checkpoint = vi.fn();
  await submitChatSend({
    conversationId: 'thread',
    message: restoreChatSend(message),
    signal: new AbortController().signal,
    checkpoint,
  });
  expect(send).toHaveBeenCalledWith(
    'thread',
    {
      clientMessageId: 'client',
      idempotencyKey: 'original-intent',
      text: 'Photo',
      attachmentIds: ['old-upload'],
    },
    expect.any(AbortSignal),
  );
  expect(upload).not.toHaveBeenCalled();
  expect(checkpoint).not.toHaveBeenCalled();
});

it('reuploads an expired image after definitive rejection, keeping the original send identity and thread', async () => {
  send.mockRejectedValueOnce(new ChatApiError(422, 'ATTACHMENT_NOT_READY', 'Expired image'));
  upload.mockResolvedValueOnce({ id: 'new-upload' } as Awaited<ReturnType<typeof uploadChatImage>>);
  const checkpoint = vi.fn();
  await submitChatSend({
    conversationId: 'thread',
    message: restoreChatSend(message),
    signal: new AbortController().signal,
    checkpoint,
  });
  expect(upload).toHaveBeenCalledOnce();
  expect(
    send.mock.calls.map(([thread, payload]) => [
      thread,
      payload.idempotencyKey,
      payload.clientMessageId,
      payload.attachmentIds,
    ]),
  ).toEqual([
    ['thread', 'original-intent', 'client', ['old-upload']],
    ['thread', 'original-intent', 'client', ['new-upload']],
  ]);
  expect(checkpoint).toHaveBeenLastCalledWith(
    expect.objectContaining({ submitted: true, attachmentIds: ['new-upload'] }),
  );
});

it('resumes a partially uploaded send without uploading an already checkpointed file again', async () => {
  const secondFile = new File(['second'], 'second.png', { type: 'image/png' });
  upload.mockResolvedValueOnce({ id: 'second-upload' } as Awaited<
    ReturnType<typeof uploadChatImage>
  >);
  const recovered = restoreChatSend({
    ...message,
    submitted: false,
    files: [{ file, uploadId: 'first-upload' }, { file: secondFile }],
  });
  await submitChatSend({
    conversationId: 'thread',
    message: recovered,
    signal: new AbortController().signal,
    checkpoint: vi.fn(),
  });
  expect(upload).toHaveBeenCalledExactlyOnceWith('thread', secondFile, expect.any(AbortSignal));
  expect(send.mock.calls[0]?.[1].attachmentIds).toEqual(['first-upload', 'second-upload']);
});
