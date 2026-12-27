'use client';

import type {
  ChatOrderSummaryItem,
  ConversationFeedbackRating,
  ConversationFeedbackView,
  CursorPage,
  MessageView,
  MessagingEvent,
  StorefrontAttachmentUploadView,
  StorefrontChatBootstrap,
  StorefrontChatConfig,
  StorefrontConversationListItem,
  StorefrontConversationView,
} from '@maevelle/contracts';

import type { ChatPageContext, ContactDetails } from './types';

const ROOT = '/api/storefront/v1/chat';

export class ChatApiError extends Error {
  public constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = 'ChatApiError';
  }
}

async function responseError(response: Response): Promise<ChatApiError> {
  const text = await response.text().catch(() => '');
  let body: { error?: { code?: string; message?: string } } | undefined;
  if (text.trim()) {
    try {
      body = JSON.parse(text) as { error?: { code?: string; message?: string } };
    } catch {
      body = undefined;
    }
  }
  const retry = Number(response.headers.get('retry-after'));
  return new ChatApiError(
    response.status,
    body?.error?.code ?? 'REQUEST_FAILED',
    body?.error?.message ??
      (text.trim() ? text.trim().slice(0, 200) : 'The request could not be completed.'),
    Number.isFinite(retry) && retry > 0 ? retry : null,
  );
}

async function envelope<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: 'include',
    cache: 'no-store',
    ...init,
    headers: { accept: 'application/json', ...init?.headers },
  });
  if (!response.ok) throw await responseError(response);
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  if (!text || !text.trim()) return undefined as T;
  try {
    const body = JSON.parse(text) as { data?: T } | T;
    if (typeof body === 'object' && body !== null && 'data' in body) {
      return (body as { data: T }).data;
    }
    return body as T;
  } catch {
    throw new ChatApiError(
      response.status,
      'INVALID_RESPONSE',
      'The server returned an unparseable response.',
    );
  }
}

function json(method: string, body?: unknown): RequestInit {
  return {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
}

function wireContext(context: ChatPageContext) {
  return {
    pageType: context.pageType,
    path: context.path,
    ...(context.productId ? { productId: context.productId } : {}),
    ...(context.variantId ? { variantId: context.variantId } : {}),
  };
}

export const chatApi = {
  config: () => envelope<StorefrontChatConfig>(`${ROOT}/config`),
  unread: (signal?: AbortSignal) => envelope<{ unreadCount: number }>(`${ROOT}/unread`, signal ? { signal } : undefined),
  bootstrap: (context: ChatPageContext) =>
    envelope<StorefrontChatBootstrap>(
      `${ROOT}/session`,
      json('POST', { context: wireContext(context) }),
    ),
  endSession: () =>
    fetch(`${ROOT}/session`, {
      method: 'DELETE',
      credentials: 'include',
      cache: 'no-store',
      keepalive: true,
    }),
  conversations: async (cursor?: string) => {
    const query = new URLSearchParams({ limit: '20' });
    if (cursor) query.set('cursor', cursor);
    const response = await fetch(`${ROOT}/conversations?${query}`, {
      credentials: 'include',
      cache: 'no-store',
      headers: { accept: 'application/json' },
    });
    if (!response.ok) throw await responseError(response);
    return (await response.json()) as CursorPage<StorefrontConversationListItem>;
  },
  attachAccountSupport: (
    conversationId: string,
    partition: string,
    data: { orderId?: string },
    signal: AbortSignal,
  ) =>
    envelope<{ accepted: boolean }>(
      `${ROOT}/conversations/${encodeURIComponent(conversationId)}/account-support`,
      {
        method: 'POST',
        signal,
        headers: { 'content-type': 'application/json', 'x-shopper-partition': partition },
        body: JSON.stringify(data),
      },
    ),
  conversation: (id: string) =>
    envelope<StorefrontConversationView>(`${ROOT}/conversations/${encodeURIComponent(id)}`),
  startConversation: (context: ChatPageContext) =>
    envelope<StorefrontConversationView>(
      `${ROOT}/conversations`,
      json('POST', { context: wireContext(context) }),
    ),
  messages: async (conversationId: string, before?: string) => {
    const query = new URLSearchParams({ limit: '30' });
    if (before) query.set('before', before);
    const response = await fetch(
      `${ROOT}/conversations/${encodeURIComponent(conversationId)}/messages?${query}`,
      { credentials: 'include', cache: 'no-store', headers: { accept: 'application/json' } },
    );
    if (!response.ok) throw await responseError(response);
    const text = await response.text();
    if (!text || !text.trim()) {
      return {
        data: [],
        pagination: { hasMore: false, nextCursor: null },
      } as CursorPage<MessageView>;
    }
    try {
      return JSON.parse(text) as CursorPage<MessageView>;
    } catch {
      return {
        data: [],
        pagination: { hasMore: false, nextCursor: null },
      } as CursorPage<MessageView>;
    }
  },
  send: (
    conversationId: string,
    input: {
      readonly clientMessageId: string;
      readonly idempotencyKey: string;
      readonly text?: string;
      readonly productId?: string;
      readonly variantId?: string | null;
      readonly attachmentIds?: readonly string[];
      readonly context?: ChatPageContext;
    },
    signal?: AbortSignal,
  ) =>
    envelope<MessageView>(`${ROOT}/conversations/${encodeURIComponent(conversationId)}/messages`, {
      ...json('POST', {
        clientMessageId: input.clientMessageId,
        ...(input.text ? { text: input.text } : {}),
        ...(input.productId ? { productId: input.productId } : {}),
        ...(input.variantId ? { variantId: input.variantId } : {}),
        ...(input.attachmentIds?.length ? { attachmentIds: input.attachmentIds } : {}),
        ...(input.context ? { context: wireContext(input.context) } : {}),
      }),
      headers: { 'content-type': 'application/json', 'idempotency-key': input.idempotencyKey },
      ...(signal ? { signal } : {}),
    }),
  read: (conversationId: string, lastReadSequence: string) =>
    envelope<{ lastReadSequence: string }>(
      `${ROOT}/conversations/${encodeURIComponent(conversationId)}/read`,
      json('POST', { lastReadSequence }),
    ),
  reopen: (conversationId: string) =>
    envelope<StorefrontConversationView>(
      `${ROOT}/conversations/${encodeURIComponent(conversationId)}/reopen`,
      json('POST'),
    ),
  updateContact: (details: ContactDetails) =>
    envelope<{ updated: true }>(`${ROOT}/contact`, json('PATCH', details)),
  orders: () => envelope<readonly ChatOrderSummaryItem[]>(`${ROOT}/orders`),
  submitFeedback: (conversationId: string, rating: ConversationFeedbackRating, note?: string) =>
    envelope<ConversationFeedbackView>(
      `${ROOT}/conversations/${encodeURIComponent(conversationId)}/feedback`,
      json('POST', { rating, ...(note ? { note } : {}) }),
    ),
  sendTyping: (conversationId: string, active: boolean) =>
    fetch(`${ROOT}/conversations/${encodeURIComponent(conversationId)}/typing`, {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ active }),
    }).catch(() => undefined),
};

type UploadAuthorization = {
  readonly id: string;
  readonly assetId: string;
  readonly upload: {
    readonly strategy: 'API_PROXY' | 'SIGNED_PUT';
    readonly url: string;
    readonly method: 'PUT';
    readonly headers: Readonly<Record<string, string>>;
    readonly expiresAt: string;
  };
};

async function checksum(file: File): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function uploadChatImage(
  conversationId: string,
  file: File,
  signal?: AbortSignal,
  onStatus?: (status: 'hashing' | 'uploading' | 'processing') => void,
): Promise<StorefrontAttachmentUploadView> {
  onStatus?.('hashing');
  const sha256 = await checksum(file);
  const authorization = await envelope<UploadAuthorization>(`${ROOT}/uploads`, {
    ...json('POST', {
      conversationId,
      fileName: file.name,
      mimeType: file.type,
      byteSize: file.size,
      sha256,
    }),
    ...(signal ? { signal } : {}),
  });
  onStatus?.('uploading');
  const uploadResponse = await fetch(authorization.upload.url, {
    method: authorization.upload.method,
    headers: authorization.upload.headers,
    body: file,
    ...(signal ? { signal } : {}),
    ...(authorization.upload.strategy === 'API_PROXY' ? { credentials: 'include' as const } : {}),
  });
  if (!uploadResponse.ok) throw await responseError(uploadResponse);
  onStatus?.('processing');
  let status = await envelope<StorefrontAttachmentUploadView>(
    `${ROOT}/uploads/${encodeURIComponent(authorization.id)}/complete`,
    { ...json('POST'), ...(signal ? { signal } : {}) },
  );
  for (
    let attempt = 0;
    attempt < 40 && ['PENDING', 'PROCESSING'].includes(status.status);
    attempt++
  ) {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(resolve, Math.min(1000 + attempt * 250, 3000));
      signal?.addEventListener(
        'abort',
        () => {
          window.clearTimeout(timer);
          reject(signal.reason);
        },
        { once: true },
      );
    });
    status = await envelope<StorefrontAttachmentUploadView>(
      `${ROOT}/uploads/${encodeURIComponent(authorization.id)}`,
      signal ? { signal } : undefined,
    );
  }
  if (status.status !== 'AVAILABLE')
    throw new ChatApiError(
      422,
      'ATTACHMENT_NOT_READY',
      status.status === 'REJECTED'
        ? 'The image was rejected during processing. Please choose another image.'
        : 'The image could not be prepared.',
    );
  return status;
}

export interface ChatTypingEvent {
  readonly conversationId: string;
  readonly sender: 'STAFF' | 'CONTACT';
  readonly name: string | null;
  readonly active: boolean;
  readonly expiresAt: string;
}

export async function streamChatEvents(input: {
  readonly cursor: string | null;
  readonly signal: AbortSignal;
  readonly onOpen?: () => void;
  readonly onEvent: (event: MessagingEvent) => void;
  readonly onTyping?: (event: ChatTypingEvent) => void;
}): Promise<void> {
  const query = input.cursor ? `?cursor=${encodeURIComponent(input.cursor)}` : '';
  const response = await fetch(`${ROOT}/events${query}`, {
    credentials: 'include',
    cache: 'no-store',
    headers: { accept: 'text/event-stream' },
    signal: input.signal,
  });
  if (!response.ok) throw await responseError(response);
  if (!response.body || !response.headers.get('content-type')?.startsWith('text/event-stream'))
    throw new ChatApiError(502, 'STREAM_UNAVAILABLE', 'Live updates are unavailable.');
  input.onOpen?.();
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  while (!input.signal.aborted) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += value;
    let boundary = /\r?\n\r?\n/.exec(buffer);
    while (boundary?.index !== undefined) {
      const block = buffer.slice(0, boundary.index);
      buffer = buffer.slice(boundary.index + boundary[0].length);
      const lines = block.split(/\r?\n/);
      const eventName = lines
        .find((line) => line.startsWith('event:'))
        ?.slice(6)
        .trim();
      const data = lines
        .find((line) => line.startsWith('data:'))
        ?.slice(5)
        .trim();
      if (data) {
        try {
          if (eventName === 'messaging.typing.v1') {
            input.onTyping?.(JSON.parse(data) as ChatTypingEvent);
          } else {
            input.onEvent(JSON.parse(data) as MessagingEvent);
          }
        } catch {
          // ignore malformed frame
        }
      }
      boundary = /\r?\n\r?\n/.exec(buffer);
    }
  }
}
