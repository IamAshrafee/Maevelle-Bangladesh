import { createHash } from 'node:crypto';
import { sql, type Kysely } from 'kysely';

import type {
  InstagramConnectionView,
  InstagramEligibleAccount,
  InstagramOAuthStatusView,
  InstagramReplyEligibility,
  InstagramSyncView,
} from '@maevelle/contracts/messaging';
import {
  decryptSecret,
  encryptSecret,
  generateOpaqueToken,
  type EncryptionKey,
} from '@maevelle/security';
import type { DatabaseSchema } from '../index.js';
import { appendAuditEvent } from '../platform.js';
import { acceptInboundMessage, appendRealtimeEvent, MessagingDomainError } from './index.js';
import { storeMetaOutboundReply, type MetaOutboundReply } from './meta-outbound.js';
import { hasMetaMessageReference, lockMetaMessageReference } from './meta-references.js';
import { metaMessagingEvents } from './meta-webhook-events.js';

type Db = Kysely<DatabaseSchema>;

export const INSTAGRAM_REQUIRED_SCOPES = [
  'pages_show_list',
  'pages_manage_metadata',
  'instagram_basic',
  'instagram_manage_messages',
] as const;
export const INSTAGRAM_WEBHOOK_FIELDS = [
  'messages',
  'messaging_postbacks',
  'messaging_reactions',
] as const;

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
function iso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

export async function createInstagramOAuthAttempt(
  db: Db,
  input: {
    organizationId: string;
    actorId: string;
    membershipId: string;
    scopes: readonly string[];
  },
) {
  const state = generateOpaqueToken(32);
  const result = await sql<{
    id: string;
    expires_at: Date;
  }>`insert into messaging.instagram_oauth_attempts(organization_id,actor_id,membership_id,state_digest,requested_scopes,expires_at)
    values(${input.organizationId},${input.actorId},${input.membershipId},${digest(state)},${input.scopes}::text[],now()+interval '10 minutes') returning id,expires_at`.execute(
    db,
  );
  return { id: result.rows[0]!.id, state, expiresAt: result.rows[0]!.expires_at.toISOString() };
}

export async function authorizeInstagramOAuthAttempt(
  db: Db,
  input: {
    state: string;
    userToken: string;
    grantedScopes: readonly string[];
    accounts: readonly {
      id: string;
      username: string | null;
      name: string;
      profilePictureUrl: string | null;
      accountType: string | null;
      pageId: string;
      pageName: string;
      pageAccessToken: string;
      pageTasks: readonly string[];
    }[];
    authorizedMetaUserId?: string | null;
    tokenMetadata?: {
      readonly tokenType: string | null;
      readonly tokenExpiresAt: Date | null;
      readonly dataAccessExpiresAt: Date | null;
      readonly tokenIsValid: boolean | null;
      readonly tokenLastDebuggedAt: Date | null;
    };
    encryptionKey: EncryptionKey;
  },
): Promise<string> {
  return db.transaction().execute(async (tx) => {
    const found = await sql<{
      id: string;
      status: string;
      expires_at: Date;
    }>`select id,status,expires_at from messaging.instagram_oauth_attempts where state_digest=${digest(input.state)} for update`.execute(
      tx,
    );
    const attempt = found.rows[0];
    if (!attempt || attempt.status !== 'PENDING' || attempt.expires_at <= new Date())
      throw new MessagingDomainError(
        'VALIDATION_FAILED',
        'Instagram authorization state is invalid or expired.',
      );
    const missingScopes = INSTAGRAM_REQUIRED_SCOPES.filter(
      (scope) => !input.grantedScopes.includes(scope),
    );
    const safeAccounts: InstagramEligibleAccount[] = input.accounts.map((account) => ({
      instagramAccountId: account.id,
      pageId: account.pageId,
      username: account.username,
      displayName: account.name,
      profilePictureUrl: account.profilePictureUrl,
      accountType: account.accountType,
      pageName: account.pageName,
      pageTasks: account.pageTasks,
      grantedScopes: input.grantedScopes,
      isEligible: account.pageTasks.includes('MESSAGING') && missingScopes.length === 0,
      ineligibilityReasons: [
        ...(!account.pageTasks.includes('MESSAGING') ? ['PAGE_MESSAGING_TASK_REQUIRED'] : []),
        ...missingScopes.map((scope) => `MISSING_${scope.toUpperCase()}`),
      ],
    }));
    const encrypted = encryptSecret(
      JSON.stringify({
        userToken: input.userToken,
        accounts: input.accounts,
        authorizedMetaUserId: input.authorizedMetaUserId ?? null,
        tokenMetadata: input.tokenMetadata
          ? {
              tokenType: input.tokenMetadata.tokenType,
              tokenExpiresAt: input.tokenMetadata.tokenExpiresAt?.toISOString() ?? null,
              dataAccessExpiresAt: input.tokenMetadata.dataAccessExpiresAt?.toISOString() ?? null,
              tokenIsValid: input.tokenMetadata.tokenIsValid,
              tokenLastDebuggedAt: input.tokenMetadata.tokenLastDebuggedAt?.toISOString() ?? null,
            }
          : null,
      }),
      input.encryptionKey,
    );
    await sql`update messaging.instagram_oauth_attempts set status='AUTHORIZED',granted_scopes=${input.grantedScopes}::text[],authorization_ciphertext=${encrypted},authorization_key_id=${input.encryptionKey.id},authorized_meta_user_id=${input.authorizedMetaUserId ?? null},eligible_accounts=${JSON.stringify(safeAccounts)}::jsonb,authorized_at=now(),updated_at=now() where id=${attempt.id}`.execute(
      tx,
    );
    return attempt.id;
  });
}

export async function failInstagramOAuthAttempt(
  db: Db,
  state: string,
  code: string,
): Promise<void> {
  await sql`update messaging.instagram_oauth_attempts set status='FAILED',error_code=${code},updated_at=now() where state_digest=${digest(state)} and status='PENDING'`.execute(
    db,
  );
}

export async function getInstagramOAuthStatus(
  db: Db,
  input: { organizationId: string; actorId: string; membershipId: string; attemptId: string },
): Promise<InstagramOAuthStatusView> {
  const result = await sql<{
    id: string;
    status: InstagramOAuthStatusView['status'];
    eligible_accounts: unknown;
    error_code: string | null;
    expires_at: Date;
  }>`select id,case when status in('PENDING','AUTHORIZED','CONSUMED','FAILED') then status else 'EXPIRED' end status,eligible_accounts,error_code,expires_at from messaging.instagram_oauth_attempts where organization_id=${input.organizationId} and actor_id=${input.actorId} and membership_id=${input.membershipId} and id=${input.attemptId}::uuid`.execute(
    db,
  );
  const row = result.rows[0];
  if (!row)
    throw new MessagingDomainError(
      'CONVERSATION_NOT_FOUND',
      'Instagram authorization attempt was not found.',
    );
  return {
    attemptId: row.id,
    status: row.expires_at <= new Date() && row.status === 'PENDING' ? 'EXPIRED' : row.status,
    accounts: Array.isArray(row.eligible_accounts)
      ? (row.eligible_accounts as InstagramEligibleAccount[])
      : [],
    errorCode: row.error_code,
    expiresAt: row.expires_at.toISOString(),
  };
}

export async function connectInstagramAccount(
  db: Db,
  input: {
    organizationId: string;
    actorId: string;
    membershipId: string;
    attemptId: string;
    instagramAccountId: string;
    appId: string;
    graphApiVersion: string;
    requiredScopes: readonly string[];
    encryptionKey: EncryptionKey;
  },
): Promise<string> {
  return db.transaction().execute(async (tx) => {
    const found = await sql<{
      status: string;
      authorization_ciphertext: string | null;
      authorization_key_id: string | null;
      granted_scopes: string[];
      expires_at: Date;
    }>`select status,authorization_ciphertext,authorization_key_id,granted_scopes,expires_at from messaging.instagram_oauth_attempts where organization_id=${input.organizationId} and actor_id=${input.actorId} and membership_id=${input.membershipId} and id=${input.attemptId}::uuid for update`.execute(
      tx,
    );
    const attempt = found.rows[0];
    if (
      !attempt ||
      attempt.status !== 'AUTHORIZED' ||
      attempt.expires_at <= new Date() ||
      !attempt.authorization_ciphertext ||
      attempt.authorization_key_id !== input.encryptionKey.id
    )
      throw new MessagingDomainError(
        'VALIDATION_FAILED',
        'Instagram authorization is not ready for account selection.',
      );
    const authorization = JSON.parse(
      decryptSecret(attempt.authorization_ciphertext, input.encryptionKey),
    ) as {
      accounts: Array<{
        id: string;
        username: string | null;
        name: string;
        profilePictureUrl: string | null;
        accountType: string | null;
        pageId: string;
        pageName: string;
        pageAccessToken: string;
        pageTasks: string[];
      }>;
      authorizedMetaUserId?: string | null;
      tokenMetadata?: {
        tokenType: string | null;
        tokenExpiresAt: string | null;
        dataAccessExpiresAt: string | null;
        tokenIsValid: boolean | null;
        tokenLastDebuggedAt: string | null;
      } | null;
    };
    const authorizedMetaUserId = authorization.authorizedMetaUserId ?? null;
    const tokenMetadata = authorization.tokenMetadata ?? null;
    const account = authorization.accounts.find(
      (candidate) => candidate.id === input.instagramAccountId,
    );
    if (!account || !account.pageTasks.includes('MESSAGING'))
      throw new MessagingDomainError(
        'VALIDATION_FAILED',
        'The selected Instagram account is not eligible for messaging.',
      );
    const missingScopes = input.requiredScopes.filter(
      (scope) => !attempt.granted_scopes.includes(scope),
    );
    await sql`select pg_advisory_xact_lock(hashtextextended(${`instagram:${input.appId}:${account.id}`},0))`.execute(
      tx,
    );
    const prior = await sql<{
      organization_id: string;
      channel_connection_id: string;
      integration_account_id: string;
    }>`select organization_id,channel_connection_id,integration_account_id from messaging.instagram_connection_state where app_id=${input.appId} and instagram_account_id=${account.id} for update`.execute(
      tx,
    );
    if (prior.rows[0] && prior.rows[0].organization_id !== input.organizationId)
      throw new MessagingDomainError(
        'VALIDATION_FAILED',
        'This Instagram account is already connected to another organization.',
      );
    const stateStatus = missingScopes.length ? 'LIMITED_PERMISSIONS' : 'WEBHOOK_INCOMPLETE';
    const secret = encryptSecret(
      JSON.stringify({ pageAccessToken: account.pageAccessToken }),
      input.encryptionKey,
    );
    let connectionId: string;
    if (prior.rows[0]) {
      connectionId = prior.rows[0].channel_connection_id;
      await sql`update integrations.integration_accounts set name=${account.name},external_account_id=${account.id},status='ACTIVE',non_secret_config=${JSON.stringify({ pageId: account.pageId, username: account.username, authorizationMethod: 'FACEBOOK_LOGIN', graphApiVersion: input.graphApiVersion })}::jsonb,updated_at=now(),version=version+1 where organization_id=${input.organizationId} and id=${prior.rows[0].integration_account_id}`.execute(
        tx,
      );
      await sql`insert into integrations.provider_credentials(integration_account_id,organization_id,secret_ciphertext,secret_key_id) values(${prior.rows[0].integration_account_id},${input.organizationId},${secret},${input.encryptionKey.id}) on conflict(integration_account_id) do update set secret_ciphertext=excluded.secret_ciphertext,secret_key_id=excluded.secret_key_id,credential_version=integrations.provider_credentials.credential_version+1,updated_at=now()`.execute(
        tx,
      );
      await sql`update messaging.channel_connections set display_name=${account.name},status=${missingScopes.length ? 'DEGRADED' : 'ACTIVE'},provider_account_id=${account.id},last_error_code=null,updated_at=now(),version=version+1 where organization_id=${input.organizationId} and id=${connectionId}`.execute(
        tx,
      );
      await sql`update messaging.instagram_connection_state set page_id=${account.pageId},page_name=${account.pageName},username=${account.username},account_type=${account.accountType},status=${stateStatus},graph_api_version=${input.graphApiVersion},granted_scopes=${attempt.granted_scopes}::text[],required_scopes=${input.requiredScopes}::text[],page_tasks=${account.pageTasks}::text[],credential_healthy=true,webhook_subscription_healthy=false,subscribed_fields='{}',authorized_meta_user_id=coalesce(${authorizedMetaUserId},authorized_meta_user_id),token_type=coalesce(${tokenMetadata?.tokenType ?? null},token_type),token_expires_at=${tokenMetadata?.tokenExpiresAt ?? null}::timestamptz,data_access_expires_at=${tokenMetadata?.dataAccessExpiresAt ?? null}::timestamptz,token_is_valid=coalesce(${tokenMetadata?.tokenIsValid ?? null}::boolean,true),token_last_debugged_at=${tokenMetadata?.tokenLastDebuggedAt ?? null}::timestamptz,disconnected_at=null,disconnected_by_actor_id=null,last_error_code=null,updated_at=now(),version=version+1 where organization_id=${input.organizationId} and channel_connection_id=${connectionId}`.execute(
        tx,
      );
    } else {
      const integration = await sql<{
        id: string;
      }>`insert into integrations.integrations(organization_id,provider_code,integration_type,name,status) values(${input.organizationId},'META_INSTAGRAM','MESSAGING','Instagram Direct','ACTIVE') on conflict(organization_id,provider_code,integration_type) do update set status='ACTIVE',updated_at=now(),version=integrations.integrations.version+1 returning id`.execute(
        tx,
      );
      const integrationAccount = await sql<{
        id: string;
      }>`insert into integrations.integration_accounts(organization_id,integration_id,external_account_id,name,status,non_secret_config,secret_reference) values(${input.organizationId},${integration.rows[0]!.id},${account.id},${account.name},'ACTIVE',${JSON.stringify({ pageId: account.pageId, username: account.username, authorizationMethod: 'FACEBOOK_LOGIN', graphApiVersion: input.graphApiVersion })}::jsonb,'DATABASE_ENCRYPTED') returning id`.execute(
        tx,
      );
      await sql`insert into integrations.provider_credentials(integration_account_id,organization_id,secret_ciphertext,secret_key_id) values(${integrationAccount.rows[0]!.id},${input.organizationId},${secret},${input.encryptionKey.id})`.execute(
        tx,
      );
      const connection = await sql<{
        id: string;
      }>`insert into messaging.channel_connections(organization_id,channel_kind,display_name,status,provider_account_id,integration_account_id,capability_snapshot,configuration) values(${input.organizationId},'INSTAGRAM',${account.name},${missingScopes.length ? 'DEGRADED' : 'ACTIVE'},${account.id},${integrationAccount.rows[0]!.id},${JSON.stringify({ text: true, attachments: true, replies: true, readReceipts: true, maximumTextLength: 1000 })}::jsonb,${JSON.stringify({ authorizationMethod: 'FACEBOOK_LOGIN', graphApiVersion: input.graphApiVersion, pageId: account.pageId, username: account.username })}::jsonb) returning id`.execute(
        tx,
      );
      connectionId = connection.rows[0]!.id;
      await sql`insert into messaging.instagram_connection_state(organization_id,channel_connection_id,integration_account_id,app_id,page_id,page_name,instagram_account_id,username,account_type,status,graph_api_version,granted_scopes,required_scopes,page_tasks,authorized_meta_user_id,token_type,token_expires_at,data_access_expires_at,token_is_valid,token_last_debugged_at) values(${input.organizationId},${connectionId},${integrationAccount.rows[0]!.id},${input.appId},${account.pageId},${account.pageName},${account.id},${account.username},${account.accountType},${stateStatus},${input.graphApiVersion},${attempt.granted_scopes}::text[],${input.requiredScopes}::text[],${account.pageTasks}::text[],${authorizedMetaUserId},${tokenMetadata?.tokenType ?? null},${tokenMetadata?.tokenExpiresAt ?? null}::timestamptz,${tokenMetadata?.dataAccessExpiresAt ?? null}::timestamptz,${tokenMetadata?.tokenIsValid ?? true}::boolean,${tokenMetadata?.tokenLastDebuggedAt ?? null}::timestamptz)`.execute(
        tx,
      );
    }
    await sql`update messaging.instagram_oauth_attempts set status='CONSUMED',authorization_ciphertext=null,authorization_key_id=null,consumed_at=now(),updated_at=now() where id=${input.attemptId}::uuid`.execute(
      tx,
    );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      actorType: 'USER',
      action: prior.rows[0] ? 'messaging.instagram.reauthorized' : 'messaging.instagram.connected',
      targetType: 'messaging.channel_connection',
      targetId: connectionId,
      metadata: { instagramAccountId: account.id, pageId: account.pageId, missingScopes },
    });
    return connectionId;
  });
}

interface ConnectionRow {
  id: string;
  instagram_account_id: string;
  page_id: string;
  page_name: string;
  username: string | null;
  display_name: string;
  account_type: string | null;
  instagram_status: InstagramConnectionView['status'];
  graph_api_version: string;
  granted_scopes: string[];
  required_scopes: string[];
  page_tasks: string[];
  subscribed_fields: string[];
  permission_review_status: InstagramConnectionView['permissionReviewStatus'];
  webhook_subscription_healthy: boolean;
  credential_healthy: boolean;
  last_webhook_at: Date | null;
  last_inbound_at: Date | null;
  last_outbound_at: Date | null;
  last_verified_at: Date | null;
  last_error_code: string | null;
  last_error_subcode: number | null;
  token_expires_at: Date | null;
  data_access_expires_at: Date | null;
  token_last_debugged_at: Date | null;
  token_is_valid: boolean | null;
  policy_status: 'CLEAR' | 'WARNING' | 'BLOCKED';
  policy_reason: string | null;
  policy_updated_at: Date | null;
  rate_limited_until: Date | null;
  usage_percent: number | null;
  disconnected_at: Date | null;
  version: string;
  sync_id: string | null;
  sync_status: InstagramSyncView['status'] | null;
  coverage_status: InstagramSyncView['coverageStatus'] | null;
}

function mapConnection(row: ConnectionRow): InstagramConnectionView {
  const missingScopes = row.required_scopes.filter((scope) => !row.granted_scopes.includes(scope));
  const authorization = !row.credential_healthy
    ? 'NEEDS_REAUTHORIZATION'
    : missingScopes.length
      ? 'INCOMPLETE'
      : 'READY';
  const webhook = row.webhook_subscription_healthy
    ? 'READY'
    : row.last_verified_at
      ? 'UNHEALTHY'
      : 'NOT_SUBSCRIBED';
  const history =
    row.coverage_status === 'PROVIDER_EXHAUSTED'
      ? 'PROVIDER_EXHAUSTED'
      : row.coverage_status === 'UNAVAILABLE'
        ? 'UNAVAILABLE'
        : row.sync_status === 'FAILED'
          ? 'FAILED'
          : ['PENDING', 'PROCESSING'].includes(row.sync_status ?? '')
            ? 'IN_PROGRESS'
            : 'NOT_STARTED';
  const blockers = [
    ...(authorization !== 'READY' ? [`AUTHORIZATION_${authorization}`] : []),
    ...(row.permission_review_status !== 'ADVANCED_ACCESS_CONFIRMED'
      ? ['ADVANCED_ACCESS_NOT_CONFIRMED']
      : []),
    ...(webhook !== 'READY' ? [`WEBHOOK_${webhook}`] : []),
    ...(!row.last_inbound_at ? ['INBOUND_NOT_OBSERVED'] : []),
    ...(!row.last_outbound_at ? ['OUTBOUND_NOT_OBSERVED'] : []),
  ];
  return {
    id: row.id,
    instagramAccountId: row.instagram_account_id,
    pageId: row.page_id,
    pageName: row.page_name,
    username: row.username,
    displayName: row.display_name,
    accountType: row.account_type,
    authorizationMethod: 'FACEBOOK_LOGIN',
    status: row.instagram_status,
    graphApiVersion: row.graph_api_version,
    requiredScopes: row.required_scopes,
    grantedScopes: row.granted_scopes,
    missingScopes,
    pageTasks: row.page_tasks,
    permissionReviewStatus: row.permission_review_status,
    subscribedFields: row.subscribed_fields,
    webhookSubscriptionHealthy: row.webhook_subscription_healthy,
    credentialHealthy: row.credential_healthy,
    lastWebhookAt: iso(row.last_webhook_at),
    lastInboundAt: iso(row.last_inbound_at),
    lastOutboundAt: iso(row.last_outbound_at),
    lastVerifiedAt: iso(row.last_verified_at),
    lastErrorCode: row.last_error_code,
    lastErrorSubcode: row.last_error_subcode,
    tokenExpiresAt: iso(row.token_expires_at),
    dataAccessExpiresAt: iso(row.data_access_expires_at),
    tokenLastDebuggedAt: iso(row.token_last_debugged_at),
    tokenIsValid: row.token_is_valid,
    policyStatus: row.policy_status,
    policyReason: row.policy_reason,
    policyUpdatedAt: iso(row.policy_updated_at),
    rateLimitedUntil: iso(row.rate_limited_until),
    usagePercent: row.usage_percent,
    disconnectedAt: iso(row.disconnected_at),
    latestSyncId: row.sync_id,
    readiness: {
      authorization,
      webhook,
      inbound: row.last_inbound_at ? 'OBSERVED' : 'UNVERIFIED',
      outbound: row.last_outbound_at ? 'OBSERVED' : 'UNVERIFIED',
      history,
      isOperational: blockers.length === 0,
      blockers,
    },
    version: row.version,
  };
}

const connectionSelect = sql.raw(
  `select cc.id,state.instagram_account_id,state.page_id,state.page_name,state.username,cc.display_name,state.account_type,state.status instagram_status,state.graph_api_version,state.granted_scopes,state.required_scopes,state.page_tasks,state.subscribed_fields,state.permission_review_status,state.webhook_subscription_healthy,state.credential_healthy,state.last_webhook_at,state.last_inbound_at,state.last_outbound_at,state.last_verified_at,state.last_error_code,state.last_error_subcode,state.token_expires_at,state.data_access_expires_at,state.token_last_debugged_at,state.token_is_valid,state.policy_status,state.policy_reason,state.policy_updated_at,state.rate_limited_until,state.usage_percent,state.disconnected_at,state.version::text,sync.id sync_id,sync.status sync_status,sync.coverage_status from messaging.channel_connections cc join messaging.instagram_connection_state state on state.organization_id=cc.organization_id and state.channel_connection_id=cc.id left join lateral(select job.id,job.status,job.coverage_status from messaging.instagram_sync_jobs job where job.organization_id=cc.organization_id and job.channel_connection_id=cc.id order by job.created_at desc limit 1) sync on true`,
);

export async function listInstagramConnections(
  db: Db,
  organizationId: string,
): Promise<readonly InstagramConnectionView[]> {
  const result =
    await sql<ConnectionRow>`${connectionSelect} where cc.organization_id=${organizationId} order by cc.created_at desc`.execute(
      db,
    );
  return result.rows.map(mapConnection);
}

export async function getInstagramConnection(
  db: Db,
  organizationId: string,
  connectionId: string,
): Promise<InstagramConnectionView> {
  const result =
    await sql<ConnectionRow>`${connectionSelect} where cc.organization_id=${organizationId} and cc.id=${connectionId}::uuid`.execute(
      db,
    );
  if (!result.rows[0])
    throw new MessagingDomainError('CONVERSATION_NOT_FOUND', 'Instagram connection was not found.');
  return mapConnection(result.rows[0]);
}

export async function loadInstagramCredential(
  db: Db,
  input: { connectionId: string; organizationId?: string; encryptionKey: EncryptionKey },
) {
  const scope = input.organizationId ? sql` and cc.organization_id=${input.organizationId}` : sql``;
  const result = await sql<{
    organization_id: string;
    instagram_account_id: string;
    page_id: string;
    display_name: string;
    graph_api_version: string;
    status: string;
    granted_scopes: string[];
    page_tasks: string[];
    webhook_subscription_healthy: boolean;
    policy_status: 'CLEAR' | 'WARNING' | 'BLOCKED';
    rate_limited_until: Date | null;
    secret_ciphertext: string;
    secret_key_id: string;
  }>`select cc.organization_id,state.instagram_account_id,state.page_id,cc.display_name,state.graph_api_version,state.status,state.granted_scopes,state.page_tasks,state.webhook_subscription_healthy,state.policy_status,state.rate_limited_until,credential.secret_ciphertext,credential.secret_key_id from messaging.channel_connections cc join messaging.instagram_connection_state state on state.organization_id=cc.organization_id and state.channel_connection_id=cc.id join integrations.provider_credentials credential on credential.organization_id=state.organization_id and credential.integration_account_id=state.integration_account_id where cc.id=${input.connectionId}::uuid${scope}`.execute(
    db,
  );
  const row = result.rows[0];
  if (!row || row.secret_key_id !== input.encryptionKey.id)
    throw new MessagingDomainError(
      'CONNECTION_UNAVAILABLE',
      'Instagram credentials are unavailable.',
    );
  const credential = JSON.parse(decryptSecret(row.secret_ciphertext, input.encryptionKey)) as {
    pageAccessToken: string;
  };
  return {
    organizationId: row.organization_id,
    instagramAccountId: row.instagram_account_id,
    pageId: row.page_id,
    displayName: row.display_name,
    graphApiVersion: row.graph_api_version,
    status: row.status,
    grantedScopes: row.granted_scopes,
    pageTasks: row.page_tasks,
    webhookSubscriptionHealthy: row.webhook_subscription_healthy,
    policyStatus: row.policy_status,
    rateLimitedUntil: row.rate_limited_until,
    pageAccessToken: credential.pageAccessToken,
  };
}

export async function loadInstagramDeliveryContext(
  db: Db,
  input: { organizationId: string; connectionId: string; messageId: string },
) {
  const result = await sql<{
    external_subject_id: string;
    reply_eligible_until: Date | null;
    text_body: string | null;
    storage_provider: string | null;
    bucket_name: string | null;
    object_key: string | null;
    mime_type: string | null;
  }>`select identity.external_subject_id,conversation.reply_eligible_until,message.text_body,object.storage_provider,object.bucket_name,object.object_key,object.mime_type from messaging.messages message join messaging.conversations conversation on conversation.organization_id=message.organization_id and conversation.id=message.conversation_id join messaging.contact_identities identity on identity.organization_id=conversation.organization_id and identity.id=conversation.contact_identity_id left join messaging.message_attachments attachment on attachment.organization_id=message.organization_id and attachment.message_id=message.id left join media.media_assets asset on asset.organization_id=attachment.organization_id and asset.id=attachment.media_asset_id left join media.media_objects object on object.organization_id=asset.organization_id and object.id=asset.current_object_id where message.organization_id=${input.organizationId} and message.id=${input.messageId}::uuid and conversation.channel_connection_id=${input.connectionId}::uuid and conversation.channel_kind='INSTAGRAM' order by attachment.position limit 2`.execute(
    db,
  );
  if (!result.rows[0] || result.rows.length > 1)
    throw new MessagingDomainError(
      'VALIDATION_FAILED',
      'Instagram delivery content is unavailable or ambiguous.',
    );
  const row = result.rows[0];
  return {
    recipientId: row.external_subject_id,
    eligibleUntil: row.reply_eligible_until,
    text: row.text_body,
    attachment:
      row.storage_provider && row.bucket_name && row.object_key && row.mime_type
        ? {
            provider: row.storage_provider,
            bucket: row.bucket_name,
            key: row.object_key,
            mimeType: row.mime_type,
          }
        : null,
  };
}

export async function recordInstagramProviderFailure(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    category: string;
    code: string;
    subcode?: number;
    retryAfterMs?: number;
    message?: string;
  },
): Promise<void> {
  const reauthorize = ['AUTHENTICATION', 'PERMISSION'].includes(input.category);
  const policyBlocked = input.category === 'POLICY' && input.subcode === 1893063;
  const rateLimitedUntil =
    input.category === 'RATE_LIMIT'
      ? new Date(Date.now() + Math.max(5_000, Math.min(input.retryAfterMs ?? 60_000, 3_600_000)))
      : null;
  await sql`update messaging.instagram_connection_state
    set status=case when ${reauthorize} then 'NEEDS_REAUTHORIZATION' else status end,
        credential_healthy=case when ${reauthorize} then false else credential_healthy end,
        policy_status=case when ${policyBlocked} then 'BLOCKED' else policy_status end,
        policy_reason=case when ${policyBlocked} then coalesce(${input.message ?? null},'Meta temporarily restricted messaging for this Instagram account.') else policy_reason end,
        policy_updated_at=case when ${policyBlocked} then now() else policy_updated_at end,
        rate_limited_until=case when ${rateLimitedUntil}::timestamptz is not null then greatest(coalesce(rate_limited_until,'-infinity'::timestamptz),${rateLimitedUntil}::timestamptz) else rate_limited_until end,
        last_error_at=now(),
        last_error_code=${input.code},
        last_error_subcode=${input.subcode ?? null},
        updated_at=now(),
        version=version+1
    where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid`.execute(
    db,
  );
  if (reauthorize)
    await sql`update messaging.channel_connections set status='DEGRADED',last_error_at=now(),last_error_code=${input.code},updated_at=now(),version=version+1 where organization_id=${input.organizationId} and id=${input.connectionId}::uuid`.execute(
      db,
    );
}

export async function recordInstagramUsageSnapshot(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    maxUsagePercent: number;
    estimatedTimeToRegainAccessMinutes: number;
    snapshot: Record<string, unknown>;
  },
): Promise<void> {
  const usagePercent = Math.min(1000, Math.max(0, Math.round(input.maxUsagePercent)));
  const cooldownMs =
    input.estimatedTimeToRegainAccessMinutes > 0
      ? Math.min(input.estimatedTimeToRegainAccessMinutes * 60_000, 3_600_000)
      : usagePercent >= 95
        ? 30_000
        : 0;
  const cooldownUntil = cooldownMs > 0 ? new Date(Date.now() + cooldownMs) : null;
  await sql`update messaging.instagram_connection_state
    set usage_percent=${usagePercent},
        usage_snapshot=${JSON.stringify(input.snapshot)}::jsonb,
        usage_updated_at=now(),
        rate_limited_until=case when ${cooldownUntil}::timestamptz is not null then greatest(coalesce(rate_limited_until,'-infinity'::timestamptz),${cooldownUntil}::timestamptz) else rate_limited_until end,
        updated_at=now()
    where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid`.execute(
    db,
  );
}

export async function recordInstagramSendSuccess(
  db: Db,
  input: { organizationId: string; connectionId: string },
): Promise<void> {
  await sql`update messaging.instagram_connection_state set last_outbound_at=now(),last_error_code=null,updated_at=now() where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid`.execute(
    db,
  );
}

export async function markInstagramSubscription(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    healthy: boolean;
    fields: readonly string[];
    errorCode?: string;
    actorId?: string;
  },
): Promise<void> {
  await db.transaction().execute(async (tx) => {
    await sql`update messaging.instagram_connection_state set status=case when not ${input.healthy} then 'WEBHOOK_INCOMPLETE' when required_scopes<@granted_scopes then 'CONNECTED' else 'LIMITED_PERMISSIONS' end,webhook_subscription_healthy=${input.healthy},subscribed_fields=${input.fields}::text[],last_verified_at=now(),last_error_at=case when ${input.errorCode ?? null} is null then last_error_at else now() end,last_error_code=${input.errorCode ?? null},updated_at=now(),version=version+1 where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid`.execute(
      tx,
    );
    await sql`update messaging.channel_connections connection set status=case when state.status='CONNECTED' then 'ACTIVE' else 'DEGRADED' end,last_healthy_at=case when state.status='CONNECTED' then now() else connection.last_healthy_at end,last_error_code=${input.errorCode ?? null},updated_at=now(),version=version+1 from messaging.instagram_connection_state state where connection.organization_id=${input.organizationId} and connection.id=${input.connectionId}::uuid and state.organization_id=connection.organization_id and state.channel_connection_id=connection.id`.execute(
      tx,
    );
    if (input.actorId)
      await appendAuditEvent(tx, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        actorType: 'USER',
        action: input.healthy
          ? 'messaging.instagram.subscription_enabled'
          : 'messaging.instagram.subscription_disabled',
        targetType: 'messaging.channel_connection',
        targetId: input.connectionId,
        metadata: { fields: input.fields },
      });
  });
}

export async function updateInstagramReviewStatus(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    actorId: string;
    expectedVersion: string;
    permissionReviewStatus: InstagramConnectionView['permissionReviewStatus'];
  },
): Promise<void> {
  const result =
    await sql`update messaging.instagram_connection_state set permission_review_status=${input.permissionReviewStatus},updated_at=now(),version=version+1 where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid and version=${input.expectedVersion}::bigint and status<>'DISCONNECTED' returning channel_connection_id`.execute(
      db,
    );
  if (!result.rows[0])
    throw new MessagingDomainError(
      'STALE_VERSION',
      'Instagram connection changed before this request.',
    );
  await appendAuditEvent(db, {
    organizationId: input.organizationId,
    actorId: input.actorId,
    actorType: 'USER',
    action: 'messaging.instagram.review_status_updated',
    targetType: 'messaging.channel_connection',
    targetId: input.connectionId,
    metadata: { permissionReviewStatus: input.permissionReviewStatus },
  });
}

export async function setInstagramConnectionSuspended(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    actorId: string;
    suspended: boolean;
    expectedVersion: string;
  },
): Promise<void> {
  await db.transaction().execute(async (tx) => {
    const result =
      await sql`update messaging.instagram_connection_state set status=case when ${input.suspended} then 'SUSPENDED' when not credential_healthy then 'NEEDS_REAUTHORIZATION' when not webhook_subscription_healthy then 'WEBHOOK_INCOMPLETE' when required_scopes<@granted_scopes then 'CONNECTED' else 'LIMITED_PERMISSIONS' end,updated_at=now(),version=version+1 where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid and version=${input.expectedVersion}::bigint and status<>'DISCONNECTED' returning channel_connection_id`.execute(
        tx,
      );
    if (!result.rows[0])
      throw new MessagingDomainError(
        'STALE_VERSION',
        'Instagram connection changed before this request.',
      );
    await sql`update messaging.channel_connections connection set status=case when state.status='SUSPENDED' then 'DISABLED' when state.status='CONNECTED' then 'ACTIVE' else 'DEGRADED' end,updated_at=now(),version=version+1 from messaging.instagram_connection_state state where connection.organization_id=${input.organizationId} and connection.id=${input.connectionId}::uuid and state.organization_id=connection.organization_id and state.channel_connection_id=connection.id`.execute(
      tx,
    );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      actorType: 'USER',
      action: input.suspended ? 'messaging.instagram.suspended' : 'messaging.instagram.resumed',
      targetType: 'messaging.channel_connection',
      targetId: input.connectionId,
      metadata: {},
    });
  });
}

export async function disconnectInstagramConnection(
  db: Db,
  input: { organizationId: string; connectionId: string; actorId: string; errorCode?: string },
): Promise<void> {
  await db.transaction().execute(async (tx) => {
    const result = await sql<{
      integration_account_id: string;
    }>`update messaging.instagram_connection_state set status='DISCONNECTED',credential_healthy=false,webhook_subscription_healthy=false,disconnected_at=now(),disconnected_by_actor_id=${input.actorId},last_error_code=${input.errorCode ?? null},updated_at=now(),version=version+1 where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid and status<>'DISCONNECTED' returning integration_account_id`.execute(
      tx,
    );
    if (!result.rows[0])
      throw new MessagingDomainError(
        'CONVERSATION_NOT_FOUND',
        'Instagram connection was not found.',
      );
    await sql`update messaging.channel_connections set status='DISCONNECTED',updated_at=now(),version=version+1 where organization_id=${input.organizationId} and id=${input.connectionId}::uuid`.execute(
      tx,
    );
    await sql`delete from integrations.provider_credentials where organization_id=${input.organizationId} and integration_account_id=${result.rows[0].integration_account_id}::uuid`.execute(
      tx,
    );
    await sql`update integrations.integration_accounts set status='DISABLED',updated_at=now(),version=version+1 where organization_id=${input.organizationId} and id=${result.rows[0].integration_account_id}::uuid`.execute(
      tx,
    );
    await sql`with failed as(update messaging.delivery_intents set status='FAILED_FINAL',last_error_code='CONNECTION_DISCONNECTED',completed_at=now(),updated_at=now() where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid and status in('PENDING','RETRY_WAIT') returning message_id) update messaging.messages message set delivery_state='FAILED_PERMANENT',failed_at=now(),failure_code='CONNECTION_DISCONNECTED',updated_at=now() from failed where message.organization_id=${input.organizationId} and message.id=failed.message_id`.execute(
      tx,
    );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      actorType: 'USER',
      action: 'messaging.instagram.disconnected',
      targetType: 'messaging.channel_connection',
      targetId: input.connectionId,
      metadata: {},
    });
  });
}

export function instagramEventKey(accountId: string, event: Record<string, unknown>): string {
  const message =
    event.message && typeof event.message === 'object'
      ? (event.message as Record<string, unknown>)
      : undefined;
  if (typeof message?.mid === 'string') return `message:${message.mid}`;
  const postback =
    event.postback && typeof event.postback === 'object'
      ? (event.postback as Record<string, unknown>)
      : undefined;
  if (typeof postback?.mid === 'string') return `postback:${postback.mid}`;
  return `event:${digest(JSON.stringify({ accountId, sender: event.sender, recipient: event.recipient, timestamp: event.timestamp, read: event.read, reaction: event.reaction, postback: event.postback }))}`;
}

export async function acceptInstagramWebhookEvents(
  db: Db,
  entries: readonly Record<string, unknown>[],
) {
  let accepted = 0,
    duplicates = 0,
    unknownAccounts = 0;
  for (const entry of entries) {
    const accountId = typeof entry.id === 'string' ? entry.id : '';
    if (!accountId) continue;
    const events = metaMessagingEvents(entry, accountId);
    if (!events.length) continue;
    const connection = await sql<{
      organization_id: string;
      id: string;
    }>`select organization_id,id from messaging.channel_connections where channel_kind='INSTAGRAM' and provider_account_id=${accountId} and status<>'DISCONNECTED'`.execute(
      db,
    );
    if (!connection.rows[0]) {
      unknownAccounts++;
      continue;
    }
    for (const event of events) {
      const eventType = event.message
        ? 'MESSAGE'
        : event.postback
          ? 'POSTBACK'
          : event.read
            ? 'READ'
            : event.reaction
              ? 'REACTION'
              : 'UNSUPPORTED';
      const inserted =
        await sql`insert into messaging.provider_events(organization_id,channel_connection_id,provider,provider_account_id,event_key,event_type,payload,provider_occurred_at,status) values(${connection.rows[0].organization_id},${connection.rows[0].id},'META_INSTAGRAM',${accountId},${instagramEventKey(accountId, event)},${eventType},${JSON.stringify(event)}::jsonb,${typeof event.timestamp === 'number' ? new Date(event.timestamp) : null},'PENDING') on conflict(provider,provider_account_id,event_key) do nothing returning id`.execute(
          db,
        );
      if (inserted.rows.length) accepted++;
      else duplicates++;
    }
    if (connection.rows[0])
      await sql`update messaging.instagram_connection_state set last_webhook_at=now(),updated_at=now() where organization_id=${connection.rows[0].organization_id} and channel_connection_id=${connection.rows[0].id}`.execute(
        db,
      );
  }
  return { accepted, duplicates, unknownAccounts };
}

export interface ClaimedInstagramEvent {
  readonly id: string;
  readonly organizationId: string;
  readonly connectionId: string;
  readonly accountId: string;
  readonly eventType: string;
  readonly payload: Record<string, unknown>;
  readonly receivedAt: Date;
  readonly attemptCount: number;
  readonly maxAttempts: number;
  readonly leaseOwner: string;
}

export async function claimInstagramProviderEvent(
  db: Db,
  workerId: string,
): Promise<ClaimedInstagramEvent | undefined> {
  const result = await sql<{
    id: string;
    organization_id: string;
    channel_connection_id: string;
    provider_account_id: string;
    event_type: string;
    payload: Record<string, unknown>;
    received_at: Date;
    attempt_count: number;
    max_attempts: number;
  }>`with candidate as(select event.id from messaging.provider_events event join messaging.instagram_connection_state state on state.organization_id=event.organization_id and state.channel_connection_id=event.channel_connection_id where event.provider='META_INSTAGRAM' and state.status not in('SUSPENDED','DISCONNECTED') and ((event.status in('PENDING','RETRY_WAIT') and event.available_at<=now()) or (event.status='PROCESSING' and event.lease_expires_at<=now())) and event.attempt_count<event.max_attempts order by event.available_at,event.id for update of event skip locked limit 1) update messaging.provider_events event set status='PROCESSING',lease_owner=${workerId},lease_expires_at=now()+interval '60 seconds',attempt_count=attempt_count+1 from candidate where event.id=candidate.id returning event.id::text,event.organization_id,event.channel_connection_id,event.provider_account_id,event.event_type,event.payload,event.received_at,event.attempt_count,event.max_attempts`.execute(
    db,
  );
  const row = result.rows[0];
  return row
    ? {
        id: row.id,
        organizationId: row.organization_id,
        connectionId: row.channel_connection_id,
        accountId: row.provider_account_id,
        eventType: row.event_type,
        payload: row.payload,
        receivedAt: row.received_at,
        attemptCount: row.attempt_count,
        maxAttempts: row.max_attempts,
        leaseOwner: workerId,
      }
    : undefined;
}

export async function completeInstagramProviderEvent(
  db: Db,
  input: {
    id: string;
    leaseOwner: string;
    attemptCount: number;
    outcome: 'PROCESSED' | 'IGNORED' | 'RETRY' | 'FAILED_FINAL';
    errorCode?: string;
  },
): Promise<void> {
  const status = input.outcome === 'RETRY' ? 'RETRY_WAIT' : input.outcome;
  await sql`update messaging.provider_events set status=${status},available_at=case when ${status}='RETRY_WAIT' then now()+(least(1800,power(2,greatest(attempt_count-1,0))*5)::text||' seconds')::interval else available_at end,lease_owner=null,lease_expires_at=null,last_error_code=${input.errorCode ?? null},processed_at=case when ${status}<>'RETRY_WAIT' then now() else null end where id=${input.id}::bigint and status='PROCESSING' and lease_owner=${input.leaseOwner} and attempt_count=${input.attemptCount}`.execute(
    db,
  );
}

export async function resolveInstagramConversation(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    senderId: string;
    providerConversationId?: string;
    displayName?: string | null;
    username?: string | null;
    reuseClosed?: boolean;
  },
) {
  return db.transaction().execute(async (tx) => {
    await sql`select pg_advisory_xact_lock(hashtextextended(${`instagram:${input.connectionId}:${input.senderId}`},0))`.execute(
      tx,
    );
    let identity = await sql<{
      id: string;
    }>`select id from messaging.contact_identities where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid and external_subject_id=${input.senderId} for no key update`.execute(
      tx,
    );
    if (!identity.rows[0]) {
      const contact = await sql<{
        id: string;
      }>`insert into messaging.contacts(organization_id,display_name) values(${input.organizationId},${input.displayName ?? input.username ?? null}) returning id`.execute(
        tx,
      );
      identity = await sql<{
        id: string;
      }>`insert into messaging.contact_identities(organization_id,contact_id,channel_kind,channel_connection_id,external_subject_id,display_name,username,verification_status,profile_metadata) values(${input.organizationId},${contact.rows[0]!.id},'INSTAGRAM',${input.connectionId},${input.senderId},${input.displayName ?? null},${input.username ?? null},'CHANNEL_ASSERTED','{}') returning id`.execute(
        tx,
      );
    } else {
      await sql`update messaging.contact_identities set display_name=coalesce(${input.displayName ?? null},display_name),username=coalesce(${input.username ?? null},username),last_seen_at=now(),updated_at=now() where organization_id=${input.organizationId} and id=${identity.rows[0]!.id}`.execute(
        tx,
      );
    }
    const statuses = input.reuseClosed
      ? sql`('NEW','OPEN','PENDING','RESOLVED','CLOSED')`
      : sql`('NEW','OPEN','PENDING','RESOLVED')`;
    let conversation = await sql<{
      id: string;
    }>`select id from messaging.conversations where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid and contact_identity_id=${identity.rows[0]!.id} and status in ${statuses} order by created_at desc limit 1 for no key update`.execute(
      tx,
    );
    if (!conversation.rows[0])
      conversation = await sql<{
        id: string;
      }>`insert into messaging.conversations(organization_id,channel_kind,channel_connection_id,contact_id,contact_identity_id,provider_conversation_id,status,context) select ${input.organizationId},'INSTAGRAM',${input.connectionId},identity.contact_id,identity.id,${input.providerConversationId ?? null},'NEW',${JSON.stringify({ instagram: { folder: 'UNKNOWN' } })}::jsonb from messaging.contact_identities identity where identity.organization_id=${input.organizationId} and identity.id=${identity.rows[0]!.id} returning id`.execute(
        tx,
      );
    else if (input.providerConversationId)
      await sql`update messaging.conversations set provider_conversation_id=${input.providerConversationId}
        where organization_id=${input.organizationId} and id=${conversation.rows[0]!.id}
          and provider_conversation_id is null
          and not exists (
            select 1 from messaging.conversations linked
            where linked.organization_id=${input.organizationId} and linked.channel_connection_id=${input.connectionId}
              and linked.provider_conversation_id=${input.providerConversationId}
          )`.execute(
        tx,
      );
    return { conversationId: conversation.rows[0]!.id, contactIdentityId: identity.rows[0]!.id };
  });
}

export async function ingestInstagramMessage(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    senderId: string;
    messageId: string;
    text?: string | null;
    providerCreatedAt?: Date | null;
    providerConversationId?: string;
    displayName?: string | null;
    username?: string | null;
    structuredPayload?: Record<string, unknown>;
    attachments?: readonly {
      kind: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE' | 'STICKER' | 'PROVIDER_SHARE';
      externalId?: string;
      sourceUrl?: string;
      mimeType?: string;
      mediaAssetId?: string;
      fileName?: string;
      byteSize?: number;
    }[];
  },
): Promise<void> {
  if (await hasMetaMessageReference(db, input)) return;
  const target = await resolveInstagramConversation(db, input);
  await acceptInboundMessage(db, {
    organizationId: input.organizationId,
    conversationId: target.conversationId,
    contactIdentityId: target.contactIdentityId,
    idempotencyKey: `instagram:${input.connectionId}:${input.messageId}`,
    externalMessageId: input.messageId,
    ...(input.text ? { text: input.text } : {}),
    ...(input.attachments ? { providerAttachments: input.attachments } : {}),
    ...(input.structuredPayload ? { providerContext: input.structuredPayload } : {}),
    ...(input.providerCreatedAt ? { providerCreatedAt: input.providerCreatedAt } : {}),
  });
  await sql`update messaging.instagram_connection_state set last_inbound_at=now(),updated_at=now() where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid`.execute(
    db,
  );
}

export async function ingestHistoricalInstagramMessage(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    senderId: string;
    fromAccount: boolean;
    messageId: string;
    text?: string | null;
    providerCreatedAt: Date;
    providerConversationId: string;
    attachments?: readonly {
      kind: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE' | 'STICKER' | 'PROVIDER_SHARE';
      externalId?: string;
      mimeType?: string;
    }[];
  },
): Promise<boolean> {
  if (await hasMetaMessageReference(db, input)) return false;
  const target = await resolveInstagramConversation(db, { ...input, reuseClosed: true });
  if (!input.fromAccount) {
    const accepted = await acceptInboundMessage(db, {
      organizationId: input.organizationId,
      conversationId: target.conversationId,
      contactIdentityId: target.contactIdentityId,
      idempotencyKey: `instagram-history:${input.connectionId}:${input.messageId}`,
      externalMessageId: input.messageId,
      ...(input.text ? { text: input.text } : {}),
      ...(input.attachments ? { providerAttachments: input.attachments } : {}),
      providerCreatedAt: input.providerCreatedAt,
      historical: true,
    });
    return !accepted.replayed;
  }
  return storeMetaOutboundReply(db, { ...input, conversationId: target.conversationId, live: false });
}

export async function ingestInstagramNativeReply(
  db: Db,
  input: MetaOutboundReply & { recipientId: string; sourceAppId?: string },
): Promise<boolean> {
  if (await hasMetaMessageReference(db, input)) return false;
  const target = await resolveInstagramConversation(db, {
    ...input,
    senderId: input.recipientId,
    reuseClosed: true,
  });
  return storeMetaOutboundReply(db, { ...input, conversationId: target.conversationId, live: true });
}

export async function reconcileInstagramEcho(
  db: Db,
  input: { organizationId: string; connectionId: string; providerMessageId: string },
): Promise<boolean> {
  return db.transaction().execute(async (tx) => {
    await lockMetaMessageReference(tx, { ...input, messageId: input.providerMessageId });
    const result = await sql<{
      message_id: string;
      conversation_id: string;
      previous_state: string;
    }>`select ref.message_id,message.conversation_id,message.delivery_state as previous_state
       from messaging.message_external_references ref
       join messaging.messages message on message.organization_id=ref.organization_id and message.id=ref.message_id
       where ref.organization_id=${input.organizationId} and ref.channel_connection_id=${input.connectionId}::uuid
         and ref.reference_type='PROVIDER_MESSAGE' and ref.external_id=${input.providerMessageId}
         and message.direction='OUTBOUND' and message.sender_type='STAFF'`.execute(tx);
    const message = result.rows[0];
    if (!message) return false;

    await sql`update messaging.delivery_intents set
        status='SUCCEEDED',completed_at=coalesce(completed_at,now()),lease_owner=null,lease_expires_at=null,
        last_error_code=null,updated_at=now()
      where organization_id=${input.organizationId} and message_id=${message.message_id} and status in ('PROCESSING','RECONCILIATION_REQUIRED','RETRY_WAIT','PENDING')`.execute(tx);

    await sql`update messaging.messages set
        delivery_state=case when delivery_state in('QUEUED','SENDING','UNKNOWN') then 'SENT' else delivery_state end,
        sent_at=coalesce(sent_at,now()),
        failed_at=case when delivery_state='UNKNOWN' then null else failed_at end,
        failure_code=case when delivery_state='UNKNOWN' then null else failure_code end,
        updated_at=now()
      where organization_id=${input.organizationId} and id=${message.message_id}`.execute(tx);

    if (['QUEUED', 'SENDING', 'UNKNOWN'].includes(message.previous_state)) {
      const payload = {
        conversationId: message.conversation_id,
        messageId: message.message_id,
        state: 'SENT',
      };
      await appendRealtimeEvent(tx as Db, {
        organizationId: input.organizationId,
        audienceType: 'ORGANIZATION',
        conversationId: message.conversation_id,
        eventType: 'messaging.message.delivery_changed.v1',
        aggregateId: message.message_id,
        aggregateVersion: 1,
        payload,
      });
      await sql`insert into platform.outbox_events(
          organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at
        ) values(
          ${input.organizationId},'messaging.message.delivery_changed.v1',1,'messaging.message',
          ${message.message_id},1,${JSON.stringify(payload)}::jsonb,now()
        )`.execute(tx);
    }
    return true;
  });
}

export async function applyInstagramReadWatermark(
  db: Db,
  input: { organizationId: string; connectionId: string; recipientId: string; occurredAt: Date },
): Promise<number> {
  return db.transaction().execute(async (tx) => {
    const result = await sql<{
      id: string;
      conversation_id: string;
    }>`update messaging.messages message set
        delivery_state='READ',
        delivered_at=coalesce(delivered_at,${input.occurredAt}),
        read_at=coalesce(read_at,${input.occurredAt}),
        failed_at=case when delivery_state='UNKNOWN' then null else failed_at end,
        failure_code=case when delivery_state='UNKNOWN' then null else failure_code end,
        updated_at=now()
      from messaging.conversations conversation
      join messaging.contact_identities identity on identity.organization_id=conversation.organization_id and identity.id=conversation.contact_identity_id
      where message.organization_id=${input.organizationId} and message.conversation_id=conversation.id
        and conversation.channel_connection_id=${input.connectionId}::uuid
        and identity.external_subject_id=${input.recipientId}
        and message.direction='OUTBOUND'
        and message.created_at<=${input.occurredAt}
        and message.delivery_state in('QUEUED','SENDING','SENT','DELIVERED','UNKNOWN')
      returning message.id,message.conversation_id`.execute(tx);

    for (const row of result.rows) {
      await sql`update messaging.delivery_intents set
          status='SUCCEEDED',completed_at=coalesce(completed_at,now()),lease_owner=null,lease_expires_at=null,
          last_error_code=null,updated_at=now()
        where organization_id=${input.organizationId} and message_id=${row.id} and status in ('PROCESSING','RECONCILIATION_REQUIRED','RETRY_WAIT','PENDING')`.execute(tx);

      const payload = { conversationId: row.conversation_id, messageId: row.id, state: 'READ' };
      await appendRealtimeEvent(tx as Db, {
        organizationId: input.organizationId,
        audienceType: 'ORGANIZATION',
        conversationId: row.conversation_id,
        eventType: 'messaging.message.delivery_changed.v1',
        aggregateId: row.id,
        aggregateVersion: 1,
        payload,
      });
      await sql`insert into platform.outbox_events(
          organization_id,event_type,event_version,aggregate_type,aggregate_id,aggregate_version,payload,occurred_at
        ) values(
          ${input.organizationId},'messaging.message.delivery_changed.v1',1,'messaging.message',
          ${row.id},1,${JSON.stringify(payload)}::jsonb,now()
        )`.execute(tx);
    }
    return result.rows.length;
  });
}

export async function getInstagramReplyEligibility(
  db: Db,
  input: { organizationId: string; conversationId: string },
): Promise<InstagramReplyEligibility> {
  const result = await sql<{
    status: string;
    credential_healthy: boolean;
    granted_scopes: string[];
    page_tasks: string[];
    webhook_subscription_healthy: boolean;
    reply_eligible_until: Date | null;
  }>`select state.status,state.credential_healthy,state.granted_scopes,state.page_tasks,state.webhook_subscription_healthy,conversation.reply_eligible_until from messaging.conversations conversation join messaging.instagram_connection_state state on state.organization_id=conversation.organization_id and state.channel_connection_id=conversation.channel_connection_id where conversation.organization_id=${input.organizationId} and conversation.id=${input.conversationId}::uuid and conversation.channel_kind='INSTAGRAM'`.execute(
    db,
  );
  const row = result.rows[0];
  if (!row)
    throw new MessagingDomainError(
      'CONVERSATION_NOT_FOUND',
      'Instagram conversation was not found.',
    );
  const permissionMissing =
    !row.granted_scopes.includes('instagram_manage_messages') ||
    !row.page_tasks.includes('MESSAGING');
  const unavailable =
    !row.credential_healthy ||
    permissionMissing ||
    !['CONNECTED', 'LIMITED_PERMISSIONS'].includes(row.status);
  const reason = unavailable
    ? row.status === 'WEBHOOK_INCOMPLETE'
      ? 'ACTIVATION_INCOMPLETE'
      : permissionMissing || row.status === 'NEEDS_REAUTHORIZATION'
        ? 'PERMISSION_MISSING'
        : 'CONNECTION_UNAVAILABLE'
    : !row.reply_eligible_until
      ? 'NO_CUSTOMER_MESSAGE'
      : row.reply_eligible_until <= new Date()
        ? 'WINDOW_CLOSED'
        : 'ELIGIBLE';
  return {
    allowed: reason === 'ELIGIBLE',
    reason,
    eligibleUntil: iso(row.reply_eligible_until),
    supportedAttachmentMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
    nextAction:
      reason === 'ELIGIBLE'
        ? 'REPLY'
        : reason === 'ACTIVATION_INCOMPLETE'
          ? 'REVIEW_ACTIVATION'
          : reason === 'PERMISSION_MISSING' || reason === 'CONNECTION_UNAVAILABLE'
            ? 'REAUTHORIZE'
            : 'WAIT_FOR_CUSTOMER',
  };
}

export async function createInstagramSyncJob(
  db: Db,
  input: { organizationId: string; connectionId: string; membershipId: string },
): Promise<InstagramSyncView> {
  const result = await sql<{
    id: string;
  }>`insert into messaging.instagram_sync_jobs(organization_id,channel_connection_id,requested_by_membership_id) select state.organization_id,state.channel_connection_id,${input.membershipId} from messaging.instagram_connection_state state where state.organization_id=${input.organizationId} and state.channel_connection_id=${input.connectionId}::uuid and state.credential_healthy and state.status not in('SUSPENDED','DISCONNECTED','NEEDS_REAUTHORIZATION') on conflict(organization_id,channel_connection_id) where status in('PENDING','PROCESSING','PAUSED') do update set updated_at=now() returning id`.execute(
    db,
  );
  if (!result.rows[0])
    throw new MessagingDomainError(
      'CONNECTION_UNAVAILABLE',
      'Instagram historical synchronization is unavailable.',
    );
  return getInstagramSyncJob(db, input.organizationId, result.rows[0].id);
}

export async function getInstagramSyncJob(
  db: Db,
  organizationId: string,
  id: string,
): Promise<InstagramSyncView> {
  const result = await sql<{
    id: string;
    channel_connection_id: string;
    status: InstagramSyncView['status'];
    imported_conversations: number;
    imported_messages: number;
    duplicate_messages: number;
    attachment_failures: number;
    coverage_status: InstagramSyncView['coverageStatus'];
    error_count: number;
    last_error_code: string | null;
    started_at: Date | null;
    completed_at: Date | null;
    last_successful_at: Date | null;
    updated_at: Date;
  }>`select id,channel_connection_id,status,imported_conversations,imported_messages,duplicate_messages,attachment_failures,coverage_status,error_count,last_error_code,started_at,completed_at,last_successful_at,updated_at from messaging.instagram_sync_jobs where organization_id=${organizationId} and id=${id}::uuid`.execute(
    db,
  );
  const row = result.rows[0];
  if (!row)
    throw new MessagingDomainError(
      'CONVERSATION_NOT_FOUND',
      'Instagram synchronization was not found.',
    );
  return {
    id: row.id,
    connectionId: row.channel_connection_id,
    status: row.status,
    importedConversations: row.imported_conversations,
    importedMessages: row.imported_messages,
    duplicateMessages: row.duplicate_messages,
    attachmentFailures: row.attachment_failures,
    coverageStatus: row.coverage_status,
    errorCount: row.error_count,
    lastErrorCode: row.last_error_code,
    startedAt: iso(row.started_at),
    completedAt: iso(row.completed_at),
    lastSuccessfulAt: iso(row.last_successful_at),
    updatedAt: row.updated_at.toISOString(),
  };
}

export interface ClaimedInstagramSyncJob {
  readonly id: string;
  readonly organizationId: string;
  readonly connectionId: string;
  readonly cursor: {
    conversationAfter?: string;
    conversationId?: string;
    messageAfter?: string;
    participantId?: string;
    endAfterCurrent?: boolean;
  } | null;
  readonly leaseOwner: string;
}

export async function claimInstagramSyncJob(
  db: Db,
  workerId: string,
): Promise<ClaimedInstagramSyncJob | undefined> {
  const result = await sql<{
    id: string;
    organization_id: string;
    channel_connection_id: string;
    cursor: ClaimedInstagramSyncJob['cursor'];
  }>`with candidate as(select id from messaging.instagram_sync_jobs where status in('PENDING','PROCESSING') and available_at<=now() and (lease_expires_at is null or lease_expires_at<=now()) order by created_at for update skip locked limit 1) update messaging.instagram_sync_jobs job set status='PROCESSING',lease_owner=${workerId},lease_expires_at=now()+interval '60 seconds',started_at=coalesce(started_at,now()),updated_at=now() from candidate where job.id=candidate.id returning job.id,job.organization_id,job.channel_connection_id,job.cursor`.execute(
    db,
  );
  const row = result.rows[0];
  return row
    ? {
        id: row.id,
        organizationId: row.organization_id,
        connectionId: row.channel_connection_id,
        cursor: row.cursor,
        leaseOwner: workerId,
      }
    : undefined;
}

export async function advanceInstagramSyncJob(
  db: Db,
  input: {
    id: string;
    leaseOwner: string;
    cursor: ClaimedInstagramSyncJob['cursor'];
    importedConversations?: number;
    importedMessages?: number;
    duplicateMessages?: number;
    attachmentFailures?: number;
    complete?: boolean;
    errorCode?: string;
  },
): Promise<void> {
  await db.transaction().execute(async (tx) => {
    const updated = await sql<{ organization_id: string; imported_messages: number }>`update messaging.instagram_sync_jobs set status=case when ${input.complete ?? false} then 'COMPLETED' else 'PROCESSING' end,cursor=${input.cursor ? JSON.stringify(input.cursor) : null}::jsonb,imported_conversations=imported_conversations+${input.importedConversations ?? 0},imported_messages=imported_messages+${input.importedMessages ?? 0},duplicate_messages=duplicate_messages+${input.duplicateMessages ?? 0},attachment_failures=attachment_failures+${input.attachmentFailures ?? 0},coverage_status=case when ${input.complete ?? false} then 'PROVIDER_EXHAUSTED' when coverage_status='UNKNOWN' then 'PARTIAL' else coverage_status end,error_count=error_count+${input.errorCode ? 1 : 0},last_error_code=${input.errorCode ?? null},available_at=now()+interval '5 seconds',lease_owner=null,lease_expires_at=null,completed_at=case when ${input.complete ?? false} then now() else null end,last_successful_at=now(),updated_at=now() where id=${input.id}::uuid and status='PROCESSING' and lease_owner=${input.leaseOwner} returning organization_id,imported_messages`.execute(tx);
    const job = updated.rows[0];
    if (job && input.importedMessages) {
      await appendRealtimeEvent(tx, {
        organizationId: job.organization_id,
        audienceType: 'ORGANIZATION',
        eventType: 'messaging.inbox.invalidated.v1',
        aggregateId: input.id,
        aggregateVersion: job.imported_messages,
        payload: {},
      });
    }
  });
}

export async function failInstagramSyncJob(
  db: Db,
  claim: Pick<ClaimedInstagramSyncJob, 'id' | 'leaseOwner'>,
  code: string,
  retry: boolean,
  unavailable = false,
): Promise<void> {
  await sql`update messaging.instagram_sync_jobs set status=case when ${retry} then 'PROCESSING' else 'FAILED' end,coverage_status=case when ${unavailable} then 'UNAVAILABLE' else coverage_status end,error_count=error_count+1,last_error_code=${code},available_at=now()+interval '1 minute',lease_owner=null,lease_expires_at=null,completed_at=case when ${retry} then null else now() end,updated_at=now() where id=${claim.id}::uuid and status='PROCESSING' and lease_owner=${claim.leaseOwner}`.execute(
    db,
  );
}

export async function purgeExpiredInstagramResources(db: Db, batchLimit = 500): Promise<number> {
  const limit = Math.min(Math.max(1, Math.trunc(batchLimit)), 2_000);
  const result = await sql<{
    id: string;
  }>`with target as(
      select id from messaging.instagram_oauth_attempts
      where expires_at<now()-interval '1 day'
      order by expires_at,id
      for update skip locked
      limit ${limit}
    ) delete from messaging.instagram_oauth_attempts attempt
      using target where attempt.id=target.id
      returning attempt.id`.execute(
    db,
  );
  return result.rows.length;
}

export async function refreshInstagramAttachmentSecurity(db: Db, batchLimit = 200): Promise<number> {
  const limit = Math.min(Math.max(1, Math.trunc(batchLimit)), 1_000);
  const result = await sql<{
    id: string;
  }>`with candidate as(
      select attachment.id,asset.status asset_status
      from messaging.message_attachments attachment
      join media.media_assets asset
        on attachment.media_asset_id=asset.id and attachment.organization_id=asset.organization_id
      join messaging.messages message
        on message.organization_id=attachment.organization_id and message.id=attachment.message_id
      join messaging.conversations conversation
        on conversation.organization_id=message.organization_id and conversation.id=message.conversation_id
      where conversation.channel_kind='INSTAGRAM'
        and attachment.security_status='QUARANTINED'
        and asset.status in('READY','FAILED')
      for update of attachment skip locked
      limit ${limit}
    ) update messaging.message_attachments attachment
      set security_status=case candidate.asset_status when 'READY' then 'AVAILABLE' when 'FAILED' then 'REJECTED' else attachment.security_status end
      from candidate where attachment.id=candidate.id
      returning attachment.id`.execute(
    db,
  );
  return result.rows.length;
}
