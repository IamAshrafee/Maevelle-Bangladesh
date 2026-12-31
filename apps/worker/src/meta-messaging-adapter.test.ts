import { afterEach, describe, expect, it, vi } from 'vitest';

import { MetaGraphError, MetaMessengerClient } from '@maevelle/core';
import type { DatabaseClient } from '@maevelle/database';
import * as messaging from '@maevelle/database/messaging';
import type { ObjectStoragePort } from '@maevelle/media';

import {
  createFacebookMessagingAdapter,
  processFacebookProviderEvents,
} from './facebook-messaging-adapter.js';
import {
  createInstagramMessagingAdapter,
  processInstagramProviderEvents,
} from './instagram-messaging-adapter.js';

const facebook = messaging;
const instagram = messaging;
const database = { db: {} } as DatabaseClient;

const encryptionKey = { id: 'test-key', value: new Uint8Array(32) };
const storage = {
  provider: 'test',
  privateBucket: 'private',
  publicBucket: 'public',
} as ObjectStoragePort;
const config = {
  appId: 'app-1',
  appSecret: 'secret-secret-secret',
  graphApiVersion: 'v26.0',
  oauthCallbackUrl: 'https://example.test/callback',
  requestTimeoutMs: 1_000,
};
const command = {
  intentId: crypto.randomUUID(),
  organizationId: crypto.randomUUID(),
  messageId: crypto.randomUUID(),
  connectionId: crypto.randomUUID(),
  providerRequestKey: `message:${crypto.randomUUID()}`,
  text: 'Hello',
};

afterEach(() => vi.restoreAllMocks());

describe('Meta messaging delivery ambiguity', () => {
  it('does not retry Facebook after provider acceptance when success bookkeeping fails', async () => {
    vi.spyOn(facebook, 'loadFacebookCredential').mockResolvedValue({
      organizationId: command.organizationId,
      pageId: 'page-1',
      pageName: 'Page',
      pageAccessToken: 'page-token',
      graphApiVersion: 'v26.0',
      status: 'CONNECTED',
      grantedScopes: ['pages_messaging'],
      pageTasks: ['MESSAGING'],
      webhookSubscriptionHealthy: true,
      routingStatus: 'OWNER_CONFIRMED',
      lastInboundAt: new Date(),
    });
    vi.spyOn(facebook, 'loadFacebookDeliveryContext').mockResolvedValue({
      recipientId: 'psid-1',
      eligibleUntil: new Date(Date.now() + 60_000),
      text: 'Hello',
      attachment: null,
    });
    vi.spyOn(MetaMessengerClient.prototype, 'sendText').mockResolvedValue({
      recipientId: 'psid-1',
      messageId: 'mid.accepted',
    });
    vi.spyOn(facebook, 'recordFacebookSendSuccess').mockRejectedValue(
      new Error('database unavailable'),
    );

    await expect(
      createFacebookMessagingAdapter({ database, encryptionKey, storage, config }).deliver(command),
    ).resolves.toEqual({
      type: 'UNKNOWN',
      code: 'POST_SEND_BOOKKEEPING_FAILED',
      reconciliationKey: 'mid.accepted',
    });
  });

  it('does not retry Instagram after provider acceptance when success bookkeeping fails', async () => {
    vi.spyOn(instagram, 'loadInstagramCredential').mockResolvedValue({
      organizationId: command.organizationId,
      instagramAccountId: 'ig-1',
      pageId: 'page-1',
      displayName: 'Instagram',
      graphApiVersion: 'v26.0',
      status: 'CONNECTED',
      grantedScopes: ['instagram_manage_messages'],
      pageTasks: ['MESSAGING'],
      webhookSubscriptionHealthy: true,
      pageAccessToken: 'page-token',
    });
    vi.spyOn(instagram, 'loadInstagramDeliveryContext').mockResolvedValue({
      recipientId: 'igsid-1',
      eligibleUntil: new Date(Date.now() + 60_000),
      text: 'Hello',
      attachment: null,
    });
    vi.spyOn(MetaMessengerClient.prototype, 'sendInstagramText').mockResolvedValue({
      recipientId: 'igsid-1',
      messageId: 'ig-mid.accepted',
    });
    vi.spyOn(instagram, 'recordInstagramSendSuccess').mockRejectedValue(
      new Error('database unavailable'),
    );

    await expect(
      createInstagramMessagingAdapter({ database, encryptionKey, storage, config }).deliver(
        command,
      ),
    ).resolves.toEqual({
      type: 'UNKNOWN',
      code: 'POST_SEND_BOOKKEEPING_FAILED',
      reconciliationKey: 'ig-mid.accepted',
    });
  });
});

it.each(['Facebook', 'Instagram'] as const)(
  'processes a titleless %s postback using the original receipt time',
  async (channel) => {
    const receivedAt = new Date('2026-01-02T10:00:00.000Z');
    const event = {
      id: '1',
      organizationId: command.organizationId,
      connectionId: command.connectionId,
      pageId: 'account',
      accountId: 'account',
      eventType: 'POSTBACK',
      payload: { sender: { id: 'customer' }, postback: { payload: 'START' } },
      receivedAt,
      attemptCount: 2,
      maxAttempts: 5,
      leaseOwner: 'worker',
    };
    const facebookChannel = channel === 'Facebook';
    const claim = facebookChannel
      ? vi.spyOn(facebook, 'claimFacebookProviderEvent').mockResolvedValueOnce(event)
      : vi.spyOn(instagram, 'claimInstagramProviderEvent').mockResolvedValueOnce(event);
    const ingest = facebookChannel
      ? vi.spyOn(facebook, 'ingestFacebookMessage').mockResolvedValue()
      : vi.spyOn(instagram, 'ingestInstagramMessage').mockResolvedValue();
    const complete = facebookChannel
      ? vi.spyOn(facebook, 'completeFacebookProviderEvent').mockResolvedValue()
      : vi.spyOn(instagram, 'completeInstagramProviderEvent').mockResolvedValue();
    const process = facebookChannel
      ? processFacebookProviderEvents
      : processInstagramProviderEvents;
    await expect(process(database, 'worker', 1)).resolves.toBe(1);
    expect(claim).toHaveBeenCalledOnce();
    expect(ingest).toHaveBeenCalledWith(
      database.db,
      expect.objectContaining({
        senderId: 'customer',
        text: 'Customer tapped a chat button.',
        providerCreatedAt: receivedAt,
      }),
    );
    expect(complete).toHaveBeenCalledWith(
      database.db,
      expect.objectContaining({ outcome: 'PROCESSED' }),
    );
  },
);

it.each(['Facebook', 'Instagram'] as const)(
  'routes a %s business reply to outbound sync and keeps known staff sends on the existing row',
  async (channel) => {
    const receivedAt = new Date('2026-01-02T10:00:00.000Z');
    const event = {
      id: '1',
      organizationId: command.organizationId,
      connectionId: command.connectionId,
      pageId: 'account',
      accountId: 'account',
      eventType: 'MESSAGE',
      payload: {
        sender: { id: 'account' },
        recipient: { id: 'customer' },
        message: {
          mid: 'mid.native',
          text: 'Native reply',
          ...(channel === 'Facebook' ? { is_echo: true, app_id: 'native-app' } : { is_self: true }),
          attachments: [{ type: 'image', payload: { url: 'https://media.example.test/image' } }],
        },
      },
      receivedAt,
      attemptCount: 1,
      maxAttempts: 8,
      leaseOwner: 'worker',
    };
    const facebookChannel = channel === 'Facebook';
    if (facebookChannel) vi.spyOn(facebook, 'claimFacebookProviderEvent').mockResolvedValue(event);
    else vi.spyOn(instagram, 'claimInstagramProviderEvent').mockResolvedValue(event);
    const reconcile = facebookChannel
      ? vi
          .spyOn(facebook, 'reconcileFacebookEcho')
          .mockResolvedValueOnce(false)
          .mockResolvedValueOnce(true)
      : vi
          .spyOn(instagram, 'reconcileInstagramEcho')
          .mockResolvedValueOnce(false)
          .mockResolvedValueOnce(true);
    const ingest = facebookChannel
      ? vi.spyOn(facebook, 'ingestFacebookNativeReply').mockResolvedValue(true)
      : vi.spyOn(instagram, 'ingestInstagramNativeReply').mockResolvedValue(true);
    const complete = facebookChannel
      ? vi.spyOn(facebook, 'completeFacebookProviderEvent').mockResolvedValue()
      : vi.spyOn(instagram, 'completeInstagramProviderEvent').mockResolvedValue();
    const process = facebookChannel
      ? processFacebookProviderEvents
      : processInstagramProviderEvents;

    await expect(process(database, 'worker', 2)).resolves.toBe(2);
    expect(reconcile).toHaveBeenCalledTimes(2);
    expect(ingest).toHaveBeenCalledExactlyOnceWith(
      database.db,
      expect.objectContaining({
        messageId: 'mid.native',
        recipientId: 'customer',
        text: 'Native reply',
        providerCreatedAt: receivedAt,
        attachments: [{ kind: 'IMAGE', sourceUrl: 'https://media.example.test/image' }],
        ...(facebookChannel ? { sourceAppId: 'native-app' } : {}),
      }),
    );
    expect(complete.mock.calls.map(([, input]) => input.outcome)).toEqual([
      'PROCESSED',
      'PROCESSED',
    ]);
  },
);

describe('Facebook policy enforcement and error backpressure', () => {
  it('classifies 24h window error 10/2018278 as POLICY without invalidating credentials', async () => {
    vi.spyOn(facebook, 'loadFacebookCredential').mockResolvedValue({
      organizationId: command.organizationId,
      pageId: 'page-1',
      pageName: 'Page',
      pageAccessToken: 'page-token',
      graphApiVersion: 'v26.0',
      status: 'CONNECTED',
      grantedScopes: ['pages_messaging'],
      pageTasks: ['MESSAGING'],
      webhookSubscriptionHealthy: true,
      routingStatus: 'OWNER_CONFIRMED',
      lastInboundAt: new Date(),
      policyStatus: 'CLEAR',
      rateLimitedUntil: null,
    });
    vi.spyOn(facebook, 'loadFacebookDeliveryContext').mockResolvedValue({
      recipientId: 'psid-1',
      eligibleUntil: new Date(Date.now() + 60_000),
      text: 'Late reply',
      attachment: null,
    });
    vi.spyOn(MetaMessengerClient.prototype, 'sendText').mockRejectedValue(
      new MetaGraphError(
        'POLICY',
        'META_10_2018278',
        'This message is sent outside of allowed window.',
        undefined,
        'trace-1',
        { numericCode: 10, numericSubcode: 2018278 },
      ),
    );
    const recordFailure = vi
      .spyOn(facebook, 'recordFacebookProviderFailure')
      .mockResolvedValue();

    await expect(
      createFacebookMessagingAdapter({ database, encryptionKey, storage, config }).deliver(command),
    ).resolves.toEqual({
      type: 'PERMANENT_FAILURE',
      code: 'META_10_2018278',
      safeMessage: 'The Facebook 24-hour customer-service reply window is closed.',
    });
    expect(recordFailure).toHaveBeenCalledWith(
      database.db,
      expect.objectContaining({
        category: 'POLICY',
        code: 'META_10_2018278',
        subcode: 2018278,
      }),
    );
  });

  it('pauses outbound Facebook sends without calling Meta when policyStatus is BLOCKED', async () => {
    vi.spyOn(facebook, 'loadFacebookCredential').mockResolvedValue({
      organizationId: command.organizationId,
      pageId: 'page-1',
      pageName: 'Page',
      pageAccessToken: 'page-token',
      graphApiVersion: 'v26.0',
      status: 'CONNECTED',
      grantedScopes: ['pages_messaging'],
      pageTasks: ['MESSAGING'],
      webhookSubscriptionHealthy: true,
      routingStatus: 'OWNER_CONFIRMED',
      lastInboundAt: new Date(),
      policyStatus: 'BLOCKED',
      rateLimitedUntil: null,
    });
    const sendText = vi.spyOn(MetaMessengerClient.prototype, 'sendText');

    const result = await createFacebookMessagingAdapter({
      database,
      encryptionKey,
      storage,
      config,
    }).deliver(command);
    expect(result).toMatchObject({ type: 'TRANSIENT_FAILURE', code: 'META_POLICY_BLOCK' });
    expect(sendText).not.toHaveBeenCalled();
  });

  it('processes messaging_policy_enforcement webhooks into policy state updates', async () => {
    const receivedAt = new Date('2026-10-21T10:00:00.000Z');
    vi.spyOn(facebook, 'claimFacebookProviderEvent')
      .mockResolvedValueOnce({
        id: '1',
        organizationId: command.organizationId,
        connectionId: command.connectionId,
        pageId: 'page-1',
        eventType: 'POLICY_ENFORCEMENT',
        payload: {
          recipient: { id: 'page-1' },
          timestamp: receivedAt.getTime(),
          policy_enforcement: { action: 'block', reason: 'Excessive spam' },
        },
        receivedAt,
        attemptCount: 1,
        maxAttempts: 8,
        leaseOwner: 'worker',
      })
      .mockResolvedValueOnce(undefined);
    const applyPolicy = vi
      .spyOn(facebook, 'applyFacebookPolicyEnforcement')
      .mockResolvedValue();
    const complete = vi.spyOn(facebook, 'completeFacebookProviderEvent').mockResolvedValue();

    await expect(processFacebookProviderEvents(database, 'worker', 5)).resolves.toBe(1);
    expect(applyPolicy).toHaveBeenCalledWith(database.db, {
      organizationId: command.organizationId,
      connectionId: command.connectionId,
      action: 'block',
      reason: 'Excessive spam',
      occurredAt: receivedAt,
    });
    expect(complete).toHaveBeenCalledWith(
      database.db,
      expect.objectContaining({ id: '1', outcome: 'PROCESSED' }),
    );
  });

  it('uses read.watermark instead of event.timestamp for READ receipts', async () => {
    const envelopeAt = new Date('2026-10-21T10:05:00.000Z');
    const watermarkAt = new Date('2026-10-21T10:00:00.000Z');
    vi.spyOn(facebook, 'claimFacebookProviderEvent')
      .mockResolvedValueOnce({
        id: '2',
        organizationId: command.organizationId,
        connectionId: command.connectionId,
        pageId: 'page-1',
        eventType: 'READ',
        payload: {
          sender: { id: 'psid-1' },
          recipient: { id: 'page-1' },
          timestamp: envelopeAt.getTime(),
          read: { watermark: watermarkAt.getTime() },
        },
        receivedAt: envelopeAt,
        attemptCount: 1,
        maxAttempts: 8,
        leaseOwner: 'worker',
      })
      .mockResolvedValueOnce(undefined);
    const applyRead = vi.spyOn(facebook, 'applyFacebookReadWatermark').mockResolvedValue(2);
    const complete = vi.spyOn(facebook, 'completeFacebookProviderEvent').mockResolvedValue();

    await expect(processFacebookProviderEvents(database, 'worker', 5)).resolves.toBe(1);
    expect(applyRead).toHaveBeenCalledWith(database.db, {
      organizationId: command.organizationId,
      connectionId: command.connectionId,
      recipientId: 'psid-1',
      occurredAt: watermarkAt,
    });
    expect(complete).toHaveBeenCalledWith(
      database.db,
      expect.objectContaining({ id: '2', outcome: 'PROCESSED' }),
    );
  });

  it('applies delivery.watermark even when mids are omitted', async () => {
    const watermarkAt = new Date('2026-10-21T10:01:00.000Z');
    vi.spyOn(facebook, 'claimFacebookProviderEvent')
      .mockResolvedValueOnce({
        id: '3',
        organizationId: command.organizationId,
        connectionId: command.connectionId,
        pageId: 'page-1',
        eventType: 'DELIVERY',
        payload: {
          sender: { id: 'psid-1' },
          recipient: { id: 'page-1' },
          timestamp: watermarkAt.getTime() + 10_000,
          delivery: { watermark: watermarkAt.getTime() },
        },
        receivedAt: watermarkAt,
        attemptCount: 1,
        maxAttempts: 8,
        leaseOwner: 'worker',
      })
      .mockResolvedValueOnce(undefined);
    const applyReceipt = vi.spyOn(facebook, 'applyFacebookReceipt').mockResolvedValue(0);
    const applyDelivery = vi.spyOn(facebook, 'applyFacebookDeliveryWatermark').mockResolvedValue(1);
    vi.spyOn(facebook, 'completeFacebookProviderEvent').mockResolvedValue();

    await expect(processFacebookProviderEvents(database, 'worker', 5)).resolves.toBe(1);
    expect(applyReceipt).not.toHaveBeenCalled();
    expect(applyDelivery).toHaveBeenCalledWith(database.db, {
      organizationId: command.organizationId,
      connectionId: command.connectionId,
      recipientId: 'psid-1',
      occurredAt: watermarkAt,
    });
  });

  it('records handover events and preserves standby customer messages', async () => {
    const occurredAt = new Date('2026-10-21T10:02:00.000Z');
    vi.spyOn(facebook, 'claimFacebookProviderEvent')
      .mockResolvedValueOnce({
        id: '4',
        organizationId: command.organizationId,
        connectionId: command.connectionId,
        pageId: 'page-1',
        eventType: 'HANDOVER',
        payload: {
          sender: { id: 'psid-1' },
          recipient: { id: 'page-1' },
          timestamp: occurredAt.getTime(),
          pass_thread_control: {
            new_owner_app_id: 999,
            previous_owner_app_id: 111,
            metadata: 'handoff to agent',
          },
        },
        receivedAt: occurredAt,
        attemptCount: 1,
        maxAttempts: 8,
        leaseOwner: 'worker',
      })
      .mockResolvedValueOnce({
        id: '5',
        organizationId: command.organizationId,
        connectionId: command.connectionId,
        pageId: 'page-1',
        eventType: 'MESSAGE',
        payload: {
          sender: { id: 'psid-1' },
          recipient: { id: 'page-1' },
          timestamp: occurredAt.getTime(),
          __metaStandby: true,
          message: { mid: 'mid.standby', text: 'Need help' },
        },
        receivedAt: occurredAt,
        attemptCount: 1,
        maxAttempts: 8,
        leaseOwner: 'worker',
      })
      .mockResolvedValueOnce(undefined);
    const applyHandover = vi.spyOn(facebook, 'applyFacebookHandoverEvent').mockResolvedValue();
    const ingest = vi
      .spyOn(facebook, 'ingestFacebookMessage')
      .mockResolvedValue({ needsProfileLookup: false });
    const complete = vi.spyOn(facebook, 'completeFacebookProviderEvent').mockResolvedValue();

    await expect(processFacebookProviderEvents(database, 'worker', 5)).resolves.toBe(2);
    expect(applyHandover).toHaveBeenCalledWith(database.db, {
      organizationId: command.organizationId,
      connectionId: command.connectionId,
      senderId: 'psid-1',
      eventKind: 'PASS_THREAD_CONTROL',
      newOwnerAppId: '999',
      previousOwnerAppId: '111',
      requestedOwnerAppId: null,
      metadata: 'handoff to agent',
      occurredAt,
    });
    expect(ingest).toHaveBeenCalledWith(
      database.db,
      expect.objectContaining({
        messageId: 'mid.standby',
        structuredPayload: { facebook: { channel: 'STANDBY' } },
      }),
    );
    expect(complete.mock.calls.map(([, input]) => input.outcome)).toEqual([
      'PROCESSED',
      'PROCESSED',
    ]);
  });

  it('processes reactions, edits, referrals, unsent messages, and reply_to context', async () => {
    const occurredAt = new Date('2026-10-21T10:10:00.000Z');
    vi.spyOn(facebook, 'claimFacebookProviderEvent')
      .mockResolvedValueOnce({
        id: '10',
        organizationId: command.organizationId,
        connectionId: command.connectionId,
        pageId: 'page-1',
        eventType: 'REACTION',
        payload: {
          sender: { id: 'psid-1' },
          recipient: { id: 'page-1' },
          timestamp: occurredAt.getTime(),
          reaction: { mid: 'mid.1', action: 'react', emoji: '❤️', reaction: 'love' },
        },
        receivedAt: occurredAt,
        attemptCount: 1,
        maxAttempts: 8,
        leaseOwner: 'worker',
      })
      .mockResolvedValueOnce({
        id: '11',
        organizationId: command.organizationId,
        connectionId: command.connectionId,
        pageId: 'page-1',
        eventType: 'MESSAGE_EDIT',
        payload: {
          sender: { id: 'psid-1' },
          recipient: { id: 'page-1' },
          timestamp: occurredAt.getTime(),
          message_edit: { mid: 'mid.1', text: 'Updated size M', num_edit: 1 },
        },
        receivedAt: occurredAt,
        attemptCount: 1,
        maxAttempts: 8,
        leaseOwner: 'worker',
      })
      .mockResolvedValueOnce({
        id: '12',
        organizationId: command.organizationId,
        connectionId: command.connectionId,
        pageId: 'page-1',
        eventType: 'REFERRAL',
        payload: {
          sender: { id: 'psid-1' },
          recipient: { id: 'page-1' },
          timestamp: occurredAt.getTime(),
          referral: { source: 'ADS', ad_id: 'ad-123', ref: 'kurti-eid' },
        },
        receivedAt: occurredAt,
        attemptCount: 1,
        maxAttempts: 8,
        leaseOwner: 'worker',
      })
      .mockResolvedValueOnce({
        id: '13',
        organizationId: command.organizationId,
        connectionId: command.connectionId,
        pageId: 'page-1',
        eventType: 'MESSAGE',
        payload: {
          sender: { id: 'psid-1' },
          recipient: { id: 'page-1' },
          timestamp: occurredAt.getTime(),
          message: { mid: 'mid.deleted', is_deleted: true },
        },
        receivedAt: occurredAt,
        attemptCount: 1,
        maxAttempts: 8,
        leaseOwner: 'worker',
      })
      .mockResolvedValueOnce({
        id: '14',
        organizationId: command.organizationId,
        connectionId: command.connectionId,
        pageId: 'page-1',
        eventType: 'MESSAGE',
        payload: {
          sender: { id: 'psid-1' },
          recipient: { id: 'page-1' },
          timestamp: occurredAt.getTime(),
          message: { mid: 'mid.reply', text: 'This one!', reply_to: { mid: 'mid.orig' } },
        },
        receivedAt: occurredAt,
        attemptCount: 1,
        maxAttempts: 8,
        leaseOwner: 'worker',
      })
      .mockResolvedValueOnce(undefined);

    const onReaction = vi.spyOn(facebook, 'applyFacebookReactionEvent').mockResolvedValue(true);
    const onEdit = vi.spyOn(facebook, 'applyFacebookMessageEdit').mockResolvedValue(true);
    const onReferral = vi.spyOn(facebook, 'applyFacebookReferralEvent').mockResolvedValue();
    const onDeleted = vi.spyOn(facebook, 'applyFacebookMessageDeleted').mockResolvedValue(true);
    const onIngest = vi
      .spyOn(facebook, 'ingestFacebookMessage')
      .mockResolvedValue({ needsProfileLookup: false });
    const complete = vi.spyOn(facebook, 'completeFacebookProviderEvent').mockResolvedValue();

    await expect(processFacebookProviderEvents(database, 'worker', 10)).resolves.toBe(5);
    expect(onReaction).toHaveBeenCalledWith(database.db, {
      organizationId: command.organizationId,
      connectionId: command.connectionId,
      senderId: 'psid-1',
      messageId: 'mid.1',
      action: 'react',
      emoji: '❤️',
      reaction: 'love',
      occurredAt,
    });
    expect(onEdit).toHaveBeenCalledWith(database.db, {
      organizationId: command.organizationId,
      connectionId: command.connectionId,
      messageId: 'mid.1',
      newText: 'Updated size M',
      editNumber: 1,
      occurredAt,
    });
    expect(onReferral).toHaveBeenCalledWith(
      database.db,
      expect.objectContaining({ source: 'REFERRAL', referral: expect.objectContaining({ ad_id: 'ad-123' }) }),
    );
    expect(onDeleted).toHaveBeenCalledWith(database.db, {
      organizationId: command.organizationId,
      connectionId: command.connectionId,
      messageId: 'mid.deleted',
      occurredAt,
    });
    expect(onIngest).toHaveBeenCalledWith(
      database.db,
      expect.objectContaining({
        messageId: 'mid.reply',
        messageMetadata: { replyToMid: 'mid.orig' },
      }),
    );
    expect(complete.mock.calls.map(([, input]) => input.outcome)).toEqual([
      'PROCESSED',
      'PROCESSED',
      'PROCESSED',
      'PROCESSED',
      'PROCESSED',
    ]);
  });

  it('reuses cached Meta attachment_id without re-uploading media', async () => {
    const assetId = crypto.randomUUID();
    vi.spyOn(facebook, 'loadFacebookCredential').mockResolvedValue({
      organizationId: command.organizationId,
      pageId: 'page-1',
      pageName: 'Page',
      pageAccessToken: 'page-token',
      graphApiVersion: 'v26.0',
      status: 'CONNECTED',
      grantedScopes: ['pages_messaging'],
      pageTasks: ['MESSAGING'],
      webhookSubscriptionHealthy: true,
      routingStatus: 'OWNER_CONFIRMED',
      lastInboundAt: new Date(),
      policyStatus: 'CLEAR',
      rateLimitedUntil: null,
    });
    vi.spyOn(facebook, 'loadFacebookDeliveryContext').mockResolvedValue({
      recipientId: 'psid-1',
      eligibleUntil: new Date(Date.now() + 60_000),
      text: null,
      attachment: {
        provider: 'test',
        bucket: 'private',
        key: 'k1',
        mimeType: 'image/jpeg',
        mediaAssetId: assetId,
        fileName: 'kurti.jpg',
        kind: 'IMAGE',
      },
    });
    const getCache = vi
      .spyOn(facebook, 'getCachedMetaAttachmentId')
      .mockResolvedValue('cached-att-1');
    const upload = vi.spyOn(MetaMessengerClient.prototype, 'uploadAttachment');
    const sendAttachment = vi
      .spyOn(MetaMessengerClient.prototype, 'sendAttachment')
      .mockResolvedValue({ recipientId: 'psid-1', messageId: 'mid.cached' });
    vi.spyOn(facebook, 'recordFacebookSendSuccess').mockResolvedValue();

    await expect(
      createFacebookMessagingAdapter({ database, encryptionKey, storage, config }).deliver(command),
    ).resolves.toEqual({ type: 'ACCEPTED', providerMessageId: 'mid.cached' });
    expect(getCache).toHaveBeenCalledWith(database.db, {
      organizationId: command.organizationId,
      connectionId: command.connectionId,
      mediaAssetId: assetId,
    });
    expect(upload).not.toHaveBeenCalled();
    expect(sendAttachment).toHaveBeenCalledWith(
      'page-1',
      'psid-1',
      'cached-att-1',
      'page-token',
      'image',
      { messagingType: 'RESPONSE' },
    );
  });

  it('gates HUMAN_AGENT strictly behind config flag and forwards replyToMid', async () => {
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60_000);
    const yesterday = new Date(Date.now() - 24 * 60 * 60_000);
    vi.spyOn(facebook, 'loadFacebookCredential').mockResolvedValue({
      organizationId: command.organizationId,
      pageId: 'page-1',
      pageName: 'Page',
      pageAccessToken: 'page-token',
      graphApiVersion: 'v26.0',
      status: 'CONNECTED',
      grantedScopes: ['pages_messaging'],
      pageTasks: ['MESSAGING'],
      webhookSubscriptionHealthy: true,
      routingStatus: 'OWNER_CONFIRMED',
      lastInboundAt: twoDaysAgo,
      policyStatus: 'CLEAR',
      rateLimitedUntil: null,
    });
    vi.spyOn(facebook, 'loadFacebookDeliveryContext').mockResolvedValue({
      recipientId: 'psid-1',
      eligibleUntil: yesterday,
      lastInboundAt: twoDaysAgo,
      senderType: 'STAFF',
      replyToProviderMessageId: 'mid.parent',
      text: 'Checking your order!',
      attachment: null,
    });
    const sendText = vi
      .spyOn(MetaMessengerClient.prototype, 'sendText')
      .mockResolvedValue({ recipientId: 'psid-1', messageId: 'mid.ha' });
    vi.spyOn(facebook, 'recordFacebookSendSuccess').mockResolvedValue();

    // Fail-closed when disabled (default).
    await expect(
      createFacebookMessagingAdapter({ database, encryptionKey, storage, config }).deliver(command),
    ).resolves.toMatchObject({ type: 'PERMANENT_FAILURE', code: 'REPLY_WINDOW_CLOSED' });
    expect(sendText).not.toHaveBeenCalled();

    // Allowed when explicitly enabled within 7 days for human staff replies.
    await expect(
      createFacebookMessagingAdapter({
        database,
        encryptionKey,
        storage,
        config: { ...config, humanAgentEnabled: true },
      }).deliver(command),
    ).resolves.toEqual({ type: 'ACCEPTED', providerMessageId: 'mid.ha' });
    expect(sendText).toHaveBeenCalledWith(
      'page-1',
      'psid-1',
      'Checking your order!',
      'page-token',
      { messagingType: 'MESSAGE_TAG', tag: 'HUMAN_AGENT', replyToMid: 'mid.parent' },
    );
  });

  it('sends a productCard as a Messenger Generic Template with View Product and Order via Chat buttons', async () => {
    vi.spyOn(facebook, 'loadFacebookCredential').mockResolvedValue({
      organizationId: command.organizationId,
      pageId: 'page-1',
      pageName: 'Page',
      pageAccessToken: 'page-token',
      graphApiVersion: 'v26.0',
      status: 'CONNECTED',
      grantedScopes: ['pages_messaging'],
      pageTasks: ['MESSAGING'],
      webhookSubscriptionHealthy: true,
      routingStatus: 'OWNER_CONFIRMED',
      lastInboundAt: new Date(),
      policyStatus: 'CLEAR',
      rateLimitedUntil: null,
    });
    vi.spyOn(facebook, 'loadFacebookDeliveryContext').mockResolvedValue({
      recipientId: 'psid-1',
      eligibleUntil: new Date(Date.now() + 60_000),
      text: 'Check this out',
      productCard: {
        productId: 'prod-1',
        slug: 'eid-kurti',
        title: 'Eid Kurti',
        variantId: 'var-1',
        variantLabel: 'Size M',
        priceAmount: '2450',
        currency: 'BDT',
        imageUrl: 'https://maevelle.bd/kurti.jpg',
        inStock: true,
      },
      attachment: null,
    });
    const sendText = vi
      .spyOn(MetaMessengerClient.prototype, 'sendText')
      .mockResolvedValue({ recipientId: 'psid-1', messageId: 'mid.note' });
    const sendTemplate = vi
      .spyOn(MetaMessengerClient.prototype, 'sendGenericTemplate')
      .mockResolvedValue({ recipientId: 'psid-1', messageId: 'mid.template' });
    vi.spyOn(facebook, 'recordFacebookSendSuccess').mockResolvedValue();

    await expect(
      createFacebookMessagingAdapter({
        database,
        encryptionKey,
        storage,
        config: { ...config, storefrontBaseUrl: 'https://maevelle.bd' },
      }).deliver(command),
    ).resolves.toEqual({ type: 'ACCEPTED', providerMessageId: 'mid.template' });
    expect(sendText).toHaveBeenCalledWith(
      'page-1',
      'psid-1',
      'Check this out',
      'page-token',
      { messagingType: 'RESPONSE' },
    );
    expect(sendTemplate).toHaveBeenCalledWith(
      'page-1',
      'psid-1',
      [
        expect.objectContaining({
          title: 'Eid Kurti',
          subtitle: 'Size M · ৳2,450 · In stock',
          imageUrl: 'https://maevelle.bd/kurti.jpg',
          defaultActionUrl: 'https://maevelle.bd/products/eid-kurti',
          buttons: [
            { type: 'web_url', url: 'https://maevelle.bd/products/eid-kurti', title: 'View Product' },
            { type: 'postback', title: 'Order via Chat', payload: 'ORDER_PRODUCT:prod-1:var-1' },
          ],
        }),
      ],
      'page-token',
      { messagingType: 'RESPONSE' },
    );
  });

  it('invalidates a stale cached Meta attachment_id, re-uploads once, and retries', async () => {
    vi.spyOn(facebook, 'loadFacebookCredential').mockResolvedValue({
      organizationId: command.organizationId,
      pageId: 'page-1',
      pageName: 'Page',
      pageAccessToken: 'page-token',
      graphApiVersion: 'v26.0',
      status: 'CONNECTED',
      grantedScopes: ['pages_messaging'],
      pageTasks: ['MESSAGING'],
      webhookSubscriptionHealthy: true,
      routingStatus: 'OWNER_CONFIRMED',
      lastInboundAt: new Date(),
      policyStatus: 'CLEAR',
      rateLimitedUntil: null,
    });
    vi.spyOn(facebook, 'loadFacebookDeliveryContext').mockResolvedValue({
      recipientId: 'psid-1',
      eligibleUntil: new Date(Date.now() + 60_000),
      text: null,
      attachment: {
        provider: 'local',
        bucket: 'private',
        key: 'img.png',
        mimeType: 'image/png',
        mediaAssetId: 'asset-1',
        fileName: 'img.png',
        kind: 'IMAGE',
      },
    });
    vi.spyOn(facebook, 'getCachedMetaAttachmentId').mockResolvedValue('stale-att-id');
    const delCache = vi.spyOn(facebook, 'deleteCachedMetaAttachmentId').mockResolvedValue();
    const saveCache = vi.spyOn(facebook, 'saveCachedMetaAttachmentId').mockResolvedValue();
    const mockStorage = {
      ...storage,
      get: vi.fn().mockResolvedValue(Buffer.from('png-bytes')),
    } as typeof storage;
    const upload = vi
      .spyOn(MetaMessengerClient.prototype, 'uploadAttachment')
      .mockResolvedValue('fresh-att-id');
    const sendAttachment = vi
      .spyOn(MetaMessengerClient.prototype, 'sendAttachment')
      .mockRejectedValueOnce(new MetaGraphError('VALIDATION', 'META_100', 'Invalid attachment', undefined, undefined, { numericCode: 100 }))
      .mockResolvedValueOnce({ recipientId: 'psid-1', messageId: 'mid.fresh' });
    vi.spyOn(facebook, 'recordFacebookSendSuccess').mockResolvedValue();

    await expect(
      createFacebookMessagingAdapter({ database, encryptionKey, storage: mockStorage, config }).deliver(command),
    ).resolves.toEqual({ type: 'ACCEPTED', providerMessageId: 'mid.fresh' });
    expect(delCache).toHaveBeenCalledWith(database.db, {
      organizationId: command.organizationId,
      connectionId: command.connectionId,
      mediaAssetId: 'asset-1',
    });
    expect(upload).toHaveBeenCalledTimes(1);
    expect(saveCache).toHaveBeenCalled();
    expect(sendAttachment).toHaveBeenCalledTimes(2);
    expect(sendAttachment).toHaveBeenLastCalledWith(
      'page-1',
      'psid-1',
      'fresh-att-id',
      'page-token',
      'image',
      { messagingType: 'RESPONSE' },
    );
  });

  it('retries REACTION once when the target message has not been ingested yet', async () => {
    vi.spyOn(facebook, 'claimFacebookProviderEvent')
      .mockResolvedValueOnce({
        id: 'evt-react-1',
        organizationId: command.organizationId,
        connectionId: command.connectionId,
        pageId: 'page-1',
        eventType: 'REACTION',
        payload: {
          sender: { id: 'psid-1' },
          recipient: { id: 'page-1' },
          timestamp: Date.now(),
          reaction: { mid: 'mid.missing', action: 'react', emoji: '❤️' },
        },
        receivedAt: new Date(),
        attemptCount: 1,
        maxAttempts: 5,
        leaseOwner: 'w1',
      })
      .mockResolvedValueOnce(undefined);
    vi.spyOn(facebook, 'applyFacebookReactionEvent').mockResolvedValue(false);
    const complete = vi.spyOn(facebook, 'completeFacebookProviderEvent').mockResolvedValue();

    await processFacebookProviderEvents(database, 'w1', 5);
    expect(complete).toHaveBeenCalledWith(database.db, expect.objectContaining({
      id: 'evt-react-1',
      outcome: 'RETRY',
      errorCode: 'TARGET_MESSAGE_PENDING',
    }));
  });
});
