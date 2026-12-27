import { ChatApiError, chatApi, uploadChatImage } from './api';
import type { PendingMessage } from './types';

export async function submitChatSend(input: {
  conversationId: string;
  message: PendingMessage;
  signal: AbortSignal;
  checkpoint(message: PendingMessage): Promise<void>;
}) {
  let message = input.message;
  for (let attempt = 0; attempt < 2; attempt++) {
    input.signal.throwIfAborted();
    if (!message.submitted) {
      const files = [...(message.files ?? [])];
      for (const [index, item] of files.entries()) {
        if (item.uploadId) continue;
        const uploaded = await uploadChatImage(input.conversationId, item.file, input.signal);
        files[index] = { ...item, uploadId: uploaded.id };
        message = { ...message, files: [...files] };
        await input.checkpoint(message);
      }
      const attachmentIds = files.length
        ? files.flatMap((item) => item.uploadId ?? [])
        : message.attachmentIds;
      message = { ...message, attachmentIds, submitted: true };
      await input.checkpoint(message);
    }
    input.signal.throwIfAborted();
    try {
      return await chatApi.send(
        input.conversationId,
        {
          clientMessageId: message.clientMessageId,
          idempotencyKey: message.idempotencyKey,
          ...(message.text ? { text: message.text } : {}),
          ...(message.productCard
            ? {
                productId: message.productCard.productId,
                variantId: message.productCard.variantId ?? null,
              }
            : {}),
          ...(message.context ? { context: message.context } : {}),
          ...(message.attachmentIds.length ? { attachmentIds: message.attachmentIds } : {}),
        },
        input.signal,
      );
    } catch (error) {
      if (
        attempt !== 0 ||
        !(error instanceof ChatApiError) ||
        error.code !== 'ATTACHMENT_NOT_READY' ||
        !message.files?.length
      )
        throw error;
      // The server checks for a committed replay before validating upload IDs.
      // This response confirms we can replace the expired uploads without changing the send identity.
      message = {
        ...message,
        submitted: false,
        attachmentIds: [],
        files: message.files.map(({ file }) => ({ file })),
      };
      await input.checkpoint(message);
    }
  }
  throw new Error('The message could not be sent.');
}
