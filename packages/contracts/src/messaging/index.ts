export type ChannelKind = 'WEBSITE' | 'FACEBOOK' | 'INSTAGRAM';
export const MAX_MESSAGING_BULK_ITEMS = 100;
export type ConversationStatus = 'NEW' | 'OPEN' | 'PENDING' | 'RESOLVED' | 'CLOSED';
export type ConversationPriority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
export type MessageDirection = 'INBOUND' | 'OUTBOUND' | 'INTERNAL';
export type MessageDeliveryState =
  | 'RECEIVED'
  | 'QUEUED'
  | 'SENDING'
  | 'SENT'
  | 'DELIVERED'
  | 'READ'
  | 'FAILED_TRANSIENT'
  | 'FAILED_PERMANENT'
  | 'UNKNOWN';

export interface ChannelCapabilities {
  readonly text: boolean;
  readonly attachments: boolean;
  readonly replies: boolean;
  readonly readReceipts: boolean;
  readonly maximumTextLength: number;
}

export interface AttachmentView {
  readonly id: string;
  readonly kind: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE' | 'STICKER' | 'PROVIDER_SHARE';
  readonly fileName: string | null;
  readonly mimeType: string | null;
  readonly byteSize: string | null;
  readonly width: number | null;
  readonly height: number | null;
  readonly securityStatus:
    'UPLOADING' | 'QUARANTINED' | 'AVAILABLE' | 'REJECTED' | 'PURGED' | 'REMOTE_ONLY';
  /** Authorization is still required; this is not a public object-storage URL. */
  readonly downloadPath: string | null;
}

export interface ConversationSummary {
  readonly id: string;
  readonly channel: {
    readonly kind: ChannelKind;
    readonly connectionId: string;
    readonly name: string;
  };
  readonly contact: {
    readonly id: string;
    readonly displayName: string | null;
    readonly username: string | null;
    readonly customerId: string | null;
    readonly customerNumber?: string | null;
    readonly linkStatus?: 'UNLINKED' | 'LINKED' | 'DISPUTED' | 'UNLINKED_BY_POLICY';
  };
  readonly status: ConversationStatus;
  readonly priority: ConversationPriority;
  readonly assignee: { readonly membershipId: string; readonly displayName: string } | null;
  readonly lastMessage: {
    readonly sequence: string;
    readonly preview: string;
    readonly direction: MessageDirection;
    readonly createdAt: string;
  } | null;
  readonly unreadCount: number;
  readonly isStarred?: boolean;
  readonly tags?: readonly MessagingTag[];
  readonly followUp?: ConversationFollowUpSummary | null;
  readonly needsReply?: boolean;
  readonly capabilities: ChannelCapabilities;
  readonly version: string;
}

export interface MessagingTag {
  readonly id: string;
  readonly label: string;
  readonly colorToken: string | null;
  readonly status: 'ACTIVE' | 'ARCHIVED';
  readonly version: string;
}

export interface ConversationFollowUpSummary {
  readonly id: string;
  readonly dueAt: string;
  readonly status: 'PENDING' | 'COMPLETED' | 'CANCELLED';
  readonly responsibleMembershipId: string | null;
  readonly isOverdue: boolean;
}

export interface InternalNoteView {
  readonly id: string;
  readonly conversationId: string;
  readonly author: { readonly membershipId: string; readonly displayName: string };
  readonly body: string;
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly deletedAt: string | null;
}

export interface SavedReplyView {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly shortcut: string | null;
  readonly category: string | null;
  readonly status: 'ACTIVE' | 'ARCHIVED';
  readonly version: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface AgentAvailabilityView {
  readonly membershipId: string;
  readonly displayName: string;
  readonly status: 'ONLINE' | 'BUSY' | 'AWAY' | 'OFFLINE';
  readonly capacity: number;
  readonly lastHeartbeatAt: string | null;
  readonly effectiveStatus: 'ONLINE' | 'BUSY' | 'AWAY' | 'OFFLINE';
  readonly version: string;
}

export interface BusinessHoursView {
  readonly id: string;
  readonly connectionId: string | null;
  readonly timezone: string;
  readonly weeklySchedule: Readonly<Record<string, readonly { start: string; end: string }[]>>;
  readonly exceptions: readonly {
    readonly id: string;
    readonly localDate: string;
    readonly intervals: readonly { start: string; end: string }[];
    readonly isClosed: boolean;
    readonly label: string | null;
  }[];
  readonly offlineAcceptsMessages: boolean;
  readonly manualClosureUntil: string | null;
  readonly version: string;
}

export interface FollowUpView extends ConversationFollowUpSummary {
  readonly conversationId: string;
  readonly contactDisplayName?: string | null;
  readonly channelKind?: ChannelKind | null;
  readonly note: string | null;
  readonly createdByMembershipId: string | null;
  readonly source?: 'STAFF' | 'CUSTOMER_FEEDBACK';
  readonly completedAt: string | null;
  readonly cancelledAt: string | null;
  readonly reminderSentAt: string | null;
  readonly version: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ConversationActivityView {
  readonly id: string;
  readonly type: string;
  readonly actorMembershipId: string | null;
  readonly actorDisplayName: string | null;
  readonly fromValue: unknown;
  readonly toValue: unknown;
  readonly reason: string | null;
  readonly createdAt: string;
}

export interface InboxCounts {
  readonly all: number;
  readonly mine: number;
  readonly unassigned: number;
  readonly unread: number;
  readonly new: number;
  readonly open: number;
  readonly pending: number;
  readonly resolved: number;
  readonly closed: number;
  readonly needingReply: number;
  readonly pendingFollowUps: number;
  readonly overdueFollowUps: number;
  readonly myOverdueFollowUps: number;
}

export interface InboxConversationPage extends CursorPage<ConversationSummary> {
  readonly scopeCounts?: Pick<InboxCounts, 'all' | 'mine' | 'unassigned'>;
}

export type ConversationFeedbackRating = 'HELPFUL' | 'NEEDS_FOLLOW_UP' | 'UNHELPFUL';

export interface ConversationFeedbackView {
  readonly rating: ConversationFeedbackRating;
  readonly note: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ChatProductCardPayload {
  readonly productId: string;
  readonly slug: string;
  readonly title: string;
  readonly variantId?: string | null;
  readonly variantLabel?: string | null;
  readonly priceAmount: string | null;
  readonly currency: string;
  readonly imageUrl: string | null;
  readonly inStock: boolean | null;
}

export interface ChatOrderSummaryItem {
  readonly id: string;
  readonly orderNumber: string;
  readonly status: string;
  readonly paymentStatus: string;
  readonly deliveryStatus: string;
  readonly totalAmount: string;
  readonly currency: string;
  readonly createdAt: string;
}

export interface MessagingReportFeedbackSummary {
  readonly totalResponses: number;
  readonly helpfulCount: number;
  readonly needsFollowUpCount: number;
  readonly unhelpfulCount: number;
  readonly helpfulRatePercent: number | null;
}

export const MESSAGING_REPORT_TIMEZONE = 'Asia/Dhaka';
export const MAX_MESSAGING_REPORT_DAYS = 366;

export interface MessagingReportTotals {
  readonly total: number;
  readonly new: number;
  readonly open: number;
  readonly pending: number;
  readonly resolved: number;
  readonly closed: number;
  readonly unanswered: number;
  readonly inboundMessages: number;
  readonly outboundMessages: number;
  readonly providerReplies: number;
  readonly reopened: number;
  readonly pendingFollowUps: number;
  readonly overdueFollowUps: number;
}

export interface MessagingReportDay {
  readonly date: string;
  readonly inboundMessages: number;
  readonly outboundMessages: number;
}

export interface MessagingReportHour {
  readonly hour: number;
  readonly inboundMessages: number;
  readonly outboundMessages: number;
}

export interface MessagingReportComparison {
  readonly previousFrom: string;
  readonly previousTo: string;
  readonly totalConversations: number;
  readonly inboundMessages: number;
  readonly outboundMessages: number;
  readonly averageFirstResponseSeconds: number | null;
  readonly averageResolutionSeconds: number | null;
}

export interface MessagingReportChannel {
  readonly channelKind: ChannelKind;
  readonly count: number;
  readonly inboundMessages: number;
  readonly outboundMessages: number;
  readonly providerReplies: number;
  readonly firstResponseCount: number;
  readonly averageFirstResponseSeconds: number | null;
}

export interface MessagingReportAgent {
  readonly membershipId: string;
  readonly displayName: string;
  readonly assigned: number;
  readonly outboundMessages: number;
  readonly firstResponseCount?: number;
  readonly averageFirstResponseSeconds?: number | null;
  readonly resolvedCount?: number;
}

export interface MessagingReportSummary {
  readonly from: string;
  readonly to: string;
  readonly totals: MessagingReportTotals;
  readonly response: {
    readonly firstResponseCount: number;
    readonly averageFirstResponseSeconds: number | null;
    readonly medianFirstResponseSeconds?: number | null;
    readonly p90FirstResponseSeconds?: number | null;
    readonly resolutionCount: number;
    readonly averageResolutionSeconds: number | null;
    readonly medianResolutionSeconds?: number | null;
    readonly p90ResolutionSeconds?: number | null;
  };
  readonly byChannel: readonly MessagingReportChannel[];
  readonly dailyActivity: readonly MessagingReportDay[];
  readonly hourlyActivity?: readonly MessagingReportHour[];
  readonly comparison?: MessagingReportComparison;
  readonly assigneeOptions: readonly { readonly membershipId: string; readonly displayName: string }[];
  readonly byAgent: readonly MessagingReportAgent[];
  readonly feedback?: MessagingReportFeedbackSummary;
}

export interface ConversationDetail extends ConversationSummary {
  readonly subject: string | null;
  readonly providerContext: Readonly<Record<string, unknown>>;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly replyEligibleUntil: string | null;
  readonly customerFollowUpRequested?: boolean;
}

export interface FacebookMessageReaction {
  readonly emoji: string | null;
  readonly reaction: string | null;
  readonly updatedAt: string;
}

export interface FacebookMessageEditEntry {
  readonly text: string | null;
  readonly editedAt: string;
  readonly editNumber: number;
}

export interface FacebookMessageMetadata {
  readonly reactions?: Readonly<Record<string, FacebookMessageReaction>>;
  readonly editHistory?: readonly FacebookMessageEditEntry[];
  readonly replyToMid?: string;
  readonly quickReplyPayload?: string;
  readonly postbackPayload?: string | null;
  readonly channel?: 'STANDBY';
}

export interface MessageView {
  readonly id: string;
  readonly conversationId: string;
  readonly sequence: string;
  readonly direction: MessageDirection;
  readonly sender: {
    readonly type: 'CONTACT' | 'STAFF' | 'SYSTEM' | 'PROVIDER';
    readonly id: string | null;
    readonly name: string | null;
  };
  readonly type: 'TEXT' | 'ATTACHMENT' | 'MIXED' | 'SYSTEM_EVENT';
  readonly clientMessageId: string | null;
  readonly replyToMessageId?: string | null;
  readonly text: string | null;
  readonly structuredPayload?: {
    readonly productCard?: ChatProductCardPayload;
    readonly facebook?: FacebookMessageMetadata;
  } | null;
  readonly attachments: readonly AttachmentView[];
  readonly delivery: {
    readonly state: MessageDeliveryState;
    readonly failureCode?: string;
    readonly canRetry: boolean;
  };
  readonly createdAt: string;
  readonly editedAt: string | null;
  readonly retractedAt: string | null;
}

export type StorefrontChatAvailability = 'AVAILABLE' | 'OFFLINE' | 'DISABLED';

export interface StorefrontChatConfig {
  readonly enabled: boolean;
  readonly availability: StorefrontChatAvailability;
  readonly acceptsMessages: boolean;
  readonly greeting: string;
  readonly offlineMessage: string;
  readonly responseExpectation?: {
    readonly label: string;
    readonly nextOpenAt: string | null;
    readonly timezone: string;
  };
  readonly capabilities: ChannelCapabilities;
  readonly attachmentPolicy: {
    readonly mimeTypes: readonly ('image/jpeg' | 'image/png' | 'image/webp')[];
    readonly maximumBytes: number;
    readonly maximumCount: number;
  };
}

export interface StorefrontVisitorSessionView {
  readonly id: string;
  readonly status: 'ACTIVE';
  readonly expiresAt: string;
  readonly isCustomerLinked: boolean;
}

export interface StorefrontConversationView {
  readonly id: string;
  readonly status: ConversationStatus;
  readonly lastMessageSequence: string;
  readonly lastReadSequence: string;
  readonly capabilities: ChannelCapabilities;
  readonly context: StorefrontConversationContext | null;
  readonly assigneeFirstName?: string | null;
  readonly feedback?: ConversationFeedbackView | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface StorefrontConversationContext {
  readonly pageType: 'HOME' | 'PRODUCT' | 'CATEGORY' | 'CART' | 'CHECKOUT' | 'OTHER';
  readonly path: string;
  readonly productId: string | null;
  readonly variantId: string | null;
  readonly productTitle: string | null;
  readonly product?: ChatProductCardPayload | null;
  readonly capturedAt: string;
}

export interface StorefrontChatCustomerSummary {
  readonly firstName: string;
  readonly displayName: string;
  readonly isVerified: true;
}

export interface StorefrontConversationListItem {
  readonly id: string;
  readonly status: ConversationStatus;
  readonly lastMessagePreview: string | null;
  readonly lastMessageDirection: MessageDirection | null;
  readonly lastMessageAt: string | null;
  readonly unreadCount: number;
  readonly context: StorefrontConversationContext | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface StorefrontChatBootstrap {
  readonly config: StorefrontChatConfig;
  readonly session: StorefrontVisitorSessionView;
  readonly conversation: StorefrontConversationView;
  readonly customer?: StorefrontChatCustomerSummary | null;
}

export interface StorefrontAttachmentUploadView {
  readonly id: string;
  readonly assetId: string;
  readonly conversationId: string;
  readonly status: 'PENDING' | 'PROCESSING' | 'AVAILABLE' | 'REJECTED' | 'EXPIRED' | 'ATTACHED';
  readonly fileName: string;
  readonly mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  readonly byteSize: number;
  readonly expiresAt: string;
}

export interface MessagingEvent {
  readonly eventId: string;
  readonly cursor: string;
  readonly type: string;
  readonly conversationId: string | null;
  readonly aggregateId: string;
  readonly aggregateVersion: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly createdAt: string;
}

export interface CursorPage<T> {
  readonly data: readonly T[];
  readonly pagination: { readonly nextCursor: string | null; readonly hasMore: boolean };
}

export type DeliveryOutcome =
  | {
      readonly type: 'ACCEPTED';
      readonly providerMessageId: string;
      readonly providerRequestId?: string;
    }
  | { readonly type: 'TRANSIENT_FAILURE'; readonly code: string; readonly retryAfter?: string }
  | { readonly type: 'PERMANENT_FAILURE'; readonly code: string; readonly safeMessage: string }
  | { readonly type: 'UNKNOWN'; readonly code: string; readonly reconciliationKey?: string };

export interface MessagingErrorBody {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details?: Readonly<Record<string, unknown>>;
    readonly requestId?: string;
  };
}

export type FacebookConnectionStatus =
  | 'AUTHORIZATION_PENDING'
  | 'CONNECTED'
  | 'LIMITED_PERMISSIONS'
  | 'WEBHOOK_INCOMPLETE'
  | 'ROUTING_UNVERIFIED'
  | 'NEEDS_REAUTHORIZATION'
  | 'SUSPENDED'
  | 'DISCONNECTED'
  | 'ERROR';

export interface FacebookIntegrationAvailability {
  readonly configured: boolean;
  readonly graphApiVersion: string | null;
  readonly requiredScopes: readonly string[];
  readonly oauthCallbackUrl: string | null;
  readonly deauthorizeCallbackUrl?: string | null;
  readonly dataDeletionCallbackUrl?: string | null;
}

export interface FacebookEligiblePage {
  readonly pageId: string;
  readonly name: string;
  readonly category: string | null;
  readonly tasks: readonly string[];
  readonly grantedScopes: readonly string[];
  readonly isEligible: boolean;
  readonly ineligibilityReasons: readonly string[];
}

export interface FacebookConnectionView {
  readonly id: string;
  readonly pageId: string;
  readonly pageName: string;
  readonly status: FacebookConnectionStatus;
  readonly graphApiVersion: string;
  readonly grantedScopes: readonly string[];
  readonly missingScopes: readonly string[];
  readonly permissionReviewStatus:
    'UNKNOWN' | 'DEVELOPMENT_ONLY' | 'APP_REVIEW_PENDING' | 'ADVANCED_ACCESS_CONFIRMED';
  readonly subscribedFields: readonly string[];
  readonly webhookSubscriptionHealthy: boolean;
  readonly credentialHealthy: boolean;
  readonly lastWebhookAt: string | null;
  readonly lastInboundAt: string | null;
  readonly lastOutboundAt: string | null;
  readonly lastVerifiedAt: string | null;
  readonly lastErrorCode: string | null;
  readonly lastErrorSubcode?: number | null;
  readonly disconnectedAt: string | null;
  readonly tokenExpiresAt?: string | null;
  readonly dataAccessExpiresAt?: string | null;
  readonly tokenLastDebuggedAt?: string | null;
  readonly tokenIsValid?: boolean | null;
  readonly policyStatus?: 'CLEAR' | 'WARNING' | 'BLOCKED';
  readonly policyReason?: string | null;
  readonly policyUpdatedAt?: string | null;
  readonly rateLimitedUntil?: string | null;
  readonly usagePercent?: number | null;
  readonly latestSyncId?: string | null;
  readonly readiness: {
    readonly authorization: 'READY' | 'INCOMPLETE' | 'NEEDS_REAUTHORIZATION';
    readonly webhook: 'READY' | 'NOT_SUBSCRIBED' | 'UNHEALTHY';
    readonly routing: 'UNVERIFIED' | 'OWNER_CONFIRMED' | 'CONFLICT';
    readonly inbound: 'UNVERIFIED' | 'OBSERVED';
    readonly outbound: 'UNVERIFIED' | 'OBSERVED';
    readonly history:
      'NOT_STARTED' | 'IN_PROGRESS' | 'PROVIDER_EXHAUSTED' | 'FAILED' | 'UNAVAILABLE';
    readonly operational: 'NOT_RUN' | 'PASSED' | 'FAILED';
    readonly isOperational: boolean;
    readonly blockers: readonly string[];
  };
  readonly version: string;
}

export interface FacebookOAuthStartView {
  readonly authorizationUrl: string;
  readonly attemptId: string;
  readonly expiresAt: string;
}

export interface FacebookOAuthStatusView {
  readonly attemptId: string;
  readonly status: 'PENDING' | 'AUTHORIZED' | 'CONSUMED' | 'FAILED' | 'EXPIRED';
  readonly pages: readonly FacebookEligiblePage[];
  readonly errorCode: string | null;
  readonly expiresAt: string;
}

export interface FacebookReplyEligibility {
  readonly allowed: boolean;
  readonly reason:
    | 'ELIGIBLE'
    | 'NO_CUSTOMER_MESSAGE'
    | 'WINDOW_CLOSED'
    | 'CONNECTION_UNAVAILABLE'
    | 'PERMISSION_MISSING'
    | 'ACTIVATION_INCOMPLETE'
    | 'UNSUPPORTED_CONTENT';
  readonly eligibleUntil: string | null;
  readonly windowMode?: 'STANDARD_24H' | 'HUMAN_AGENT_7D' | 'CLOSED';
  readonly supportedAttachmentMimeTypes: readonly string[];
  readonly nextAction:
    'REPLY' | 'WAIT_FOR_CUSTOMER' | 'REAUTHORIZE' | 'REVIEW_ACTIVATION' | 'CONTACT_UNAVAILABLE';
}

export interface FacebookSyncView {
  readonly id: string;
  readonly connectionId: string;
  readonly status: 'PENDING' | 'PROCESSING' | 'PAUSED' | 'COMPLETED' | 'FAILED';
  readonly importedConversations: number;
  readonly importedMessages: number;
  readonly duplicateMessages: number;
  readonly attachmentFailures: number;
  readonly coverageStatus: 'UNKNOWN' | 'PARTIAL' | 'PROVIDER_EXHAUSTED' | 'UNAVAILABLE';
  readonly errorCount: number;
  readonly lastErrorCode: string | null;
  readonly startedAt: string | null;
  readonly completedAt: string | null;
  readonly lastSuccessfulAt: string | null;
  readonly updatedAt: string;
}

export type InstagramConnectionStatus =
  | 'AUTHORIZATION_PENDING'
  | 'CONNECTED'
  | 'LIMITED_PERMISSIONS'
  | 'WEBHOOK_INCOMPLETE'
  | 'NEEDS_REAUTHORIZATION'
  | 'SUSPENDED'
  | 'DISCONNECTED'
  | 'ERROR';

export interface InstagramIntegrationAvailability {
  readonly configured: boolean;
  readonly authorizationMethod: 'FACEBOOK_LOGIN';
  readonly graphApiVersion: string | null;
  readonly requiredScopes: readonly string[];
  readonly oauthCallbackUrl: string | null;
  readonly limitations: readonly string[];
}

export interface InstagramEligibleAccount {
  readonly instagramAccountId: string;
  readonly pageId: string;
  readonly username: string | null;
  readonly displayName: string;
  readonly profilePictureUrl: string | null;
  readonly accountType: string | null;
  readonly pageName: string;
  readonly pageTasks: readonly string[];
  readonly grantedScopes: readonly string[];
  readonly isEligible: boolean;
  readonly ineligibilityReasons: readonly string[];
}

export interface InstagramConnectionView {
  readonly id: string;
  readonly instagramAccountId: string;
  readonly pageId: string;
  readonly pageName: string;
  readonly username: string | null;
  readonly displayName: string;
  readonly accountType: string | null;
  readonly authorizationMethod: 'FACEBOOK_LOGIN';
  readonly status: InstagramConnectionStatus;
  readonly graphApiVersion: string;
  readonly requiredScopes: readonly string[];
  readonly grantedScopes: readonly string[];
  readonly missingScopes: readonly string[];
  readonly pageTasks: readonly string[];
  readonly permissionReviewStatus:
    'UNKNOWN' | 'DEVELOPMENT_ONLY' | 'APP_REVIEW_PENDING' | 'ADVANCED_ACCESS_CONFIRMED';
  readonly subscribedFields: readonly string[];
  readonly webhookSubscriptionHealthy: boolean;
  readonly credentialHealthy: boolean;
  readonly lastWebhookAt: string | null;
  readonly lastInboundAt: string | null;
  readonly lastOutboundAt: string | null;
  readonly lastVerifiedAt: string | null;
  readonly lastErrorCode: string | null;
  readonly lastErrorSubcode?: number | null;
  readonly tokenExpiresAt?: string | null;
  readonly dataAccessExpiresAt?: string | null;
  readonly tokenLastDebuggedAt?: string | null;
  readonly tokenIsValid?: boolean | null;
  readonly policyStatus?: 'CLEAR' | 'WARNING' | 'BLOCKED';
  readonly policyReason?: string | null;
  readonly policyUpdatedAt?: string | null;
  readonly rateLimitedUntil?: string | null;
  readonly usagePercent?: number | null;
  readonly disconnectedAt: string | null;
  readonly latestSyncId: string | null;
  readonly readiness: {
    readonly authorization: 'READY' | 'INCOMPLETE' | 'NEEDS_REAUTHORIZATION';
    readonly webhook: 'READY' | 'NOT_SUBSCRIBED' | 'UNHEALTHY';
    readonly inbound: 'UNVERIFIED' | 'OBSERVED';
    readonly outbound: 'UNVERIFIED' | 'OBSERVED';
    readonly history:
      'NOT_STARTED' | 'IN_PROGRESS' | 'PROVIDER_EXHAUSTED' | 'FAILED' | 'UNAVAILABLE';
    readonly isOperational: boolean;
    readonly blockers: readonly string[];
  };
  readonly version: string;
}

export interface InstagramOAuthStatusView {
  readonly attemptId: string;
  readonly status: 'PENDING' | 'AUTHORIZED' | 'CONSUMED' | 'FAILED' | 'EXPIRED';
  readonly accounts: readonly InstagramEligibleAccount[];
  readonly errorCode: string | null;
  readonly expiresAt: string;
}

export interface InstagramReplyEligibility {
  readonly allowed: boolean;
  readonly reason:
    | 'ELIGIBLE'
    | 'NO_CUSTOMER_MESSAGE'
    | 'WINDOW_CLOSED'
    | 'CONNECTION_UNAVAILABLE'
    | 'PERMISSION_MISSING'
    | 'ACTIVATION_INCOMPLETE'
    | 'UNSUPPORTED_CONTENT';
  readonly eligibleUntil: string | null;
  readonly windowMode?: 'STANDARD_24H' | 'HUMAN_AGENT_7D' | 'CLOSED';
  readonly supportedAttachmentMimeTypes: readonly string[];
  readonly nextAction:
    'REPLY' | 'WAIT_FOR_CUSTOMER' | 'REAUTHORIZE' | 'REVIEW_ACTIVATION' | 'CONTACT_UNAVAILABLE';
}

export interface InstagramSyncView {
  readonly id: string;
  readonly connectionId: string;
  readonly status: 'PENDING' | 'PROCESSING' | 'PAUSED' | 'COMPLETED' | 'FAILED';
  readonly importedConversations: number;
  readonly importedMessages: number;
  readonly duplicateMessages: number;
  readonly attachmentFailures: number;
  readonly coverageStatus: 'UNKNOWN' | 'PARTIAL' | 'PROVIDER_EXHAUSTED' | 'UNAVAILABLE';
  readonly errorCount: number;
  readonly lastErrorCode: string | null;
  readonly startedAt: string | null;
  readonly completedAt: string | null;
  readonly lastSuccessfulAt: string | null;
  readonly updatedAt: string;
}
