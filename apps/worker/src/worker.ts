import type { DatabaseClient } from '@maevelle/database';
import { reclaimExpiredJobs } from '@maevelle/database/platform';
import {
  createLocalEmailAdapter,
  deliverPendingSms,
  pollSmsDeliveryStatuses,
  createWebhookEventsFromOutbox,
  deliverPendingEmails,
  purgeExpiredEmailProviderEvents,
  purgeExpiredNotificationHistory,
  reconcileUnmatchedEmailProviderEvents,
  purgeExpiredShopperAuthEmail,
  purgeExpiredStaffVerificationEmail,
  purgeExpiredReviewInvitationPayloads,
  type EmailAdapter,
  type SmsProvider,
  type SmsRuntimeOptions,
  deliverPendingWebhooks,
  processNotificationOutbox,
} from '@maevelle/database/notifications';
import type { EncryptionKey } from '@maevelle/security';
import {
  processAnalyticsExports,
  processAnalyticsOutbox,
  processCartAnalyticsOutbox,
  processCommerceAnalyticsOutbox,
  cleanupCommerceMeasurement,
} from '@maevelle/database/analytics';
import { processCatalogImports } from '@maevelle/database/admin-operations';
import { processIntegrityRuns, scheduleDueIntegrityRuns } from '@maevelle/database/integrity';
import { deliverPendingInvitationEmails } from '@maevelle/database/iam';
import { deliverPendingContactEmails, purgeExpiredContactSpam } from '@maevelle/database/contact';
import { processStorefrontSearchOutbox, readStorefrontSearchBacklog } from '@maevelle/database/storefront';
import { cleanupWishlistShares } from '@maevelle/database/wishlist-share-lifecycle';
import { processExpiredPaymentOrders, processOrderOutbox } from '@maevelle/database/orders';
import { cleanupExpiredCheckoutAndCartState } from '@maevelle/database/checkout';
import { processPaymentReviewAging } from '@maevelle/database/payments';
import { expireInventoryReservations } from '@maevelle/database/inventory';
import { dispatchPostDeliveryReviewInvitations } from '@maevelle/database/reviews';
import { processCourierBookings, type CourierProviderResolver } from './courier-bookings.js';
import { createInvitationEmailAdapter } from './invitation-email-adapter.js';
import type { ObjectStoragePort } from '@maevelle/media';
import {
  cleanupExpiredMediaUploads,
  importExternalImageBatch,
  processMediaBatch,
  purgeOneMediaAsset,
} from './media-jobs.js';
import {
  ChannelAdapterRegistry,
  processMessagingDeliveries,
  purgeExpiredRealtimeEvents,
  purgeExpiredWebsiteVisitorResources,
  reclaimExpiredMessagingDeliveries,
  processDueMessagingFollowUps,
  enqueueUnreadMessagingReplyEmails,
  processMessagingAssignmentRules,
  purgeExpiredFacebookResources,
  refreshFacebookAttachmentSecurity,
  purgeExpiredInstagramResources,
  refreshInstagramAttachmentSecurity,
} from '@maevelle/database/messaging';
import { websiteMessagingAdapter } from './website-messaging-adapter.js';
import {
  createFacebookMessagingAdapter,
  processFacebookHistoricalSyncs,
  processFacebookProviderEvents,
  retryPendingMetaAttachmentDownloads,
  type FacebookWorkerConfig,
} from './facebook-messaging-adapter.js';
import {
  createInstagramMessagingAdapter,
  processInstagramHistoricalSyncs,
  processInstagramProviderEvents,
  type InstagramWorkerConfig,
} from './instagram-messaging-adapter.js';

export interface WorkerLogger {
  info(bindings: object, message?: string): void;
  debug(bindings: object, message?: string): void;
}

export interface WorkerOptions {
  readonly database: DatabaseClient;
  readonly heartbeatIntervalMs: number;
  readonly logger?: WorkerLogger;
  readonly encryptionKey?: EncryptionKey;
  readonly adminBaseUrl?: string;
  readonly courierProviderResolver?: CourierProviderResolver;
  readonly mediaStorage?: ObjectStoragePort;
  readonly emailEnabled?: boolean;
  readonly emailAdapter?: EmailAdapter;
  readonly emailStorefrontBaseUrl?: string;
  readonly emailUnsubscribeBaseUrl?: string;
  readonly emailUnsubscribeSecret?: string;
  readonly emailSupportAddress?: string;
  readonly emailSenderFrom?: string;
  readonly emailSenderDefaults?: { readonly fromName: string; readonly fromAddress: string; readonly replyTo: string };
  readonly emailEnvironmentLabel?: string;
  readonly allowEmailTestRecipientOverride?: boolean;
  readonly onClose?: () => void;
  readonly smsProvider?: SmsProvider;
  readonly smsRuntime?: SmsRuntimeOptions;
  readonly smsMaxPerTick?: number;
  readonly messagingAdapters?: ChannelAdapterRegistry;
  readonly facebookConfig?: FacebookWorkerConfig;
  readonly instagramConfig?: InstagramWorkerConfig;
  readonly storefrontRevalidate?: {
    readonly baseUrl: string;
    readonly secret: string;
  };
}

export interface WorkerRuntime {
  start(): Promise<void>;
  close(): Promise<void>;
}

/**
 * The worker owns lease recovery. Job handlers remain intentionally absent
 * until a domain registers an explicit durable handler.
 */
export function createWorker(options: WorkerOptions): WorkerRuntime {
  const logger = options.logger;
  let heartbeat: NodeJS.Timeout | undefined;
  let started = false;
  let closePromise: Promise<void> | undefined;
  let tickRunning = false;
  const emailAdapter = options.emailAdapter ?? createLocalEmailAdapter();
  const smsProvider = options.smsProvider;
  const smsRuntime = options.smsRuntime;
  const messagingAdapters = options.messagingAdapters ?? new ChannelAdapterRegistry();
  if (!messagingAdapters.has('WEBSITE')) messagingAdapters.register(websiteMessagingAdapter);
  if (
    options.facebookConfig &&
    options.encryptionKey &&
    options.mediaStorage &&
    !messagingAdapters.has('FACEBOOK')
  )
    messagingAdapters.register(
      createFacebookMessagingAdapter({
        database: options.database,
        encryptionKey: options.encryptionKey,
        storage: options.mediaStorage,
        config: options.facebookConfig,
      }),
    );
  if (
    options.instagramConfig &&
    options.encryptionKey &&
    options.mediaStorage &&
    !messagingAdapters.has('INSTAGRAM')
  )
    messagingAdapters.register(
      createInstagramMessagingAdapter({
        database: options.database,
        encryptionKey: options.encryptionKey,
        storage: options.mediaStorage,
        config: options.instagramConfig,
      }),
    );
  const invitationEmailAdapter = createInvitationEmailAdapter(emailAdapter);

  let nextSearchBacklogCheck = 0;
  const runTick = async (): Promise<void> => {
    if (tickRunning) return;
    tickRunning = true;
    try {
      // Some job functions begin work before returning a promise. Starting each
      // through an async boundary turns synchronous setup failures into owned
      // rejections, so one malformed dependency cannot orphan sibling jobs.
      const runJob = async <T>(job: () => Promise<T>): Promise<T> => job();
      const [
        reclaimed,
        notifications,
        emailDeliveries,
        emailWebhookReconciliations,
        smsDeliveries,
        smsPolls,
        webhookEvents,
        analytics,
        cartAnalytics,
        commerceAnalytics,
        analyticsExports,
        imports,
        search,
        wishlistSharesCleaned,
        orders,
        expiredReservations,
        expiredPaymentOrders,
        courierBookings,
        mediaProcessed,
        externalMediaImported,
        expiredMediaUploads,
        mediaPurged,
        webhookDeliveries,
        invitationEmails,
        reviewInvitations,
        purgedNotificationHistory,
        integrityScheduled,
        integrityRuns,
        messagingDeliveries,
        messagingReclaimed,
        messagingEventsPurged,
        messagingVisitorResourcesPurged,
        messagingFollowUps,
        messagingAssignments,
        facebookProviderEvents,
        facebookResourcesPurged,
        facebookHistoricalSyncs,
        facebookAttachmentsRefreshed,
        instagramProviderEvents,
        instagramResourcesPurged,
        instagramHistoricalSyncs,
        instagramAttachmentsRefreshed,
        checkoutCartCleaned,
      ] = await Promise.all([
        runJob(() => reclaimExpiredJobs(options.database.db)),
        runJob(() =>
          processNotificationOutbox(options.database.db, 20, {
            ...(options.emailStorefrontBaseUrl
              ? { storefrontBaseUrl: options.emailStorefrontBaseUrl }
              : {}),
            ...(options.emailSupportAddress ? { supportEmail: options.emailSupportAddress } : {}),
            ...(options.emailSenderFrom ? { senderFrom: options.emailSenderFrom } : {}),
            ...(options.emailSenderDefaults ? { emailSenderDefaults: options.emailSenderDefaults } : {}),
            ...(options.emailEnvironmentLabel
              ? { environmentLabel: options.emailEnvironmentLabel }
              : {}),
            smsEnabled: options.smsRuntime?.enabled ?? false,
            smsProviderConfigured: options.smsRuntime?.providerConfigured ?? false,
            smsProviderName: options.smsRuntime?.providerName ?? 'none',
            ...(options.smsRuntime?.recipientOverride
              ? { smsRecipientOverride: options.smsRuntime.recipientOverride }
              : {}),
            smsSenderType: options.smsRuntime?.senderType ?? 'PROVIDER_DEFAULT',
            ...(options.smsRuntime?.senderId ? { smsSenderId: options.smsRuntime.senderId } : {}),
          }),
        ),
        options.emailEnabled !== false
          ? runJob(() =>
              deliverPendingEmails(
                options.database.db,
                emailAdapter,
                20,
                undefined,
                options.encryptionKey,
                options.allowEmailTestRecipientOverride,
                options.emailSenderDefaults,
                {
                  ...(options.emailStorefrontBaseUrl
                    ? { storefrontBaseUrl: options.emailStorefrontBaseUrl }
                    : {}),
                  ...(options.emailUnsubscribeBaseUrl
                    ? { unsubscribeBaseUrl: options.emailUnsubscribeBaseUrl }
                    : {}),
                  ...(options.emailUnsubscribeSecret
                    ? { unsubscribeSecret: options.emailUnsubscribeSecret }
                    : {}),
                },
              ),
            )
          : runJob(async () => {
              await purgeExpiredShopperAuthEmail(options.database.db);
              await purgeExpiredStaffVerificationEmail(options.database.db);
              await purgeExpiredReviewInvitationPayloads(options.database.db);
              return 0;
            }),
        runJob(() => reconcileUnmatchedEmailProviderEvents(options.database.db)),
        smsProvider && smsRuntime
          ? runJob(() =>
              deliverPendingSms(
                options.database.db,
                smsProvider,
                smsRuntime,
                options.smsMaxPerTick ?? 20,
                options.encryptionKey,
              ),
            )
          : Promise.resolve(0),
        smsProvider
          ? runJob(() =>
              pollSmsDeliveryStatuses(
                options.database.db,
                smsProvider,
                options.smsMaxPerTick ?? 20,
              ),
            )
          : Promise.resolve(0),
        runJob(() => createWebhookEventsFromOutbox(options.database.db)),
        runJob(() => processAnalyticsOutbox(options.database.db)),
        runJob(async () => {
          const result = await processCartAnalyticsOutbox(options.database.db);
          if (result.rejected)
            logger?.info({ rejected: result.rejected }, 'Cart analytics events dead-lettered.');
          return result.processed;
        }).catch(() => {
          logger?.info({}, 'Cart analytics batch failed and will retry.');
          return 0;
        }),
        runJob(async () => {
          const result = await processCommerceAnalyticsOutbox(options.database.db);
          await cleanupCommerceMeasurement(options.database.db);
          if (result.rejected || result.retried)
            logger?.info(
              { rejected: result.rejected, retried: result.retried },
              'Commerce analytics processing outcomes.',
            );
          return result.processed;
        }).catch(() => {
          logger?.info({}, 'Commerce analytics batch will retry.');
          return 0;
        }),
        runJob(() => processAnalyticsExports(options.database.db, `worker:${process.pid}`, 1)),
        runJob(() => processCatalogImports(options.database.db)),
        runJob(async () => {
          const startedAt = performance.now();
          const processed = await processStorefrontSearchOutbox(options.database.db);
          if (processed)
            logger?.debug(
              { processed, durationMs: Math.round(performance.now() - startedAt) },
              'Storefront search projection refreshed.',
            );
          if (logger && Date.now() >= nextSearchBacklogCheck) {
            nextSearchBacklogCheck = Date.now() + 60_000;
            try {
              const backlog = await readStorefrontSearchBacklog(options.database.db);
              if (backlog.pendingInSample) logger.info(backlog, 'Storefront search projection backlog.');
            } catch {
              logger.debug({}, 'Storefront search projection backlog could not be sampled.');
            }
          }
          return processed;
        }).catch(() => {
          logger?.info(
            { code: 'STOREFRONT_PROJECTION_FAILED' },
            'Storefront search projection will retry.',
          );
          return 0;
        }),
        runJob(() => cleanupWishlistShares(options.database.db)),
        runJob(() => processOrderOutbox(options.database.db)),
        runJob(() => expireInventoryReservations(options.database.db)),
        runJob(() => processExpiredPaymentOrders(options.database.db)),
        runJob(() => processPaymentReviewAging(options.database.db)),
        runJob(() => processCourierBookings(options.database, options.courierProviderResolver)),
        options.mediaStorage
          ? runJob(() => processMediaBatch(options.database, options.mediaStorage!))
          : Promise.resolve(0),
        options.mediaStorage
          ? runJob(() => importExternalImageBatch(options.database, options.mediaStorage!))
          : Promise.resolve(0),
        options.mediaStorage
          ? runJob(() => cleanupExpiredMediaUploads(options.database, options.mediaStorage!))
          : Promise.resolve(0),
        options.mediaStorage
          ? runJob(() => purgeOneMediaAsset(options.database, options.mediaStorage!))
          : Promise.resolve(0),
        options.encryptionKey
          ? runJob(() => deliverPendingWebhooks(options.database.db, options.encryptionKey!))
          : Promise.resolve(0),
        options.emailEnabled !== false && options.encryptionKey && options.adminBaseUrl
          ? runJob(() =>
              deliverPendingInvitationEmails(
                options.database.db,
                invitationEmailAdapter,
                options.encryptionKey!,
                options.adminBaseUrl!,
                20,
                undefined,
                options.emailSenderDefaults,
              ),
            )
          : Promise.resolve(0),
        options.emailEnabled !== false
          ? runJob(() =>
              deliverPendingContactEmails(
                options.database.db,
                emailAdapter,
                15,
                options.emailSenderDefaults,
              ),
            )
          : (() => {
              options.logger?.debug(
                { component: 'contact-email' },
                'Contact email dispatch paused because EMAIL_ENABLED is false.',
              );
              return Promise.resolve(0);
            })(),
        runJob(() => purgeExpiredContactSpam(options.database.db, 100)),
        options.encryptionKey && options.emailStorefrontBaseUrl &&
        ((options.emailEnabled !== false && emailAdapter.name === 'resend' && !options.allowEmailTestRecipientOverride) ||
          (smsProvider && smsRuntime?.enabled && smsRuntime.providerConfigured && !smsRuntime.recipientOverride))
          ? runJob(() => dispatchPostDeliveryReviewInvitations(options.database.db, {
              encryptionKey: options.encryptionKey!, storefrontBaseUrl: options.emailStorefrontBaseUrl!,
              emailEnabled: options.emailEnabled !== false && emailAdapter.name === 'resend' && !options.allowEmailTestRecipientOverride,
              recipientAllowed: (recipient) => emailAdapter.effectiveRecipient(recipient) === recipient,
              smsEnabled: Boolean(smsProvider && smsRuntime?.enabled && smsRuntime.providerConfigured && !smsRuntime.recipientOverride),
              smsRecipientAllowed: (recipient) => smsRuntime?.environment === 'production' || Boolean(smsRuntime?.allowedTestRecipients?.includes(recipient)),
            }))
          : Promise.resolve(0),
        runJob(async () => {
          const purged = await purgeExpiredNotificationHistory(options.database.db);
          await purgeExpiredEmailProviderEvents(options.database.db);
          return purged;
        }),
        runJob(() => scheduleDueIntegrityRuns(options.database.db)),
        runJob(() => processIntegrityRuns(options.database.db, `worker:${process.pid}`, 1)),
        runJob(() =>
          processMessagingDeliveries(
            options.database.db,
            messagingAdapters,
            `worker:${process.pid}`,
            20,
          ),
        ),
        runJob(() => reclaimExpiredMessagingDeliveries(options.database.db)),
        runJob(() => purgeExpiredRealtimeEvents(options.database.db)),
        runJob(() => purgeExpiredWebsiteVisitorResources(options.database.db)),
        runJob(async () => {
          const followUps = await processDueMessagingFollowUps(options.database.db);
          const nudges =
            options.emailEnabled !== false && options.emailStorefrontBaseUrl
              ? await enqueueUnreadMessagingReplyEmails(options.database.db, {
                  storefrontBaseUrl: options.emailStorefrontBaseUrl,
                  ...(options.emailSenderDefaults ? { senderDefaults: options.emailSenderDefaults } : {}),
                  ...(options.emailSenderFrom ? { senderFrom: options.emailSenderFrom } : {}),
                  ...(options.emailSupportAddress ? { supportEmail: options.emailSupportAddress } : {}),
                }).catch(() => 0)
              : 0;
          return followUps + nudges;
        }),
        runJob(() => processMessagingAssignmentRules(options.database.db)),
        runJob(() =>
          processFacebookProviderEvents(
            options.database,
            `worker:${process.pid}`,
            20,
            options.mediaStorage ? { storage: options.mediaStorage } : undefined,
            options.facebookConfig && options.encryptionKey
              ? { config: options.facebookConfig, encryptionKey: options.encryptionKey }
              : undefined,
          ),
        ),
        runJob(() => purgeExpiredFacebookResources(options.database.db)),
        options.facebookConfig && options.encryptionKey
          ? runJob(() =>
              processFacebookHistoricalSyncs({
                database: options.database,
                workerId: `worker:${process.pid}`,
                encryptionKey: options.encryptionKey!,
                config: options.facebookConfig!,
              }),
            )
          : Promise.resolve(0),
        runJob(() => refreshFacebookAttachmentSecurity(options.database.db)),
        options.mediaStorage
          ? runJob(() =>
              retryPendingMetaAttachmentDownloads({
                database: options.database,
                storage: options.mediaStorage!,
              }),
            )
          : Promise.resolve(0),
        runJob(() =>
          processInstagramProviderEvents(
            options.database,
            `worker:${process.pid}`,
            20,
            options.mediaStorage ? { storage: options.mediaStorage } : undefined,
          ),
        ),
        runJob(() => purgeExpiredInstagramResources(options.database.db)),
        options.instagramConfig && options.encryptionKey
          ? runJob(() =>
              processInstagramHistoricalSyncs({
                database: options.database,
                workerId: `worker:${process.pid}`,
                encryptionKey: options.encryptionKey!,
                config: options.instagramConfig!,
              }),
            )
          : Promise.resolve(0),
        runJob(() => refreshInstagramAttachmentSecurity(options.database.db)),
        runJob(async () => {
          const result = await cleanupExpiredCheckoutAndCartState(options.database.db);
          return (
            result.expiredDrafts +
            result.purgedDrafts +
            result.purgedGuestSessions +
            result.expiredCarts +
            result.purgedReceipts
          );
        }),
      ]);
      if (
        options.storefrontRevalidate &&
        (imports > 0 ||
          search > 0 ||
          expiredReservations > 0 ||
          mediaProcessed > 0 ||
          externalMediaImported > 0 ||
          mediaPurged > 0)
      ) {
        const tags = ['storefront:catalog', 'storefront:merchandising'];
        const endpoint = `${options.storefrontRevalidate.baseUrl.replace(/\/+$/u, '')}/internal/revalidate`;
        void fetch(endpoint, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-revalidate-secret': options.storefrontRevalidate.secret,
          },
          body: JSON.stringify({ tags }),
          signal: AbortSignal.timeout(3_000),
        })
          .then((response) => {
            if (!response.ok) {
              logger?.info(
                { code: 'STOREFRONT_REVALIDATE_FAILED', status: response.status, tags },
                'Storefront cache revalidation returned non-OK status.',
              );
            }
          })
          .catch(() => {
            logger?.info(
              { code: 'STOREFRONT_REVALIDATE_FAILED', tags },
              'Storefront cache revalidation request failed.',
            );
          });
      }
      logger?.debug(
        {
          reclaimed,
          notifications,
          emailDeliveries,
          emailWebhookReconciliations,
          smsDeliveries,
          smsPolls,
          webhookEvents,
          analytics,
          cartAnalytics,
          commerceAnalytics,
          analyticsExports,
          imports,
          search,
          wishlistSharesCleaned,
          orders,
          expiredReservations,
          expiredPaymentOrders,
          courierBookings,
          mediaProcessed,
          externalMediaImported,
          expiredMediaUploads,
          mediaPurged,
          webhookDeliveries,
          invitationEmails,
          reviewInvitations,
          purgedNotificationHistory,
          integrityScheduled,
          integrityRuns,
          messagingDeliveries,
          messagingReclaimed,
          messagingEventsPurged,
          messagingVisitorResourcesPurged,
          messagingFollowUps,
          messagingAssignments,
          facebookProviderEvents,
          facebookResourcesPurged,
          facebookHistoricalSyncs,
          facebookAttachmentsRefreshed,
          instagramProviderEvents,
          instagramResourcesPurged,
          instagramHistoricalSyncs,
          instagramAttachmentsRefreshed,
          checkoutCartCleaned,
        },
        'Worker recovery tick.',
      );
    } catch {
      // Driver detail can include failed row values, contact data and credentials.
      logger?.info({ code: 'WORKER_TICK_FAILED' }, 'Worker recovery tick failed.');
    } finally {
      tickRunning = false;
    }
  };

  return {
    async start(): Promise<void> {
      if (started) {
        return;
      }

      let lastError: unknown;
      for (let attempt = 1; attempt <= 10; attempt += 1) {
        try {
          await options.database.ping();
          lastError = undefined;
          break;
        } catch (error) {
          lastError = error;
          if (attempt < 10) {
            await new Promise((resolve) => setTimeout(resolve, 1000));
          }
        }
      }
      if (lastError) throw lastError;
      started = true;
      logger?.info({}, 'Worker started.');
      await runTick();
      heartbeat = setInterval(() => {
        void runTick();
      }, options.heartbeatIntervalMs);
    },
    close(): Promise<void> {
      closePromise ??= (async () => {
        if (heartbeat) {
          clearInterval(heartbeat);
          heartbeat = undefined;
        }
        options.onClose?.();

        await options.database.close();
        logger?.info({}, 'Worker stopped.');
      })();
      return closePromise;
    },
  };
}
