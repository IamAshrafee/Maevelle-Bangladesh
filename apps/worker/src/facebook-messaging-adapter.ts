import { randomUUID } from 'node:crypto';
import { isRetryableMetaCategory, MetaGraphError, MetaMessengerClient } from '@maevelle/core';
import type { DatabaseClient } from '@maevelle/database';
import * as facebook from '@maevelle/database/messaging';
import { completeMediaUploadSession, createMediaUploadSession } from '@maevelle/database/media';
import { createMediaObjectKey, sha256, type ObjectStoragePort } from '@maevelle/media';
import type { EncryptionKey } from '@maevelle/security';
import { isIP } from 'node:net';
import { lookup } from 'node:dns/promises';

import type { ChannelAdapter } from '@maevelle/database/messaging';

export interface FacebookWorkerConfig {
  readonly appId: string;
  readonly appSecret: string;
  readonly graphApiVersion: string;
  readonly oauthCallbackUrl: string;
  readonly requestTimeoutMs: number;
  readonly humanAgentEnabled?: boolean;
  readonly storefrontBaseUrl?: string;
}

function safeFailureMessage(error: MetaGraphError): string {
  if (error.category === 'AUTHENTICATION' || error.category === 'PERMISSION')
    return 'Facebook authorization must be renewed.';
  if (error.category === 'POLICY') {
    if (error.meta?.numericSubcode === 2018278)
      return 'The Facebook 24-hour customer-service reply window is closed.';
    if (error.meta?.numericSubcode === 1893063)
      return 'Meta temporarily restricted messaging for this Facebook Page.';
    return 'Facebook policy rejected this message.';
  }
  if (error.category === 'RECIPIENT')
    return 'This Facebook user cannot receive messages from the Page right now.';
  if (error.category === 'VALIDATION' && error.meta?.numericSubcode === 2018109)
    return 'The attachment exceeds Facebook size limits.';
  return 'Facebook rejected this message.';
}

function outcome(error: unknown) {
  if (!(error instanceof MetaGraphError))
    return { type: 'TRANSIENT_FAILURE' as const, code: 'META_ADAPTER_EXCEPTION' };
  if (error.category === 'UNKNOWN_OUTCOME') return { type: 'UNKNOWN' as const, code: error.code };
  if (isRetryableMetaCategory(error.category))
    return {
      type: 'TRANSIENT_FAILURE' as const,
      code: error.code,
      ...(error.retryAfter ? { retryAfter: error.retryAfter } : {}),
    };
  return {
    type: 'PERMANENT_FAILURE' as const,
    code: error.code,
    safeMessage: safeFailureMessage(error),
  };
}

export function createFacebookMessagingAdapter(input: {
  database: DatabaseClient;
  encryptionKey: EncryptionKey;
  storage: ObjectStoragePort;
  config: FacebookWorkerConfig;
  fetcher?: typeof fetch;
}): ChannelAdapter {
  return {
    kind: 'FACEBOOK',
    async deliver(command) {
      const client = new MetaMessengerClient(
        {
          ...input.config,
          onUsage: async (usage) => {
            await facebook.recordFacebookUsageSnapshot(input.database.db, {
              organizationId: command.organizationId,
              connectionId: command.connectionId,
              maxUsagePercent: usage.maxUsagePercent,
              estimatedTimeToRegainAccessMinutes: usage.estimatedTimeToRegainAccessMinutes,
              snapshot: usage as unknown as Record<string, unknown>,
            });
          },
        },
        input.fetcher,
      );
      let credential: Awaited<ReturnType<typeof facebook.loadFacebookCredential>> | undefined;
      let acceptedProviderMessageId: string | undefined;
      try {
        credential = await facebook.loadFacebookCredential(input.database.db, {
          connectionId: command.connectionId,
          encryptionKey: input.encryptionKey,
        });
        if (!['CONNECTED', 'LIMITED_PERMISSIONS'].includes(credential.status))
          return {
            type: 'PERMANENT_FAILURE',
            code: 'FACEBOOK_CONNECTION_UNAVAILABLE',
            safeMessage: 'Facebook connection is unavailable.',
          };
        if (credential.policyStatus === 'BLOCKED')
          return {
            type: 'TRANSIENT_FAILURE',
            code: 'META_POLICY_BLOCK',
            retryAfter: new Date(Date.now() + 15 * 60_000).toISOString(),
          };
        if (credential.rateLimitedUntil && credential.rateLimitedUntil > new Date())
          return {
            type: 'TRANSIENT_FAILURE',
            code: 'META_RATE_LIMITED',
            retryAfter: credential.rateLimitedUntil.toISOString(),
          };
        if (
          !credential.grantedScopes.includes('pages_messaging') ||
          !credential.pageTasks.includes('MESSAGING')
        )
          return {
            type: 'PERMANENT_FAILURE',
            code: 'FACEBOOK_MESSAGING_PERMISSION_MISSING',
            safeMessage: 'Facebook Page messaging permission must be renewed.',
          };
        if (
          !credential.webhookSubscriptionHealthy ||
          credential.routingStatus !== 'OWNER_CONFIRMED'
        )
          return {
            type: 'PERMANENT_FAILURE',
            code: 'FACEBOOK_ACTIVATION_INCOMPLETE',
            safeMessage: 'Facebook subscription and Conversation Routing review are incomplete.',
          };
        const context = await facebook.loadFacebookDeliveryContext(input.database.db, {
          organizationId: command.organizationId,
          connectionId: command.connectionId,
          messageId: command.messageId,
        });
        const now = Date.now();
        const standardOpen = context.eligibleUntil !== null && context.eligibleUntil.getTime() > now;
        // HUMAN_AGENT is strictly gated behind explicit App Review approval config
        // and restricted to human staff replies within 7 days of the last customer message.
        const useHumanAgent =
          !standardOpen &&
          input.config.humanAgentEnabled === true &&
          context.senderType === 'STAFF' &&
          context.lastInboundAt != null &&
          now - context.lastInboundAt.getTime() <= 7 * 24 * 60 * 60_000;
        if (!standardOpen && !useHumanAgent)
          return {
            type: 'PERMANENT_FAILURE',
            code: 'REPLY_WINDOW_CLOSED',
            safeMessage: 'The Facebook customer-service reply window is closed.',
          };
        const sendOptions = {
          ...(useHumanAgent
            ? { messagingType: 'MESSAGE_TAG' as const, tag: 'HUMAN_AGENT' as const }
            : { messagingType: 'RESPONSE' as const }),
          ...(context.replyToProviderMessageId
            ? { replyToMid: context.replyToProviderMessageId }
            : {}),
        };
        let sent: { messageId: string };
        if (context.productCard) {
          const card = context.productCard;
          const base = input.config.storefrontBaseUrl?.replace(/\/+$/u, '');
          const productUrl = base ? `${base}/products/${encodeURIComponent(card.slug)}` : null;
          const priceLabel = card.priceAmount
            ? `${card.currency === 'BDT' ? '৳' : `${card.currency} `}${Number(card.priceAmount).toLocaleString('en-BD')}`
            : 'Price on request';
          const stockLabel =
            card.inStock === false ? 'Out of stock' : card.inStock === true ? 'In stock' : null;
          const subtitle = [card.variantLabel, priceLabel, stockLabel]
            .filter(Boolean)
            .join(' · ');
          const postbackPayload = card.variantId
            ? `ORDER_PRODUCT:${card.productId}:${card.variantId}`
            : `ORDER_PRODUCT:${card.productId}`;
          if (productUrl && productUrl.startsWith('https://')) {
            const noteText = context.text?.trim();
            // Send staff note separately before the Generic Template card so typed
            // text is never silently dropped (Option A from audit plan).
            if (noteText && noteText !== card.title.trim()) {
              await client.sendText(
                credential.pageId,
                context.recipientId,
                noteText,
                credential.pageAccessToken,
                sendOptions,
              );
            }
            sent = await client.sendGenericTemplate(
              credential.pageId,
              context.recipientId,
              [
                {
                  title: card.title,
                  subtitle,
                  imageUrl: card.imageUrl,
                  defaultActionUrl: productUrl,
                  buttons: [
                    { type: 'web_url', url: productUrl, title: 'View Product' },
                    { type: 'postback', title: 'Order via Chat', payload: postbackPayload },
                  ],
                },
              ],
              credential.pageAccessToken,
              sendOptions,
            );
          } else {
            const fallbackText = [
              context.text?.trim(),
              card.title,
              subtitle,
              productUrl,
            ]
              .filter(Boolean)
              .join('\n');
            sent = await client.sendText(
              credential.pageId,
              context.recipientId,
              fallbackText,
              credential.pageAccessToken,
              sendOptions,
            );
          }
        } else if (context.attachment) {
          const metaType = context.attachment.kind.toLowerCase() as
            | 'image'
            | 'video'
            | 'audio'
            | 'file';
          let attachmentId: string | null = null;
          let usedCachedAttachment = false;
          if (context.attachment.mediaAssetId) {
            attachmentId = await facebook
              .getCachedMetaAttachmentId(input.database.db, {
                organizationId: command.organizationId,
                connectionId: command.connectionId,
                mediaAssetId: context.attachment.mediaAssetId,
              })
              .catch(() => null);
            usedCachedAttachment = Boolean(attachmentId);
          }
          const uploadFreshAttachment = async () => {
            const content = await input.storage.get(context.attachment!);
            if (!content) return null;
            const ext = EXTENSION_BY_MIME[context.attachment!.mimeType] ?? 'bin';
            const fileName = context.attachment!.fileName ?? `${metaType}.${ext}`;
            const freshId = await client.uploadAttachment(
              credential!.pageId,
              content,
              context.attachment!.mimeType,
              metaType,
              fileName,
              credential!.pageAccessToken,
            );
            if (context.attachment!.mediaAssetId) {
              await facebook
                .saveCachedMetaAttachmentId(input.database.db, {
                  organizationId: command.organizationId,
                  connectionId: command.connectionId,
                  mediaAssetId: context.attachment!.mediaAssetId,
                  providerAttachmentId: freshId,
                  attachmentType: metaType,
                  mimeType: context.attachment!.mimeType,
                })
                .catch(() => undefined);
            }
            return freshId;
          };
          if (!attachmentId) {
            attachmentId = await uploadFreshAttachment();
            if (!attachmentId)
              return {
                type: 'PERMANENT_FAILURE',
                code: 'ATTACHMENT_UNAVAILABLE',
                safeMessage: 'The private attachment is unavailable.',
              };
          }
          try {
            sent = await client.sendAttachment(
              credential.pageId,
              context.recipientId,
              attachmentId,
              credential.pageAccessToken,
              metaType,
              sendOptions,
            );
          } catch (sendError) {
            // If a cached Meta attachment_id expired or was deleted, invalidate, re-upload once, and retry.
            if (
              usedCachedAttachment &&
              context.attachment.mediaAssetId &&
              sendError instanceof MetaGraphError &&
              sendError.category === 'VALIDATION' &&
              sendError.meta?.numericCode === 100
            ) {
              await facebook
                .deleteCachedMetaAttachmentId(input.database.db, {
                  organizationId: command.organizationId,
                  connectionId: command.connectionId,
                  mediaAssetId: context.attachment.mediaAssetId,
                })
                .catch(() => undefined);
              const freshId = await uploadFreshAttachment();
              if (!freshId) throw sendError;
              sent = await client.sendAttachment(
                credential.pageId,
                context.recipientId,
                freshId,
                credential.pageAccessToken,
                metaType,
                sendOptions,
              );
            } else {
              throw sendError;
            }
          }
        } else if (context.text)
          sent = await client.sendText(
            credential.pageId,
            context.recipientId,
            context.text,
            credential.pageAccessToken,
            sendOptions,
          );
        else
          return {
            type: 'PERMANENT_FAILURE',
            code: 'MESSAGE_CONTENT_UNAVAILABLE',
            safeMessage: 'Message content is unavailable.',
          };
        acceptedProviderMessageId = sent.messageId;
        await facebook.recordFacebookSendSuccess(input.database.db, {
          organizationId: command.organizationId,
          connectionId: command.connectionId,
        });
        return { type: 'ACCEPTED', providerMessageId: sent.messageId };
      } catch (error) {
        if (acceptedProviderMessageId)
          return {
            type: 'UNKNOWN',
            code: 'POST_SEND_BOOKKEEPING_FAILED',
            reconciliationKey: acceptedProviderMessageId,
          };
        if (credential && error instanceof MetaGraphError)
          await facebook.recordFacebookProviderFailure(input.database.db, {
            organizationId: command.organizationId,
            connectionId: command.connectionId,
            category: error.category,
            code: error.code,
            ...(error.meta?.numericSubcode !== undefined
              ? { subcode: error.meta.numericSubcode }
              : {}),
            ...(error.meta?.retryAfterMs !== undefined
              ? { retryAfterMs: error.meta.retryAfterMs }
              : {}),
            message: error.message,
          });
        return outcome(error);
      }
    },
  };
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
function identifier(value: unknown): string | undefined {
  const item = record(value);
  return typeof item?.id === 'string' ? item.id : undefined;
}

function privateAddress(address: string): boolean {
  if (
    address === '::1' ||
    address === '0:0:0:0:0:0:0:1' ||
    address.startsWith('fc') ||
    address.startsWith('fd') ||
    address.startsWith('fe80:')
  )
    return true;
  if (isIP(address) !== 4) return false;
  const [a, b] = address.split('.').map(Number);
  return (
    a === 10 ||
    a === 127 ||
    a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b! >= 16 && b! <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b! >= 64 && b! <= 127) ||
    (a === 198 && (b === 18 || b === 19))
  );
}

async function validateRemoteUrl(value: string): Promise<URL> {
  const url = new URL(value);
  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !['.fbcdn.net', '.fbsbx.com', '.facebook.com', '.facebook.net', '.cdninstagram.com'].some(
      (suffix) => host.endsWith(suffix),
    )
  )
    throw new Error('UNSAFE_MEDIA_URL');
  const addresses = await lookup(url.hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some((entry) => privateAddress(entry.address)))
    throw new Error('UNSAFE_MEDIA_HOST');
  return url;
}

const EXTENSION_BY_MIME: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/ogg': 'ogg',
  'application/pdf': 'pdf',
};

const MEDIA_LIBRARY_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

async function fetchProviderMedia(
  value: string,
  fetcher: typeof fetch,
  maxBytes = 25 * 1024 * 1024,
): Promise<{ content: Buffer; mimeType: string }> {
  let url = await validateRemoteUrl(value);
  for (let redirect = 0; redirect <= 3; redirect++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    let response: Response;
    try {
      response = await fetcher(url, {
        redirect: 'manual',
        signal: controller.signal,
        headers: { accept: Object.keys(EXTENSION_BY_MIME).join(',') },
      });
    } finally {
      clearTimeout(timeout);
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      if (!location || redirect === 3) throw new Error('MEDIA_REDIRECT_REJECTED');
      url = await validateRemoteUrl(new URL(location, url).toString());
      continue;
    }
    if (!response.ok || !response.body) throw new Error('MEDIA_DOWNLOAD_FAILED');
    const declared = Number(response.headers.get('content-length') ?? 0);
    if (declared > maxBytes) throw new Error('MEDIA_TOO_LARGE');
    const mime = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() ?? '';
    if (!EXTENSION_BY_MIME[mime]) throw new Error('MEDIA_TYPE_UNSUPPORTED');
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      size += item.value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error('MEDIA_TOO_LARGE');
      }
      chunks.push(item.value);
    }
    return {
      content: Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))),
      mimeType: mime,
    };
  }
  throw new Error('MEDIA_DOWNLOAD_FAILED');
}

export async function importMetaProviderMedia(input: {
  database: DatabaseClient;
  storage: ObjectStoragePort;
  organizationId: string;
  url: string;
  fetcher: typeof fetch;
  kind?: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE' | 'STICKER';
  fileName?: string;
}): Promise<{
  mediaAssetId?: string;
  mimeType: string;
  fileName: string;
  byteSize: number;
  securityStatus: 'QUARANTINED' | 'AVAILABLE';
  storageLocator?: { provider: string; bucket: string; key: string };
}> {
  const maxBytes =
    input.kind === 'IMAGE' || input.kind === 'STICKER' ? 8 * 1024 * 1024 : 25 * 1024 * 1024;
  const downloaded = await fetchProviderMedia(input.url, input.fetcher, maxBytes);
  const ext = EXTENSION_BY_MIME[downloaded.mimeType] ?? 'bin';
  const resolvedName = input.fileName ?? `meta-${(input.kind ?? 'media').toLowerCase()}.${ext}`;
  const checksum = sha256(downloaded.content);

  // Store image/PDF assets through the Media library pipeline; store video,
  // audio, and GIF directly in private object storage so Sharp rendition jobs
  // are never handed unsupported formats.
  if (MEDIA_LIBRARY_MIMES.has(downloaded.mimeType)) {
    const session = await createMediaUploadSession(input.database.db, {
      organizationId: input.organizationId,
      uploadSource: 'API',
      originalFilename: resolvedName,
      declaredMimeType: downloaded.mimeType,
      declaredByteSize: downloaded.content.length,
      visibility: 'PRIVATE',
      storageProvider: input.storage.provider,
      bucket: input.storage.privateBucket,
      objectKey: (assetId, extension) =>
        createMediaObjectKey({
          organizationId: input.organizationId,
          assetId,
          extension,
          purpose: 'original',
        }),
      expiresAt: new Date(Date.now() + 15 * 60_000),
      maximumBytes: maxBytes,
    });
    await input.storage.put(
      { provider: session.provider, bucket: session.bucket, key: session.objectKey },
      downloaded.content,
      { contentType: downloaded.mimeType, checksumSha256: checksum },
    );
    await completeMediaUploadSession(input.database.db, {
      organizationId: input.organizationId,
      sessionId: session.id,
      actualByteSize: downloaded.content.length,
      actualContentType: downloaded.mimeType,
      checksumSha256: checksum,
    });
    return {
      mediaAssetId: session.assetId,
      mimeType: downloaded.mimeType,
      fileName: resolvedName,
      byteSize: downloaded.content.length,
      securityStatus: 'QUARANTINED',
    };
  }

  const objectKey = `messaging-media/${input.organizationId}/${randomUUID()}.${ext}`;
  await input.storage.put(
    { provider: input.storage.provider, bucket: input.storage.privateBucket, key: objectKey },
    downloaded.content,
    { contentType: downloaded.mimeType, checksumSha256: checksum },
  );
  return {
    mimeType: downloaded.mimeType,
    fileName: resolvedName,
    byteSize: downloaded.content.length,
    securityStatus: 'AVAILABLE',
    storageLocator: {
      provider: input.storage.provider,
      bucket: input.storage.privateBucket,
      key: objectKey,
    },
  };
}

export async function importMetaProviderImage(input: {
  database: DatabaseClient;
  storage: ObjectStoragePort;
  organizationId: string;
  url: string;
  fetcher: typeof fetch;
  fileName?: string;
}) {
  const result = await importMetaProviderMedia({
    ...input,
    kind: 'IMAGE',
    fileName: input.fileName ?? 'meta-image',
  });
  return {
    mediaAssetId: result.mediaAssetId!,
    mimeType: result.mimeType,
    fileName: result.fileName,
    byteSize: result.byteSize,
  };
}

/** Retries transient `REMOTE_ONLY` inbound Facebook media downloads (bounded). */
export async function retryPendingMetaAttachmentDownloads(input: {
  database: DatabaseClient;
  storage: ObjectStoragePort;
  fetcher?: typeof fetch;
  limit?: number;
}): Promise<number> {
  const pending = await facebook.listPendingRemoteMetaAttachments(
    input.database.db,
    input.limit ?? 10,
  );
  let recovered = 0;
  for (const item of pending) {
    if (item.kind === 'PROVIDER_SHARE') continue;
    try {
      const imported = await importMetaProviderMedia({
        database: input.database,
        storage: input.storage,
        organizationId: item.organizationId,
        url: item.sourceUrl,
        fetcher: input.fetcher ?? fetch,
        kind: item.kind,
        ...(item.fileName ? { fileName: item.fileName } : {}),
      });
      await facebook.recordMetaAttachmentDownloadResult(input.database.db, {
        id: item.id,
        organizationId: item.organizationId,
        ok: true,
        ...(imported.mediaAssetId ? { mediaAssetId: imported.mediaAssetId } : {}),
        mimeType: imported.mimeType,
        byteSize: imported.byteSize,
        fileName: imported.fileName,
        securityStatus: imported.securityStatus,
        ...(imported.storageLocator ? { storageLocator: imported.storageLocator } : {}),
      });
      recovered++;
    } catch (error) {
      const code =
        error instanceof Error ? error.message.slice(0, 100) : 'MEDIA_DOWNLOAD_FAILED';
      await facebook.recordMetaAttachmentDownloadResult(input.database.db, {
        id: item.id,
        organizationId: item.organizationId,
        ok: false,
        errorCode: code,
      });
    }
  }
  return recovered;
}

export async function processFacebookProviderEvents(
  database: DatabaseClient,
  workerId: string,
  limit = 20,
  media?: { storage: ObjectStoragePort; fetcher?: typeof fetch },
  profile?: { config: FacebookWorkerConfig; encryptionKey: EncryptionKey; fetcher?: typeof fetch },
): Promise<number> {
  let processed = 0;
  for (let index = 0; index < limit; index++) {
    const event = await facebook.claimFacebookProviderEvent(database.db, workerId);
    if (!event) break;
    try {
      const payload = event.payload;
      const senderId = identifier(payload.sender);
      const recipientId = identifier(payload.recipient);
      const providerTimestamp =
        typeof payload.timestamp === 'number' ? new Date(payload.timestamp) : undefined;
      const timestamp =
        providerTimestamp && Number.isFinite(providerTimestamp.getTime())
          ? providerTimestamp
          : event.receivedAt;
      if (event.eventType === 'MESSAGE') {
        const message = record(payload.message);
        const mid = typeof message?.mid === 'string' ? message.mid : undefined;
        if (!message || !mid || !senderId || !recipientId) {
          await facebook.completeFacebookProviderEvent(database.db, {
            id: event.id,
            leaseOwner: event.leaseOwner,
            attemptCount: event.attemptCount,
            outcome: 'FAILED_FINAL',
            errorCode: 'MALFORMED_MESSAGE',
          });
          processed++;
          continue;
        }
        if (message.is_deleted === true) {
          const applied = await facebook.applyFacebookMessageDeleted(database.db, {
            organizationId: event.organizationId,
            connectionId: event.connectionId,
            messageId: mid,
            occurredAt: timestamp,
          });
          await facebook.completeFacebookProviderEvent(database.db, {
            id: event.id,
            leaseOwner: event.leaseOwner,
            attemptCount: event.attemptCount,
            outcome: !applied && event.attemptCount < 2 ? 'RETRY' : 'PROCESSED',
            ...(!applied && event.attemptCount < 2 ? { errorCode: 'TARGET_MESSAGE_PENDING' } : {}),
          });
          processed++;
          continue;
        }
        const outgoing = senderId === event.pageId && recipientId !== senderId;
        if (message.is_echo === true && !outgoing) {
          await facebook.completeFacebookProviderEvent(database.db, {
            id: event.id,
            leaseOwner: event.leaseOwner,
            attemptCount: event.attemptCount,
            outcome: 'IGNORED',
          });
          processed++;
          continue;
        }
        const reply = {
          organizationId: event.organizationId,
          connectionId: event.connectionId,
          providerMessageId: mid,
        };
        if (outgoing && (await facebook.reconcileFacebookEcho(database.db, reply))) {
          await facebook.completeFacebookProviderEvent(database.db, {
            id: event.id,
            leaseOwner: event.leaseOwner,
            attemptCount: event.attemptCount,
            outcome: 'PROCESSED',
          });
          processed++;
          continue;
        }
        const attachments = Array.isArray(message.attachments)
          ? await Promise.all(
              message.attachments.map(async (item) => {
                const attachment = record(item);
                const providerPayload = record(attachment?.payload);
                const type = attachment?.type;
                const kind =
                  type === 'image'
                    ? providerPayload?.sticker_id
                      ? 'STICKER'
                      : 'IMAGE'
                    : type === 'audio'
                      ? 'AUDIO'
                      : type === 'video'
                        ? 'VIDEO'
                        : type === 'file'
                          ? 'FILE'
                          : 'PROVIDER_SHARE';
                const base = {
                  kind: kind as 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE' | 'STICKER' | 'PROVIDER_SHARE',
                  ...(typeof providerPayload?.url === 'string'
                    ? { sourceUrl: providerPayload.url }
                    : {}),
                  ...(typeof providerPayload?.sticker_id === 'number'
                    ? { externalId: String(providerPayload.sticker_id) }
                    : {}),
                };
                // Download images/stickers inline through the Media library; leave
                // large video/audio/file attachments for retryPendingMetaAttachmentDownloads()
                // so webhook processing stays fast and private storage locators are saved cleanly.
                if (
                  (kind === 'IMAGE' || kind === 'STICKER') &&
                  typeof providerPayload?.url === 'string' &&
                  media
                )
                  try {
                    const imported = await importMetaProviderMedia({
                      database,
                      storage: media.storage,
                      organizationId: event.organizationId,
                      url: providerPayload.url,
                      fetcher: media.fetcher ?? fetch,
                      kind,
                      fileName: `facebook-${kind.toLowerCase()}`,
                    });
                    if (!imported.mediaAssetId) return base;
                    return {
                      ...base,
                      mediaAssetId: imported.mediaAssetId,
                      mimeType: imported.mimeType,
                      fileName: imported.fileName,
                      byteSize: imported.byteSize,
                    };
                  } catch {
                    // Left as REMOTE_ONLY so retryPendingMetaAttachmentDownloads() can retry with tracking.
                    return base;
                  }
                return base;
              }),
            )
          : [];
        if (outgoing) {
          const inserted = await facebook.ingestFacebookNativeReply(database.db, {
            organizationId: reply.organizationId,
            connectionId: reply.connectionId,
            messageId: mid,
            recipientId,
            text: typeof message.text === 'string' ? message.text : null,
            providerCreatedAt: timestamp,
            attachments,
            ...(typeof message.app_id === 'string' || typeof message.app_id === 'number'
              ? { sourceAppId: String(message.app_id) }
              : {}),
          });
          if (!inserted) await facebook.reconcileFacebookEcho(database.db, reply);
          await facebook.completeFacebookProviderEvent(database.db, {
            id: event.id,
            leaseOwner: event.leaseOwner,
            attemptCount: event.attemptCount,
            outcome: 'PROCESSED',
          });
          processed++;
          continue;
        }
        const quickReply = record(message.quick_reply);
        const replyTo = record(message.reply_to);
        const isStandby = payload.__metaStandby === true;
        const facebookContext: Record<string, unknown> = {
          ...(quickReply && typeof quickReply.payload === 'string'
            ? { quickReplyPayload: quickReply.payload }
            : {}),
          ...(replyTo && typeof replyTo.mid === 'string' ? { replyToMid: replyTo.mid } : {}),
          ...(isStandby ? { channel: 'STANDBY' } : {}),
        };
        const ingested = await facebook.ingestFacebookMessage(database.db, {
          organizationId: event.organizationId,
          connectionId: event.connectionId,
          senderId,
          messageId: mid,
          text: typeof message.text === 'string' ? message.text : null,
          providerCreatedAt: timestamp,
          attachments,
          structuredPayload: Object.keys(facebookContext).length
            ? { facebook: facebookContext }
            : {},
          ...(Object.keys(facebookContext).length ? { messageMetadata: facebookContext } : {}),
        });
        if (ingested.needsProfileLookup && profile) {
          try {
            const cred = await facebook.loadFacebookCredential(database.db, {
              connectionId: event.connectionId,
              encryptionKey: profile.encryptionKey,
            });
            const profileClient = new MetaMessengerClient(
              {
                ...profile.config,
                onUsage: async (usage) => {
                  await facebook.recordFacebookUsageSnapshot(database.db, {
                    organizationId: event.organizationId,
                    connectionId: event.connectionId,
                    maxUsagePercent: usage.maxUsagePercent,
                    estimatedTimeToRegainAccessMinutes: usage.estimatedTimeToRegainAccessMinutes,
                    snapshot: usage as unknown as Record<string, unknown>,
                  });
                },
              },
              profile.fetcher,
            );
            const userProfile = await profileClient.getUserProfile(senderId, cred.pageAccessToken);
            if (userProfile) {
              await facebook.updateFacebookContactProfile(database.db, {
                organizationId: event.organizationId,
                connectionId: event.connectionId,
                senderId,
                displayName: userProfile.displayName,
                avatarUrl: userProfile.profilePicUrl,
              });
            }
          } catch {
            // Profile enrichment is best-effort and must never fail message ingestion.
          }
        }
        await facebook.completeFacebookProviderEvent(database.db, {
          id: event.id,
          leaseOwner: event.leaseOwner,
          attemptCount: event.attemptCount,
          outcome: 'PROCESSED',
        });
      } else if (event.eventType === 'POSTBACK') {
        const postback = record(payload.postback);
        const mid = typeof postback?.mid === 'string' ? postback.mid : `postback:${event.id}`;
        if (!senderId || !postback) {
          await facebook.completeFacebookProviderEvent(database.db, {
            id: event.id,
            leaseOwner: event.leaseOwner,
            attemptCount: event.attemptCount,
            outcome: 'FAILED_FINAL',
            errorCode: 'MALFORMED_POSTBACK',
          });
        } else {
          const postbackMeta = {
            postbackPayload: typeof postback.payload === 'string' ? postback.payload : null,
          };
          await facebook.ingestFacebookMessage(database.db, {
            organizationId: event.organizationId,
            connectionId: event.connectionId,
            senderId,
            messageId: mid,
            text:
              (typeof postback.title === 'string' && postback.title.trim()) ||
              'Customer tapped a chat button.',
            providerCreatedAt: timestamp,
            structuredPayload: { facebook: postbackMeta },
            messageMetadata: postbackMeta,
          });
          const referral = record(postback.referral);
          if (referral) {
            await facebook.applyFacebookReferralEvent(database.db, {
              organizationId: event.organizationId,
              connectionId: event.connectionId,
              senderId,
              referral,
              occurredAt: timestamp,
              source: 'POSTBACK',
            });
          }
          await facebook.completeFacebookProviderEvent(database.db, {
            id: event.id,
            leaseOwner: event.leaseOwner,
            attemptCount: event.attemptCount,
            outcome: 'PROCESSED',
          });
        }
      } else if (event.eventType === 'REACTION' && senderId) {
        const reaction = record(payload.reaction);
        const mid = typeof reaction?.mid === 'string' ? reaction.mid : undefined;
        const action =
          reaction?.action === 'react' || reaction?.action === 'unreact'
            ? reaction.action
            : undefined;
        if (mid && action) {
          const applied = await facebook.applyFacebookReactionEvent(database.db, {
            organizationId: event.organizationId,
            connectionId: event.connectionId,
            senderId,
            messageId: mid,
            action,
            emoji: typeof reaction?.emoji === 'string' ? reaction.emoji : null,
            reaction: typeof reaction?.reaction === 'string' ? reaction.reaction : null,
            occurredAt: timestamp,
          });
          await facebook.completeFacebookProviderEvent(database.db, {
            id: event.id,
            leaseOwner: event.leaseOwner,
            attemptCount: event.attemptCount,
            outcome: !applied && event.attemptCount < 2 ? 'RETRY' : 'PROCESSED',
            ...(!applied && event.attemptCount < 2 ? { errorCode: 'TARGET_MESSAGE_PENDING' } : {}),
          });
        } else {
          await facebook.completeFacebookProviderEvent(database.db, {
            id: event.id,
            leaseOwner: event.leaseOwner,
            attemptCount: event.attemptCount,
            outcome: 'IGNORED',
          });
        }
      } else if (event.eventType === 'MESSAGE_EDIT') {
        const edit = record(payload.message_edit);
        const mid = typeof edit?.mid === 'string' ? edit.mid : undefined;
        const text = typeof edit?.text === 'string' ? edit.text : undefined;
        if (mid && text) {
          const applied = await facebook.applyFacebookMessageEdit(database.db, {
            organizationId: event.organizationId,
            connectionId: event.connectionId,
            messageId: mid,
            newText: text,
            editNumber: typeof edit?.num_edit === 'number' ? edit.num_edit : 1,
            occurredAt: timestamp,
          });
          await facebook.completeFacebookProviderEvent(database.db, {
            id: event.id,
            leaseOwner: event.leaseOwner,
            attemptCount: event.attemptCount,
            outcome: !applied && event.attemptCount < 2 ? 'RETRY' : 'PROCESSED',
            ...(!applied && event.attemptCount < 2 ? { errorCode: 'TARGET_MESSAGE_PENDING' } : {}),
          });
        } else {
          await facebook.completeFacebookProviderEvent(database.db, {
            id: event.id,
            leaseOwner: event.leaseOwner,
            attemptCount: event.attemptCount,
            outcome: 'IGNORED',
          });
        }
      } else if ((event.eventType === 'REFERRAL' || event.eventType === 'OPTIN') && senderId) {
        const referral =
          event.eventType === 'REFERRAL' ? record(payload.referral) : record(payload.optin);
        if (referral) {
          await facebook.applyFacebookReferralEvent(database.db, {
            organizationId: event.organizationId,
            connectionId: event.connectionId,
            senderId,
            referral,
            occurredAt: timestamp,
            source: event.eventType === 'REFERRAL' ? 'REFERRAL' : 'OPTIN',
          });
          await facebook.completeFacebookProviderEvent(database.db, {
            id: event.id,
            leaseOwner: event.leaseOwner,
            attemptCount: event.attemptCount,
            outcome: 'PROCESSED',
          });
        } else {
          await facebook.completeFacebookProviderEvent(database.db, {
            id: event.id,
            leaseOwner: event.leaseOwner,
            attemptCount: event.attemptCount,
            outcome: 'IGNORED',
          });
        }
      } else if (event.eventType === 'DELIVERY') {
        const delivery = record(payload.delivery);
        const mids = Array.isArray(delivery?.mids)
          ? delivery.mids.filter((mid): mid is string => typeof mid === 'string')
          : [];
        const watermarkMs = typeof delivery?.watermark === 'number' ? delivery.watermark : undefined;
        const watermarkDate =
          watermarkMs !== undefined && Number.isFinite(new Date(watermarkMs).getTime())
            ? new Date(watermarkMs)
            : undefined;
        if (mids.length) {
          await facebook.applyFacebookReceipt(database.db, {
            organizationId: event.organizationId,
            connectionId: event.connectionId,
            providerMessageIds: mids,
            state: 'DELIVERED',
            occurredAt: watermarkDate ?? timestamp,
          });
        }
        if (watermarkDate && senderId) {
          await facebook.applyFacebookDeliveryWatermark(database.db, {
            organizationId: event.organizationId,
            connectionId: event.connectionId,
            recipientId: senderId,
            occurredAt: watermarkDate,
          });
        }
        await facebook.completeFacebookProviderEvent(database.db, {
          id: event.id,
          leaseOwner: event.leaseOwner,
          attemptCount: event.attemptCount,
          outcome: 'PROCESSED',
        });
      } else if (event.eventType === 'READ' && senderId) {
        const read = record(payload.read);
        const watermarkMs = typeof read?.watermark === 'number' ? read.watermark : undefined;
        const watermarkDate =
          watermarkMs !== undefined && Number.isFinite(new Date(watermarkMs).getTime())
            ? new Date(watermarkMs)
            : timestamp;
        await facebook.applyFacebookReadWatermark(database.db, {
          organizationId: event.organizationId,
          connectionId: event.connectionId,
          recipientId: senderId,
          occurredAt: watermarkDate,
        });
        await facebook.completeFacebookProviderEvent(database.db, {
          id: event.id,
          leaseOwner: event.leaseOwner,
          attemptCount: event.attemptCount,
          outcome: 'PROCESSED',
        });
      } else if (event.eventType === 'HANDOVER' && senderId) {
        const pass = record(payload.pass_thread_control);
        const take = record(payload.take_thread_control);
        const req = record(payload.request_thread_control);
        const active = pass ?? take ?? req;
        const eventKind = pass
          ? 'PASS_THREAD_CONTROL'
          : take
            ? 'TAKE_THREAD_CONTROL'
            : req
              ? 'REQUEST_THREAD_CONTROL'
              : undefined;
        if (active && eventKind) {
          const strId = (v: unknown) =>
            typeof v === 'string' || typeof v === 'number' ? String(v) : null;
          await facebook.applyFacebookHandoverEvent(database.db, {
            organizationId: event.organizationId,
            connectionId: event.connectionId,
            senderId,
            eventKind,
            newOwnerAppId: strId(active.new_owner_app_id),
            previousOwnerAppId: strId(active.previous_owner_app_id),
            requestedOwnerAppId: strId(active.requested_owner_app_id),
            metadata: typeof active.metadata === 'string' ? active.metadata : null,
            occurredAt: timestamp,
          });
          await facebook.completeFacebookProviderEvent(database.db, {
            id: event.id,
            leaseOwner: event.leaseOwner,
            attemptCount: event.attemptCount,
            outcome: 'PROCESSED',
          });
        } else {
          await facebook.completeFacebookProviderEvent(database.db, {
            id: event.id,
            leaseOwner: event.leaseOwner,
            attemptCount: event.attemptCount,
            outcome: 'IGNORED',
          });
        }
      } else if (event.eventType === 'POLICY_ENFORCEMENT') {
        const enforcement = record(payload.policy_enforcement);
        const action = enforcement?.action;
        if (action === 'warning' || action === 'block' || action === 'unblock') {
          await facebook.applyFacebookPolicyEnforcement(database.db, {
            organizationId: event.organizationId,
            connectionId: event.connectionId,
            action,
            reason: typeof enforcement?.reason === 'string' ? enforcement.reason : null,
            occurredAt: timestamp,
          });
          await facebook.completeFacebookProviderEvent(database.db, {
            id: event.id,
            leaseOwner: event.leaseOwner,
            attemptCount: event.attemptCount,
            outcome: 'PROCESSED',
          });
        } else {
          await facebook.completeFacebookProviderEvent(database.db, {
            id: event.id,
            leaseOwner: event.leaseOwner,
            attemptCount: event.attemptCount,
            outcome: 'IGNORED',
          });
        }
      } else
        await facebook.completeFacebookProviderEvent(database.db, {
          id: event.id,
          leaseOwner: event.leaseOwner,
          attemptCount: event.attemptCount,
          outcome: 'IGNORED',
        });
    } catch (error) {
      await facebook.completeFacebookProviderEvent(database.db, {
        id: event.id,
        leaseOwner: event.leaseOwner,
        attemptCount: event.attemptCount,
        outcome: event.attemptCount >= event.maxAttempts ? 'FAILED_FINAL' : 'RETRY',
        errorCode: error instanceof Error ? error.name : 'PROCESSING_FAILED',
      });
    }
    processed++;
  }
  return processed;
}

export async function processFacebookHistoricalSyncs(input: {
  database: DatabaseClient;
  workerId: string;
  encryptionKey: EncryptionKey;
  config: FacebookWorkerConfig;
  fetcher?: typeof fetch;
}): Promise<number> {
  const job = await facebook.claimFacebookSyncJob(input.database.db, input.workerId);
  if (!job) return 0;
  const client = new MetaMessengerClient(
    {
      ...input.config,
      onUsage: async (usage) => {
        await facebook.recordFacebookUsageSnapshot(input.database.db, {
          organizationId: job.organizationId,
          connectionId: job.connectionId,
          maxUsagePercent: usage.maxUsagePercent,
          estimatedTimeToRegainAccessMinutes: usage.estimatedTimeToRegainAccessMinutes,
          snapshot: usage as unknown as Record<string, unknown>,
        });
      },
    },
    input.fetcher,
  );
  try {
    const credential = await facebook.loadFacebookCredential(input.database.db, {
      connectionId: job.connectionId,
      encryptionKey: input.encryptionKey,
    });
    const missingHistoryScope = facebook.FACEBOOK_REQUIRED_SCOPES.find(
      (scope) => !credential.grantedScopes.includes(scope),
    );
    if (missingHistoryScope) {
      await facebook.failFacebookSyncJob(
        input.database.db,
        job,
        `MISSING_${missingHistoryScope.toUpperCase()}`,
        false,
        true,
      );
      return 1;
    }
    let cursor = job.cursor ?? {};
    let conversationId = cursor.conversationId;
    let participantId = cursor.participantId;
    let participantName = cursor.participantName ?? null;
    let pendingConversations = [...(cursor.pendingConversations ?? [])];
    let importedConversations = 0;
    if (!conversationId) {
      if (pendingConversations.length === 0) {
        const page = await client.listConversations(
          credential.pageId,
          credential.pageAccessToken,
          cursor.conversationAfter,
          10,
        );
        pendingConversations = page.conversations.flatMap((candidate) => {
          const participant = candidate.participants.find(
            (person) => person.id !== credential.pageId,
          );
          if (!participant) return [];
          return [
            {
              id: candidate.id,
              participantId: participant.id,
              participantName: participant.name,
            },
          ];
        });
        if (pendingConversations.length === 0) {
          await facebook.advanceFacebookSyncJob(input.database.db, {
            id: job.id,
            leaseOwner: job.leaseOwner,
            cursor: page.nextCursor ? { conversationAfter: page.nextCursor } : null,
            complete: !page.nextCursor,
          });
          return 1;
        }
        cursor = {
          ...(page.nextCursor ? { conversationAfter: page.nextCursor } : { endAfterCurrent: true }),
          pendingConversations,
        };
      }
      const [next, ...remaining] = pendingConversations;
      conversationId = next!.id;
      participantId = next!.participantId;
      participantName = next!.participantName;
      pendingConversations = remaining;
      importedConversations = 1;
      cursor = {
        ...cursor,
        conversationId,
        participantId,
        participantName,
        pendingConversations,
      };
    }
    const messages = await client.listConversationMessages(
      conversationId!,
      credential.pageAccessToken,
      cursor.messageAfter,
    );
    let importedMessages = 0;
    let duplicateMessages = 0;
    let reconciliationRequired = false;
    for (const message of [...messages.messages].sort((left, right) =>
      left.createdAt.localeCompare(right.createdAt),
    )) {
      if (
        !participantId ||
        (message.fromId !== participantId && message.fromId !== credential.pageId)
      )
        continue;
      const providerCreatedAt = new Date(message.createdAt);
      if (!Number.isFinite(providerCreatedAt.getTime())) continue;
      const attachments = message.attachments.map((attachment) => ({
        kind: (attachment.mimeType?.startsWith('image/')
          ? 'IMAGE'
          : attachment.mimeType?.startsWith('audio/')
            ? 'AUDIO'
            : attachment.mimeType?.startsWith('video/')
              ? 'VIDEO'
              : 'FILE') as 'IMAGE' | 'AUDIO' | 'VIDEO' | 'FILE',
        ...(attachment.id ? { externalId: attachment.id } : {}),
        ...(attachment.mimeType ? { mimeType: attachment.mimeType } : {}),
        ...(attachment.url ? { sourceUrl: attachment.url } : {}),
      }));
      try {
        const inserted = await facebook.ingestHistoricalFacebookMessage(input.database.db, {
          organizationId: job.organizationId,
          connectionId: job.connectionId,
          senderId: participantId,
          displayName: participantName,
          fromPage: message.fromId === credential.pageId,
          messageId: message.id,
          text:
            message.text ?? (attachments.length ? null : '[Message content unavailable from Meta]'),
          providerCreatedAt,
          providerConversationId: conversationId!,
          ...(attachments.length ? { attachments } : {}),
        });
        if (inserted) importedMessages++;
        else duplicateMessages++;
      } catch (error) {
        if (!(error instanceof facebook.MetaReplyPendingError) || error.sendInProgress) throw error;
        reconciliationRequired = true;
      }
    }
    const diagnostics = reconciliationRequired
      ? { errorCode: 'META_REPLY_RECONCILIATION_REQUIRED' }
      : {};
    if (messages.nextCursor)
      await facebook.advanceFacebookSyncJob(input.database.db, {
        id: job.id,
        leaseOwner: job.leaseOwner,
        ...diagnostics,
        cursor: { ...cursor, messageAfter: messages.nextCursor },
        importedConversations,
        importedMessages,
        duplicateMessages,
      });
    else if (pendingConversations.length > 0)
      await facebook.advanceFacebookSyncJob(input.database.db, {
        id: job.id,
        leaseOwner: job.leaseOwner,
        ...diagnostics,
        cursor: {
          ...(cursor.conversationAfter
            ? { conversationAfter: cursor.conversationAfter }
            : { endAfterCurrent: true }),
          pendingConversations,
        },
        importedConversations,
        importedMessages,
        duplicateMessages,
      });
    else if (cursor.endAfterCurrent)
      await facebook.advanceFacebookSyncJob(input.database.db, {
        id: job.id,
        leaseOwner: job.leaseOwner,
        ...diagnostics,
        cursor: null,
        importedConversations,
        importedMessages,
        duplicateMessages,
        complete: true,
      });
    else
      await facebook.advanceFacebookSyncJob(input.database.db, {
        id: job.id,
        leaseOwner: job.leaseOwner,
        ...diagnostics,
        cursor: cursor.conversationAfter ? { conversationAfter: cursor.conversationAfter } : null,
        importedConversations,
        importedMessages,
        duplicateMessages,
      });
    return 1;
  } catch (error) {
    if (error instanceof facebook.MetaReplyPendingError) {
      await facebook.failFacebookSyncJob(input.database.db, job, error.name, true);
      return 1;
    }
    const graph = error instanceof MetaGraphError ? error : undefined;
    if (graph)
      await facebook.recordFacebookProviderFailure(input.database.db, {
        organizationId: job.organizationId,
        connectionId: job.connectionId,
        category: graph.category,
        code: graph.code,
      });
    await facebook.failFacebookSyncJob(
      input.database.db,
      job,
      graph?.code ?? 'SYNC_FAILED',
      Boolean(graph && ['RATE_LIMIT', 'TEMPORARY'].includes(graph.category)),
      Boolean(graph && ['AUTHENTICATION', 'PERMISSION'].includes(graph.category)),
    );
    return 1;
  }
}
