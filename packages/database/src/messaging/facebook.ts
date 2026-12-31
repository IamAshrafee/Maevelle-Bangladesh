import { createHash, randomBytes } from 'node:crypto';
import { sql, type Kysely } from 'kysely';

import type {
  ChatProductCardPayload,
  FacebookConnectionView,
  FacebookEligiblePage,
  FacebookOAuthStatusView,
  FacebookReplyEligibility,
  FacebookSyncView,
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
export const FACEBOOK_REQUIRED_SCOPES = [
  'pages_show_list',
  'pages_manage_metadata',
  'pages_messaging',
  'pages_read_engagement',
] as const;
export const FACEBOOK_WEBHOOK_FIELDS = [
  'messages',
  'message_echoes',
  'messaging_postbacks',
  'message_deliveries',
  'message_reads',
  'messaging_policy_enforcement',
  'messaging_handovers',
  'standby',
  'message_reactions',
  'message_edits',
  'messaging_referrals',
  'messaging_optins',
] as const;

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
function iso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

export async function createFacebookOAuthAttempt(
  db: Db,
  input: {
    organizationId: string;
    actorId: string;
    membershipId: string;
    scopes: readonly string[];
    encryptionKey: EncryptionKey;
  },
) {
  const state = generateOpaqueToken(32);
  const result = await sql<{
    id: string;
    expires_at: Date;
  }>`insert into messaging.facebook_oauth_attempts(organization_id,actor_id,membership_id,state_digest,requested_scopes,expires_at)
    values(${input.organizationId},${input.actorId},${input.membershipId},${digest(state)},${input.scopes}::text[],now()+interval '10 minutes') returning id,expires_at`.execute(
    db,
  );
  return { id: result.rows[0]!.id, state, expiresAt: result.rows[0]!.expires_at.toISOString() };
}

export interface FacebookTokenMetadataInput {
  readonly tokenType: string | null;
  readonly tokenExpiresAt: Date | null;
  readonly dataAccessExpiresAt: Date | null;
  readonly tokenIsValid: boolean | null;
  readonly tokenLastDebuggedAt: Date | null;
}

export async function authorizeFacebookOAuthAttempt(
  db: Db,
  input: {
    state: string;
    userToken: string;
    grantedScopes: readonly string[];
    pages: readonly {
      id: string;
      name: string;
      category: string | null;
      tasks: readonly string[];
      accessToken: string;
    }[];
    authorizedMetaUserId?: string | null;
    tokenMetadata?: FacebookTokenMetadataInput;
    encryptionKey: EncryptionKey;
  },
): Promise<string> {
  return db.transaction().execute(async (tx) => {
    const found = await sql<{
      id: string;
      organization_id: string;
      status: string;
      expires_at: Date;
    }>`select id,organization_id,status,expires_at from messaging.facebook_oauth_attempts where state_digest=${digest(input.state)} for update`.execute(
      tx,
    );
    const attempt = found.rows[0];
    if (!attempt || attempt.status !== 'PENDING' || attempt.expires_at <= new Date())
      throw new MessagingDomainError(
        'VALIDATION_FAILED',
        'Facebook authorization state is invalid or expired.',
      );
    const safePages: FacebookEligiblePage[] = input.pages.map((page) => {
      const missingTask = !page.tasks.includes('MESSAGING');
      const missingScopes = FACEBOOK_REQUIRED_SCOPES.filter(
        (scope) => !input.grantedScopes.includes(scope),
      );
      return {
        pageId: page.id,
        name: page.name,
        category: page.category,
        tasks: page.tasks,
        grantedScopes: input.grantedScopes,
        isEligible: !missingTask && missingScopes.length === 0,
        ineligibilityReasons: [
          ...(missingTask ? ['PAGE_MESSAGING_TASK_REQUIRED'] : []),
          ...missingScopes.map((scope) => `MISSING_${scope.toUpperCase()}`),
        ],
      };
    });
    const encrypted = encryptSecret(
      JSON.stringify({
        userToken: input.userToken,
        pages: input.pages,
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
    await sql`update messaging.facebook_oauth_attempts set status='AUTHORIZED',granted_scopes=${input.grantedScopes}::text[],authorization_ciphertext=${encrypted},authorization_key_id=${input.encryptionKey.id},authorized_meta_user_id=${input.authorizedMetaUserId ?? null},eligible_pages=${JSON.stringify(safePages)}::jsonb,authorized_at=now(),updated_at=now() where id=${attempt.id}`.execute(
      tx,
    );
    return attempt.id;
  });
}

export async function failFacebookOAuthAttempt(db: Db, state: string, code: string): Promise<void> {
  await sql`update messaging.facebook_oauth_attempts set status='FAILED',error_code=${code},updated_at=now() where state_digest=${digest(state)} and status='PENDING'`.execute(
    db,
  );
}

export async function getFacebookOAuthStatus(
  db: Db,
  input: { organizationId: string; actorId: string; membershipId: string; attemptId: string },
): Promise<FacebookOAuthStatusView> {
  const found = await sql<{
    id: string;
    status: FacebookOAuthStatusView['status'];
    eligible_pages: unknown;
    error_code: string | null;
    expires_at: Date;
  }>`select id,case when status in('PENDING','AUTHORIZED','CONSUMED','FAILED') then status else 'EXPIRED' end status,eligible_pages,error_code,expires_at from messaging.facebook_oauth_attempts where organization_id=${input.organizationId} and actor_id=${input.actorId} and membership_id=${input.membershipId} and id=${input.attemptId}::uuid`.execute(
    db,
  );
  const row = found.rows[0];
  if (!row)
    throw new MessagingDomainError(
      'CONVERSATION_NOT_FOUND',
      'Facebook authorization attempt was not found.',
    );
  return {
    attemptId: row.id,
    status: row.expires_at <= new Date() && row.status === 'PENDING' ? 'EXPIRED' : row.status,
    pages: Array.isArray(row.eligible_pages) ? (row.eligible_pages as FacebookEligiblePage[]) : [],
    errorCode: row.error_code,
    expiresAt: row.expires_at.toISOString(),
  };
}

export async function connectFacebookPage(
  db: Db,
  input: {
    organizationId: string;
    actorId: string;
    membershipId: string;
    attemptId: string;
    pageId: string;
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
    }>`select status,authorization_ciphertext,authorization_key_id,granted_scopes,expires_at from messaging.facebook_oauth_attempts where organization_id=${input.organizationId} and actor_id=${input.actorId} and membership_id=${input.membershipId} and id=${input.attemptId}::uuid for update`.execute(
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
        'Facebook authorization is not ready for Page selection.',
      );
    const authorization = JSON.parse(
      decryptSecret(attempt.authorization_ciphertext, input.encryptionKey),
    ) as {
      pages: Array<{
        id: string;
        name: string;
        category: string | null;
        tasks: string[];
        accessToken: string;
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
    const page = authorization.pages.find((candidate) => candidate.id === input.pageId);
    if (!page || !page.tasks.includes('MESSAGING'))
      throw new MessagingDomainError(
        'VALIDATION_FAILED',
        'The selected Page is not eligible for Messenger connection.',
      );
    const missingScopes = input.requiredScopes.filter(
      (scope) => !attempt.granted_scopes.includes(scope),
    );
    await sql`select pg_advisory_xact_lock(hashtextextended(${`facebook:${input.appId}:${page.id}`},0))`.execute(
      tx,
    );
    const prior = await sql<{
      organization_id: string;
      channel_connection_id: string;
      integration_account_id: string;
      status: string;
    }>`select organization_id,channel_connection_id,integration_account_id,status from messaging.facebook_connection_state where app_id=${input.appId} and page_id=${page.id} for update`.execute(
      tx,
    );
    if (prior.rows[0]) {
      if (prior.rows[0].organization_id !== input.organizationId)
        throw new MessagingDomainError(
          'VALIDATION_FAILED',
          'This Facebook Page is already owned by another organization and requires an explicit transfer procedure.',
        );
      const status = missingScopes.length ? 'LIMITED_PERMISSIONS' : 'WEBHOOK_INCOMPLETE';
      await sql`update integrations.integration_accounts set name=${page.name},external_account_id=${page.id},status='ACTIVE',updated_at=now(),version=version+1 where organization_id=${input.organizationId} and id=${prior.rows[0].integration_account_id}`.execute(
        tx,
      );
      await sql`insert into integrations.provider_credentials(integration_account_id,organization_id,secret_ciphertext,secret_key_id) values(${prior.rows[0].integration_account_id},${input.organizationId},${encryptSecret(JSON.stringify({ pageAccessToken: page.accessToken }), input.encryptionKey)},${input.encryptionKey.id}) on conflict(integration_account_id) do update set secret_ciphertext=excluded.secret_ciphertext,secret_key_id=excluded.secret_key_id,credential_version=integrations.provider_credentials.credential_version+1,updated_at=now()`.execute(
        tx,
      );
      // Keep channel_connections degraded until webhook subscription and routing are confirmed.
      await sql`update messaging.channel_connections set display_name=${page.name},status='DEGRADED',last_error_code=null,updated_at=now(),version=version+1 where organization_id=${input.organizationId} and id=${prior.rows[0].channel_connection_id}`.execute(
        tx,
      );
      await sql`update messaging.facebook_connection_state set status=${status},graph_api_version=${input.graphApiVersion},granted_scopes=${attempt.granted_scopes}::text[],required_scopes=${input.requiredScopes}::text[],page_tasks=${page.tasks}::text[],credential_healthy=true,webhook_subscription_healthy=false,subscribed_fields='{}',authorized_meta_user_id=coalesce(${authorizedMetaUserId},authorized_meta_user_id),token_type=coalesce(${tokenMetadata?.tokenType ?? null},token_type),token_expires_at=${tokenMetadata?.tokenExpiresAt ?? null}::timestamptz,data_access_expires_at=${tokenMetadata?.dataAccessExpiresAt ?? null}::timestamptz,token_is_valid=coalesce(${tokenMetadata?.tokenIsValid ?? null}::boolean,true),token_last_debugged_at=${tokenMetadata?.tokenLastDebuggedAt ?? null}::timestamptz,routing_status=case when ${prior.rows[0].status}='DISCONNECTED' then 'UNVERIFIED' else routing_status end,routing_confirmed_at=case when ${prior.rows[0].status}='DISCONNECTED' then null else routing_confirmed_at end,routing_confirmed_by_actor_id=case when ${prior.rows[0].status}='DISCONNECTED' then null else routing_confirmed_by_actor_id end,operational_status=case when ${prior.rows[0].status}='DISCONNECTED' then 'NOT_RUN' else operational_status end,operational_checked_at=case when ${prior.rows[0].status}='DISCONNECTED' then null else operational_checked_at end,operational_checked_by_actor_id=case when ${prior.rows[0].status}='DISCONNECTED' then null else operational_checked_by_actor_id end,disconnected_at=null,disconnected_by_actor_id=null,last_error_code=null,updated_at=now(),version=version+1 where organization_id=${input.organizationId} and channel_connection_id=${prior.rows[0].channel_connection_id}`.execute(
        tx,
      );
      await sql`update messaging.facebook_oauth_attempts set status='CONSUMED',authorization_ciphertext=null,authorization_key_id=null,consumed_at=now(),updated_at=now() where id=${input.attemptId}::uuid`.execute(
        tx,
      );
      await appendAuditEvent(tx, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        actorType: 'USER',
        action: 'messaging.facebook.reauthorized',
        targetType: 'messaging.channel_connection',
        targetId: prior.rows[0].channel_connection_id,
        metadata: { pageId: page.id, missingScopes },
      });
      return prior.rows[0].channel_connection_id;
    }
    const integration = await sql<{
      id: string;
    }>`insert into integrations.integrations(organization_id,provider_code,integration_type,name,status) values(${input.organizationId},'META_MESSENGER','MESSAGING','Facebook Messenger','ACTIVE') on conflict(organization_id,provider_code,integration_type) do update set status='ACTIVE',updated_at=now(),version=integrations.integrations.version+1 returning id`.execute(
      tx,
    );
    const account = await sql<{
      id: string;
    }>`insert into integrations.integration_accounts(organization_id,integration_id,external_account_id,name,status,non_secret_config,secret_reference) values(${input.organizationId},${integration.rows[0]!.id},${page.id},${page.name},'ACTIVE',${JSON.stringify({ graphApiVersion: input.graphApiVersion })}::jsonb,'DATABASE_ENCRYPTED') returning id`.execute(
      tx,
    );
    await sql`insert into integrations.provider_credentials(integration_account_id,organization_id,secret_ciphertext,secret_key_id) values(${account.rows[0]!.id},${input.organizationId},${encryptSecret(JSON.stringify({ pageAccessToken: page.accessToken }), input.encryptionKey)},${input.encryptionKey.id})`.execute(
      tx,
    );
    const status = missingScopes.length ? 'LIMITED_PERMISSIONS' : 'WEBHOOK_INCOMPLETE';
    // Keep channel_connections degraded until webhook subscription and routing are confirmed.
    const connection = await sql<{
      id: string;
    }>`insert into messaging.channel_connections(organization_id,channel_kind,display_name,status,provider_account_id,integration_account_id,capability_snapshot,configuration) values(${input.organizationId},'FACEBOOK',${page.name},'DEGRADED',${page.id},${account.rows[0]!.id},${JSON.stringify({ text: true, attachments: true, replies: true, readReceipts: true, maximumTextLength: 2000 })}::jsonb,${JSON.stringify({ graphApiVersion: input.graphApiVersion })}::jsonb) returning id`.execute(
      tx,
    );
    await sql`insert into messaging.facebook_connection_state(organization_id,channel_connection_id,integration_account_id,app_id,page_id,status,graph_api_version,granted_scopes,required_scopes,page_tasks,credential_healthy,authorized_meta_user_id,token_type,token_expires_at,data_access_expires_at,token_is_valid,token_last_debugged_at) values(${input.organizationId},${connection.rows[0]!.id},${account.rows[0]!.id},${input.appId},${page.id},${status},${input.graphApiVersion},${attempt.granted_scopes}::text[],${input.requiredScopes}::text[],${page.tasks}::text[],true,${authorizedMetaUserId},${tokenMetadata?.tokenType ?? null},${tokenMetadata?.tokenExpiresAt ?? null}::timestamptz,${tokenMetadata?.dataAccessExpiresAt ?? null}::timestamptz,${tokenMetadata?.tokenIsValid ?? true}::boolean,${tokenMetadata?.tokenLastDebuggedAt ?? null}::timestamptz)`.execute(
      tx,
    );
    await sql`update messaging.facebook_oauth_attempts set status='CONSUMED',authorization_ciphertext=null,authorization_key_id=null,consumed_at=now(),updated_at=now() where id=${input.attemptId}::uuid`.execute(
      tx,
    );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      actorType: 'USER',
      action: 'messaging.facebook.connected',
      targetType: 'messaging.channel_connection',
      targetId: connection.rows[0]!.id,
      metadata: { pageId: page.id, missingScopes },
    });
    return connection.rows[0]!.id;
  });
}

interface ConnectionRow {
  id: string;
  provider_account_id: string;
  display_name: string;
  facebook_status: FacebookConnectionView['status'];
  graph_api_version: string;
  granted_scopes: string[];
  required_scopes: string[];
  page_tasks: string[];
  subscribed_fields: string[];
  permission_review_status: FacebookConnectionView['permissionReviewStatus'];
  routing_status: FacebookConnectionView['readiness']['routing'];
  operational_status: FacebookConnectionView['readiness']['operational'];
  sync_id: string | null;
  sync_status: FacebookSyncView['status'] | null;
  coverage_status: FacebookSyncView['coverageStatus'] | null;
  webhook_subscription_healthy: boolean;
  credential_healthy: boolean;
  last_webhook_at: Date | null;
  last_inbound_at: Date | null;
  last_outbound_at: Date | null;
  last_verified_at: Date | null;
  last_error_code: string | null;
  last_error_subcode: number | null;
  disconnected_at: Date | null;
  token_expires_at: Date | null;
  data_access_expires_at: Date | null;
  token_last_debugged_at: Date | null;
  token_is_valid: boolean | null;
  policy_status: 'CLEAR' | 'WARNING' | 'BLOCKED';
  policy_reason: string | null;
  policy_updated_at: Date | null;
  rate_limited_until: Date | null;
  usage_percent: number | null;
  version: string;
}
function mapConnection(row: ConnectionRow): FacebookConnectionView {
  const missingScopes = row.required_scopes.filter((scope) => !row.granted_scopes.includes(scope));
  const authorization = !row.credential_healthy
    ? 'NEEDS_REAUTHORIZATION'
    : missingScopes.length || !row.page_tasks.includes('MESSAGING')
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
          : row.sync_status === 'PENDING' || row.sync_status === 'PROCESSING'
            ? 'IN_PROGRESS'
            : 'NOT_STARTED';
  const blockers = [
    ...(authorization !== 'READY' ? [`AUTHORIZATION_${authorization}`] : []),
    ...(row.permission_review_status !== 'ADVANCED_ACCESS_CONFIRMED'
      ? ['ADVANCED_ACCESS_NOT_CONFIRMED']
      : []),
    ...(webhook !== 'READY' ? [`WEBHOOK_${webhook}`] : []),
    ...(row.routing_status !== 'OWNER_CONFIRMED' ? [`ROUTING_${row.routing_status}`] : []),
    ...(!row.last_inbound_at ? ['INBOUND_NOT_OBSERVED'] : []),
    ...(!row.last_outbound_at ? ['OUTBOUND_NOT_OBSERVED'] : []),
    ...(row.operational_status !== 'PASSED' ? [`OPERATIONAL_${row.operational_status}`] : []),
  ];
  return {
    id: row.id,
    pageId: row.provider_account_id,
    pageName: row.display_name,
    status: row.facebook_status,
    graphApiVersion: row.graph_api_version,
    grantedScopes: row.granted_scopes,
    missingScopes,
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
    disconnectedAt: iso(row.disconnected_at),
    tokenExpiresAt: iso(row.token_expires_at),
    dataAccessExpiresAt: iso(row.data_access_expires_at),
    tokenLastDebuggedAt: iso(row.token_last_debugged_at),
    tokenIsValid: row.token_is_valid,
    policyStatus: row.policy_status,
    policyReason: row.policy_reason,
    policyUpdatedAt: iso(row.policy_updated_at),
    rateLimitedUntil: iso(row.rate_limited_until),
    usagePercent: row.usage_percent,
    latestSyncId: row.sync_id,
    readiness: {
      authorization,
      webhook,
      routing: row.routing_status,
      inbound: row.last_inbound_at ? 'OBSERVED' : 'UNVERIFIED',
      outbound: row.last_outbound_at ? 'OBSERVED' : 'UNVERIFIED',
      history,
      operational: row.operational_status,
      isOperational: blockers.length === 0,
      blockers,
    },
    version: row.version,
  };
}
const connectionSelect = sql.raw(
  `select cc.id,cc.provider_account_id,cc.display_name,state.status facebook_status,state.graph_api_version,state.granted_scopes,state.required_scopes,state.page_tasks,state.subscribed_fields,state.permission_review_status,state.routing_status,state.operational_status,state.webhook_subscription_healthy,state.credential_healthy,state.last_webhook_at,state.last_inbound_at,state.last_outbound_at,state.last_verified_at,state.last_error_code,state.last_error_subcode,state.disconnected_at,state.token_expires_at,state.data_access_expires_at,state.token_last_debugged_at,state.token_is_valid,state.policy_status,state.policy_reason,state.policy_updated_at,state.rate_limited_until,state.usage_percent,state.version::text,sync.id sync_id,sync.status sync_status,sync.coverage_status from messaging.channel_connections cc join messaging.facebook_connection_state state on state.organization_id=cc.organization_id and state.channel_connection_id=cc.id left join lateral(select job.id,job.status,job.coverage_status from messaging.facebook_sync_jobs job where job.organization_id=cc.organization_id and job.channel_connection_id=cc.id order by job.created_at desc limit 1) sync on true`,
);

export async function listFacebookConnections(
  db: Db,
  organizationId: string,
): Promise<readonly FacebookConnectionView[]> {
  const rows =
    await sql<ConnectionRow>`${connectionSelect} where cc.organization_id=${organizationId} order by cc.created_at desc`.execute(
      db,
    );
  return rows.rows.map(mapConnection);
}
export async function getFacebookConnection(
  db: Db,
  organizationId: string,
  connectionId: string,
): Promise<FacebookConnectionView> {
  const rows =
    await sql<ConnectionRow>`${connectionSelect} where cc.organization_id=${organizationId} and cc.id=${connectionId}::uuid`.execute(
      db,
    );
  if (!rows.rows[0])
    throw new MessagingDomainError('CONVERSATION_NOT_FOUND', 'Facebook connection was not found.');
  return mapConnection(rows.rows[0]);
}

export async function loadFacebookCredential(
  db: Db,
  input: { connectionId: string; organizationId?: string; encryptionKey: EncryptionKey },
): Promise<{
  organizationId: string;
  pageId: string;
  pageName: string;
  pageAccessToken: string;
  graphApiVersion: string;
  status: string;
  grantedScopes: readonly string[];
  pageTasks: readonly string[];
  webhookSubscriptionHealthy: boolean;
  routingStatus: FacebookConnectionView['readiness']['routing'];
  lastInboundAt: Date | null;
  policyStatus?: 'CLEAR' | 'WARNING' | 'BLOCKED';
  rateLimitedUntil?: Date | null;
}> {
  const organizationScope = input.organizationId
    ? sql` and cc.organization_id=${input.organizationId}`
    : sql``;
  const result = await sql<{
    organization_id: string;
    provider_account_id: string;
    display_name: string;
    graph_api_version: string;
    facebook_status: string;
    granted_scopes: string[];
    page_tasks: string[];
    webhook_subscription_healthy: boolean;
    routing_status: FacebookConnectionView['readiness']['routing'];
    secret_ciphertext: string;
    secret_key_id: string;
    last_inbound_at: Date | null;
    policy_status: 'CLEAR' | 'WARNING' | 'BLOCKED';
    rate_limited_until: Date | null;
  }>`select cc.organization_id,cc.provider_account_id,cc.display_name,state.graph_api_version,state.status facebook_status,state.granted_scopes,state.page_tasks,state.webhook_subscription_healthy,state.routing_status,credential.secret_ciphertext,credential.secret_key_id,state.last_inbound_at,state.policy_status,state.rate_limited_until from messaging.channel_connections cc join messaging.facebook_connection_state state on state.organization_id=cc.organization_id and state.channel_connection_id=cc.id join integrations.provider_credentials credential on credential.organization_id=state.organization_id and credential.integration_account_id=state.integration_account_id where cc.id=${input.connectionId}::uuid${organizationScope}`.execute(
    db,
  );
  const row = result.rows[0];
  if (!row || row.secret_key_id !== input.encryptionKey.id)
    throw new MessagingDomainError(
      'CONNECTION_UNAVAILABLE',
      'Facebook credentials are unavailable.',
    );
  const credential = JSON.parse(decryptSecret(row.secret_ciphertext, input.encryptionKey)) as {
    pageAccessToken: string;
  };
  return {
    organizationId: row.organization_id,
    pageId: row.provider_account_id,
    pageName: row.display_name,
    pageAccessToken: credential.pageAccessToken,
    graphApiVersion: row.graph_api_version,
    status: row.facebook_status,
    grantedScopes: row.granted_scopes,
    pageTasks: row.page_tasks,
    webhookSubscriptionHealthy: row.webhook_subscription_healthy,
    routingStatus: row.routing_status,
    lastInboundAt: row.last_inbound_at,
    policyStatus: row.policy_status,
    rateLimitedUntil: row.rate_limited_until,
  };
}

export async function loadFacebookDeliveryContext(
  db: Db,
  input: { organizationId: string; connectionId: string; messageId: string },
): Promise<{
  recipientId: string;
  eligibleUntil: Date | null;
  lastInboundAt?: Date | null;
  senderType?: string | null;
  replyToProviderMessageId?: string | null;
  productCard?: ChatProductCardPayload | null;
  text: string | null;
  attachment: null | {
    provider: string;
    bucket: string;
    key: string;
    mimeType: string;
    mediaAssetId: string | null;
    fileName: string | null;
    kind: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE';
  };
}> {
  const result = await sql<{
    external_subject_id: string;
    reply_eligible_until: Date | null;
    last_inbound_at: Date | null;
    sender_type: string;
    reply_to_provider_message_id: string | null;
    product_card: ChatProductCardPayload | null;
    text_body: string | null;
    storage_provider: string | null;
    bucket_name: string | null;
    object_key: string | null;
    mime_type: string | null;
    media_asset_id: string | null;
    filename: string | null;
    kind: string | null;
  }>`select identity.external_subject_id,conversation.reply_eligible_until,conversation.last_inbound_at,message.sender_type,
      (select ref.external_id from messaging.message_external_references ref
       where ref.organization_id=message.organization_id
         and ref.channel_connection_id=conversation.channel_connection_id
         and ref.message_id=message.reply_to_message_id
         and ref.reference_type='PROVIDER_MESSAGE'
       limit 1) reply_to_provider_message_id,
      message.structured_payload->'productCard' product_card,
      message.text_body,object.storage_provider,object.bucket_name,object.object_key,object.mime_type,attachment.media_asset_id,attachment.filename,attachment.kind
    from messaging.messages message
    join messaging.conversations conversation on conversation.organization_id=message.organization_id and conversation.id=message.conversation_id
    join messaging.contact_identities identity on identity.organization_id=conversation.organization_id and identity.id=conversation.contact_identity_id
    left join messaging.message_attachments attachment on attachment.organization_id=message.organization_id and attachment.message_id=message.id
    left join media.media_assets asset on asset.organization_id=attachment.organization_id and asset.id=attachment.media_asset_id
    left join media.media_objects object on object.organization_id=asset.organization_id and object.id=asset.current_object_id
    where message.organization_id=${input.organizationId} and message.id=${input.messageId}::uuid and conversation.channel_connection_id=${input.connectionId}::uuid and conversation.channel_kind='FACEBOOK'
    order by attachment.position limit 2`.execute(
    db,
  );
  if (!result.rows[0] || result.rows.length > 1)
    throw new MessagingDomainError(
      'VALIDATION_FAILED',
      'Facebook delivery content is unavailable or ambiguous.',
    );
  const row = result.rows[0];
  const attachmentKind =
    row.kind === 'VIDEO' || row.kind === 'AUDIO' || row.kind === 'FILE' ? row.kind : 'IMAGE';
  return {
    recipientId: row.external_subject_id,
    eligibleUntil: row.reply_eligible_until,
    lastInboundAt: row.last_inbound_at,
    senderType: row.sender_type,
    replyToProviderMessageId: row.reply_to_provider_message_id,
    productCard: row.product_card ?? null,
    text: row.text_body,
    attachment:
      row.storage_provider && row.bucket_name && row.object_key && row.mime_type
        ? {
            provider: row.storage_provider,
            bucket: row.bucket_name,
            key: row.object_key,
            mimeType: row.mime_type,
            mediaAssetId: row.media_asset_id,
            fileName: row.filename,
            kind: attachmentKind,
          }
        : null,
  };
}

export async function getCachedMetaAttachmentId(
  db: Db,
  input: { organizationId: string; connectionId: string; mediaAssetId: string },
): Promise<string | null> {
  const result = await sql<{ provider_attachment_id: string }>`
    select provider_attachment_id
    from messaging.meta_attachment_cache
    where organization_id=${input.organizationId}
      and channel_connection_id=${input.connectionId}::uuid
      and media_asset_id=${input.mediaAssetId}::uuid
    limit 1`.execute(db);
  return result.rows[0]?.provider_attachment_id ?? null;
}

export async function saveCachedMetaAttachmentId(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    mediaAssetId: string;
    providerAttachmentId: string;
    attachmentType: 'image' | 'video' | 'audio' | 'file';
    mimeType: string;
  },
): Promise<void> {
  await sql`
    insert into messaging.meta_attachment_cache(
      organization_id,channel_connection_id,media_asset_id,provider_attachment_id,attachment_type,mime_type
    ) values(
      ${input.organizationId},${input.connectionId}::uuid,${input.mediaAssetId}::uuid,
      ${input.providerAttachmentId},${input.attachmentType},${input.mimeType}
    )
    on conflict(organization_id,channel_connection_id,media_asset_id)
    do update set provider_attachment_id=excluded.provider_attachment_id,
      attachment_type=excluded.attachment_type,
      mime_type=excluded.mime_type,
      created_at=now()`.execute(db);
}

export async function deleteCachedMetaAttachmentId(
  db: Db,
  input: { organizationId: string; connectionId: string; mediaAssetId: string },
): Promise<void> {
  await sql`
    delete from messaging.meta_attachment_cache
    where organization_id=${input.organizationId}
      and channel_connection_id=${input.connectionId}::uuid
      and media_asset_id=${input.mediaAssetId}::uuid`.execute(db);
}

export interface PendingRemoteMetaAttachment {
  readonly id: string;
  readonly organizationId: string;
  readonly kind: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE' | 'STICKER' | 'PROVIDER_SHARE';
  readonly sourceUrl: string;
  readonly fileName: string | null;
  readonly downloadAttempts: number;
}

export async function listPendingRemoteMetaAttachments(
  db: Db,
  limit = 10,
): Promise<readonly PendingRemoteMetaAttachment[]> {
  const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 50);
  const result = await sql<{
    id: string;
    organization_id: string;
    kind: PendingRemoteMetaAttachment['kind'];
    source_url: string;
    filename: string | null;
    download_attempts: number;
  }>`select attachment.id,attachment.organization_id,attachment.kind,
        attachment.provider_metadata->>'sourceUrl' source_url,
        attachment.filename,attachment.download_attempts
      from messaging.message_attachments attachment
      join messaging.messages message
        on message.organization_id=attachment.organization_id and message.id=attachment.message_id
      join messaging.conversations conversation
        on conversation.organization_id=message.organization_id and conversation.id=message.conversation_id
      where conversation.channel_kind in('FACEBOOK','INSTAGRAM')
        and attachment.security_status='REMOTE_ONLY'
        and attachment.download_attempts<3
        and attachment.expires_at>now()
        and jsonb_typeof(attachment.provider_metadata->'sourceUrl')='string'
        and length(attachment.provider_metadata->>'sourceUrl')>0
        and attachment.kind in('IMAGE','VIDEO','AUDIO','FILE','STICKER')
      order by attachment.expires_at,attachment.id
      limit ${safeLimit}`.execute(db);
  return result.rows.map((row) => ({
    id: row.id,
    organizationId: row.organization_id,
    kind: row.kind,
    sourceUrl: row.source_url,
    fileName: row.filename,
    downloadAttempts: row.download_attempts,
  }));
}

export async function recordMetaAttachmentDownloadResult(
  db: Db,
  input:
    | {
        id: string;
        organizationId: string;
        ok: true;
        mediaAssetId?: string;
        mimeType: string;
        byteSize: number;
        fileName: string;
        securityStatus: 'QUARANTINED' | 'AVAILABLE';
        storageLocator?: { provider: string; bucket: string; key: string };
      }
    | {
        id: string;
        organizationId: string;
        ok: false;
        errorCode: string;
      },
): Promise<void> {
  if (input.ok) {
    await sql`update messaging.message_attachments
      set media_asset_id=coalesce(${input.mediaAssetId ?? null}::uuid,media_asset_id),
          mime_type=${input.mimeType},
          byte_size=${input.byteSize},
          filename=coalesce(filename,${input.fileName}),
          security_status=${input.securityStatus},
          provider_metadata=case
            when ${input.storageLocator ? JSON.stringify(input.storageLocator) : null}::jsonb is not null
              then jsonb_set(provider_metadata,'{storage}',${input.storageLocator ? JSON.stringify(input.storageLocator) : null}::jsonb,true)
            else provider_metadata
          end,
          download_attempts=download_attempts+1,
          download_error_code=null
      where organization_id=${input.organizationId} and id=${input.id}::uuid`.execute(db);
  } else {
    await sql`update messaging.message_attachments
      set download_attempts=download_attempts+1,
          download_error_code=${input.errorCode.slice(0, 100)}
      where organization_id=${input.organizationId} and id=${input.id}::uuid`.execute(db);
  }
}

export async function recordFacebookProviderFailure(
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
  // Only true token/permission revocations invalidate credentials; policy errors
  // like 2018278 (outside 24h window) must never disconnect the entire Page.
  const reauthorize = ['AUTHENTICATION', 'PERMISSION'].includes(input.category);
  const policyBlocked = input.category === 'POLICY' && input.subcode === 1893063;
  const rateLimitedUntil =
    input.category === 'RATE_LIMIT'
      ? new Date(Date.now() + Math.max(5_000, Math.min(input.retryAfterMs ?? 60_000, 3_600_000)))
      : null;
  await sql`update messaging.facebook_connection_state
    set status=case when ${reauthorize} then 'NEEDS_REAUTHORIZATION' else status end,
        credential_healthy=case when ${reauthorize} then false else credential_healthy end,
        policy_status=case when ${policyBlocked} then 'BLOCKED' else policy_status end,
        policy_reason=case when ${policyBlocked} then coalesce(${input.message ?? null},'Meta temporarily restricted messaging for this Page.') else policy_reason end,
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

export async function recordFacebookUsageSnapshot(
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
  await sql`update messaging.facebook_connection_state
    set usage_percent=${usagePercent},
        usage_snapshot=${JSON.stringify(input.snapshot)}::jsonb,
        usage_updated_at=now(),
        rate_limited_until=case when ${cooldownUntil}::timestamptz is not null then greatest(coalesce(rate_limited_until,'-infinity'::timestamptz),${cooldownUntil}::timestamptz) else rate_limited_until end,
        updated_at=now()
    where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid`.execute(
    db,
  );
}

export async function applyFacebookPolicyEnforcement(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    action: 'warning' | 'block' | 'unblock';
    reason?: string | null;
    occurredAt: Date;
  },
): Promise<void> {
  const nextStatus =
    input.action === 'block' ? 'BLOCKED' : input.action === 'warning' ? 'WARNING' : 'CLEAR';
  const reason = input.action === 'unblock' ? null : (input.reason?.trim().slice(0, 1000) || null);
  await db.transaction().execute(async (tx) => {
    await sql`update messaging.facebook_connection_state
      set policy_status=${nextStatus},
          policy_reason=${reason},
          policy_updated_at=${input.occurredAt},
          last_error_code=case when ${nextStatus}='BLOCKED' then 'META_POLICY_BLOCK' when ${nextStatus}='WARNING' then 'META_POLICY_WARNING' else last_error_code end,
          updated_at=now(),
          version=version+1
      where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid`.execute(
      tx,
    );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'SYSTEM',
      action: `messaging.facebook.policy_${input.action}`,
      targetType: 'messaging.channel_connection',
      targetId: input.connectionId,
      metadata: { policyStatus: nextStatus, reason },
    });
  });
}

export async function recordFacebookTokenMetadata(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    tokenType: string | null;
    tokenExpiresAt: Date | null;
    dataAccessExpiresAt: Date | null;
    isValid: boolean;
    debuggedAt: Date;
    authorizedMetaUserId?: string | null;
  },
): Promise<void> {
  await db.transaction().execute(async (tx) => {
    await sql`update messaging.facebook_connection_state
      set token_type=${input.tokenType},
          token_expires_at=${input.tokenExpiresAt},
          data_access_expires_at=${input.dataAccessExpiresAt},
          token_is_valid=${input.isValid},
          token_last_debugged_at=${input.debuggedAt},
          authorized_meta_user_id=coalesce(${input.authorizedMetaUserId ?? null},authorized_meta_user_id),
          credential_healthy=case when not ${input.isValid} then false else credential_healthy end,
          status=case when not ${input.isValid} and status<>'DISCONNECTED' then 'NEEDS_REAUTHORIZATION' else status end,
          last_error_at=case when not ${input.isValid} then now() else last_error_at end,
          last_error_code=case when not ${input.isValid} then 'TOKEN_INVALID' else last_error_code end,
          updated_at=now(),
          version=version+1
      where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid`.execute(
      tx,
    );
    if (!input.isValid) {
      await sql`update messaging.channel_connections
        set status='DEGRADED',last_error_at=now(),last_error_code='TOKEN_INVALID',updated_at=now(),version=version+1
        where organization_id=${input.organizationId} and id=${input.connectionId}::uuid and status<>'DISCONNECTED'`.execute(
        tx,
      );
    }
  });
}

function generateConfirmationCode(): string {
  return randomBytes(12).toString('hex').toUpperCase();
}

export async function handleMetaDeauthorizeRequest(
  db: Db,
  input: {
    provider: 'META_MESSENGER' | 'META_INSTAGRAM';
    appId: string;
    metaUserId: string;
    issuedAt: Date | null;
  },
): Promise<{ confirmationCode: string; affectedConnections: number }> {
  const confirmationCode = generateConfirmationCode();
  const isInstagram = input.provider === 'META_INSTAGRAM';
  return db.transaction().execute(async (tx) => {
    const matches = isInstagram
      ? await sql<{
          organization_id: string;
          channel_connection_id: string;
          integration_account_id: string;
        }>`select organization_id,channel_connection_id,integration_account_id
           from messaging.instagram_connection_state
           where app_id=${input.appId} and authorized_meta_user_id=${input.metaUserId} and status<>'DISCONNECTED'
           for update`.execute(tx)
      : await sql<{
          organization_id: string;
          channel_connection_id: string;
          integration_account_id: string;
        }>`select organization_id,channel_connection_id,integration_account_id
           from messaging.facebook_connection_state
           where app_id=${input.appId} and authorized_meta_user_id=${input.metaUserId} and status<>'DISCONNECTED'
           for update`.execute(tx);
    for (const row of matches.rows) {
      await sql`delete from integrations.provider_credentials
        where organization_id=${row.organization_id} and integration_account_id=${row.integration_account_id}::uuid`.execute(
        tx,
      );
      if (isInstagram) {
        await sql`update messaging.instagram_connection_state
          set status='NEEDS_REAUTHORIZATION',credential_healthy=false,webhook_subscription_healthy=false,
              token_is_valid=false,last_error_at=now(),last_error_code='APP_DEAUTHORIZED',updated_at=now(),version=version+1
          where organization_id=${row.organization_id} and channel_connection_id=${row.channel_connection_id}::uuid`.execute(
          tx,
        );
      } else {
        await sql`update messaging.facebook_connection_state
          set status='NEEDS_REAUTHORIZATION',credential_healthy=false,webhook_subscription_healthy=false,
              token_is_valid=false,last_error_at=now(),last_error_code='APP_DEAUTHORIZED',updated_at=now(),version=version+1
          where organization_id=${row.organization_id} and channel_connection_id=${row.channel_connection_id}::uuid`.execute(
          tx,
        );
      }
      await sql`update messaging.channel_connections
        set status='DEGRADED',last_error_at=now(),last_error_code='APP_DEAUTHORIZED',updated_at=now(),version=version+1
        where organization_id=${row.organization_id} and id=${row.channel_connection_id}::uuid`.execute(
        tx,
      );
      await sql`with failed as(
          update messaging.delivery_intents
          set status='FAILED_FINAL',last_error_code='CONNECTION_DEAUTHORIZED',completed_at=now(),updated_at=now()
          where organization_id=${row.organization_id} and channel_connection_id=${row.channel_connection_id}::uuid
            and status in('PENDING','RETRY_WAIT')
          returning message_id
        ) update messaging.messages message
          set delivery_state='FAILED_PERMANENT',failed_at=now(),failure_code='CONNECTION_DEAUTHORIZED',updated_at=now()
          from failed where message.organization_id=${row.organization_id} and message.id=failed.message_id`.execute(
        tx,
      );
      await appendAuditEvent(tx, {
        organizationId: row.organization_id,
        actorType: 'SYSTEM',
        action: isInstagram
          ? 'messaging.instagram.deauthorized_by_meta'
          : 'messaging.facebook.deauthorized_by_meta',
        targetType: 'messaging.channel_connection',
        targetId: row.channel_connection_id,
        metadata: { appId: input.appId, confirmationCode },
      });
    }
    const primaryOrgId = matches.rows[0]?.organization_id ?? null;
    const status = matches.rows.length ? 'COMPLETED' : 'NO_MATCH';
    await sql`insert into messaging.meta_compliance_requests(
        organization_id,provider,app_id,request_type,meta_user_id,confirmation_code,status,affected_connections,issued_at,completed_at
      ) values(
        ${primaryOrgId},${input.provider},${input.appId},'DEAUTHORIZE',${input.metaUserId},${confirmationCode},${status},${matches.rows.length},${input.issuedAt},now()
      )`.execute(tx);
    return { confirmationCode, affectedConnections: matches.rows.length };
  });
}

export async function handleMetaDataDeletionRequest(
  db: Db,
  input: {
    provider: 'META_MESSENGER' | 'META_INSTAGRAM';
    appId: string;
    metaUserId: string;
    issuedAt: Date | null;
  },
): Promise<{ confirmationCode: string; status: 'COMPLETED' | 'NO_MATCH'; affectedConnections: number }> {
  const confirmationCode = generateConfirmationCode();
  const isInstagram = input.provider === 'META_INSTAGRAM';
  return db.transaction().execute(async (tx) => {
    const matches = isInstagram
      ? await sql<{
          organization_id: string;
          channel_connection_id: string;
          integration_account_id: string;
        }>`select organization_id,channel_connection_id,integration_account_id
           from messaging.instagram_connection_state
           where app_id=${input.appId} and authorized_meta_user_id=${input.metaUserId} and status<>'DISCONNECTED'
           for update`.execute(tx)
      : await sql<{
          organization_id: string;
          channel_connection_id: string;
          integration_account_id: string;
        }>`select organization_id,channel_connection_id,integration_account_id
           from messaging.facebook_connection_state
           where app_id=${input.appId} and authorized_meta_user_id=${input.metaUserId} and status<>'DISCONNECTED'
           for update`.execute(tx);
    for (const row of matches.rows) {
      await sql`delete from integrations.provider_credentials
        where organization_id=${row.organization_id} and integration_account_id=${row.integration_account_id}::uuid`.execute(
        tx,
      );
      await sql`update integrations.integration_accounts
        set status='DISABLED',updated_at=now(),version=version+1
        where organization_id=${row.organization_id} and id=${row.integration_account_id}::uuid`.execute(
        tx,
      );
      if (isInstagram) {
        await sql`update messaging.instagram_connection_state
          set status='DISCONNECTED',credential_healthy=false,webhook_subscription_healthy=false,
              token_is_valid=false,authorized_meta_user_id=null,disconnected_at=now(),
              last_error_at=now(),last_error_code='DATA_DELETION_REQUESTED',updated_at=now(),version=version+1
          where organization_id=${row.organization_id} and channel_connection_id=${row.channel_connection_id}::uuid`.execute(
          tx,
        );
      } else {
        await sql`update messaging.facebook_connection_state
          set status='DISCONNECTED',credential_healthy=false,webhook_subscription_healthy=false,
              token_is_valid=false,authorized_meta_user_id=null,disconnected_at=now(),
              last_error_at=now(),last_error_code='DATA_DELETION_REQUESTED',updated_at=now(),version=version+1
          where organization_id=${row.organization_id} and channel_connection_id=${row.channel_connection_id}::uuid`.execute(
          tx,
        );
      }
      await sql`update messaging.channel_connections
        set status='DISCONNECTED',last_error_at=now(),last_error_code='DATA_DELETION_REQUESTED',updated_at=now(),version=version+1
        where organization_id=${row.organization_id} and id=${row.channel_connection_id}::uuid`.execute(
        tx,
      );
      await sql`with failed as(
          update messaging.delivery_intents
          set status='FAILED_FINAL',last_error_code='DATA_DELETION_REQUESTED',completed_at=now(),updated_at=now()
          where organization_id=${row.organization_id} and channel_connection_id=${row.channel_connection_id}::uuid
            and status in('PENDING','RETRY_WAIT')
          returning message_id
        ) update messaging.messages message
          set delivery_state='FAILED_PERMANENT',failed_at=now(),failure_code='DATA_DELETION_REQUESTED',updated_at=now()
          from failed where message.organization_id=${row.organization_id} and message.id=failed.message_id`.execute(
        tx,
      );
      await appendAuditEvent(tx, {
        organizationId: row.organization_id,
        actorType: 'SYSTEM',
        action: isInstagram
          ? 'messaging.instagram.data_deletion_processed'
          : 'messaging.facebook.data_deletion_processed',
        targetType: 'messaging.channel_connection',
        targetId: row.channel_connection_id,
        metadata: { appId: input.appId, confirmationCode },
      });
    }
    // Delete only OAuth attempts belonging to this Meta user (never wipe other admins' attempts).
    if (isInstagram) {
      await sql`delete from messaging.instagram_oauth_attempts
        where authorized_meta_user_id=${input.metaUserId} and status in('PENDING','AUTHORIZED')`.execute(tx);
      await sql`update messaging.instagram_connection_state
        set authorized_meta_user_id=null,updated_at=now()
        where app_id=${input.appId} and authorized_meta_user_id=${input.metaUserId}`.execute(tx);
    } else {
      await sql`delete from messaging.facebook_oauth_attempts
        where authorized_meta_user_id=${input.metaUserId} and status in('PENDING','AUTHORIZED')`.execute(tx);
      await sql`update messaging.facebook_connection_state
        set authorized_meta_user_id=null,updated_at=now()
        where app_id=${input.appId} and authorized_meta_user_id=${input.metaUserId}`.execute(tx);
    }

    const primaryOrgId = matches.rows[0]?.organization_id ?? null;
    const status: 'COMPLETED' | 'NO_MATCH' = matches.rows.length ? 'COMPLETED' : 'NO_MATCH';
    await sql`insert into messaging.meta_compliance_requests(
        organization_id,provider,app_id,request_type,meta_user_id,confirmation_code,status,affected_connections,issued_at,completed_at
      ) values(
        ${primaryOrgId},${input.provider},${input.appId},'DATA_DELETION',${input.metaUserId},${confirmationCode},${status},${matches.rows.length},${input.issuedAt},now()
      )`.execute(tx);
    return { confirmationCode, status, affectedConnections: matches.rows.length };
  });
}

export async function getMetaDataDeletionStatus(
  db: Db,
  confirmationCode: string,
): Promise<{
  confirmationCode: string;
  status: string;
  requestedAt: string;
  completedAt: string | null;
} | null> {
  if (!/^[A-Z0-9]{12,64}$/.test(confirmationCode)) return null;
  const result = await sql<{
    confirmation_code: string;
    status: string;
    created_at: Date;
    completed_at: Date | null;
  }>`select confirmation_code,status,created_at,completed_at
     from messaging.meta_compliance_requests
     where request_type='DATA_DELETION' and confirmation_code=${confirmationCode}
     limit 1`.execute(db);
  const row = result.rows[0];
  if (!row) return null;
  return {
    confirmationCode: row.confirmation_code,
    status: row.status,
    requestedAt: row.created_at.toISOString(),
    completedAt: iso(row.completed_at),
  };
}

export async function recordFacebookSendSuccess(
  db: Db,
  input: { organizationId: string; connectionId: string },
): Promise<void> {
  await sql`update messaging.facebook_connection_state set last_outbound_at=now(),last_error_code=null,updated_at=now() where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid`.execute(
    db,
  );
}

export async function markFacebookSubscription(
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
    await sql`update messaging.facebook_connection_state set status=case when not ${input.healthy} then 'WEBHOOK_INCOMPLETE' when routing_status<>'OWNER_CONFIRMED' then 'ROUTING_UNVERIFIED' when required_scopes<@granted_scopes then 'CONNECTED' else 'LIMITED_PERMISSIONS' end,webhook_subscription_healthy=${input.healthy},subscribed_fields=${input.fields}::text[],last_verified_at=now(),last_error_at=case when ${input.errorCode ?? null}::text is null then last_error_at else now() end,last_error_code=${input.errorCode ?? null},updated_at=now(),version=version+1 where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid`.execute(
      tx,
    );
    await sql`update messaging.channel_connections connection set status=case when state.status='CONNECTED' then 'ACTIVE' else 'DEGRADED' end,last_healthy_at=case when state.status='CONNECTED' then now() else connection.last_healthy_at end,last_error_at=case when ${input.healthy} then connection.last_error_at else now() end,last_error_code=${input.errorCode ?? null},updated_at=now(),version=connection.version+1 from messaging.facebook_connection_state state where connection.organization_id=${input.organizationId} and connection.id=${input.connectionId}::uuid and state.organization_id=connection.organization_id and state.channel_connection_id=connection.id`.execute(
      tx,
    );
    if (input.actorId)
      await appendAuditEvent(tx, {
        organizationId: input.organizationId,
        actorId: input.actorId,
        actorType: 'USER',
        action: input.healthy
          ? 'messaging.facebook.subscription_enabled'
          : 'messaging.facebook.subscription_disabled',
        targetType: 'messaging.channel_connection',
        targetId: input.connectionId,
        metadata: { fields: input.fields },
      });
  });
}

export async function assertFacebookConnectionVersion(
  db: Db,
  input: { organizationId: string; connectionId: string; expectedVersion: string },
): Promise<void> {
  const result =
    await sql`select 1 from messaging.facebook_connection_state where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid and version=${input.expectedVersion}::bigint and status<>'DISCONNECTED'`.execute(
      db,
    );
  if (!result.rows[0])
    throw new MessagingDomainError(
      'STALE_VERSION',
      'Facebook connection changed before this request.',
    );
}

export async function updateFacebookAssurance(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    actorId: string;
    expectedVersion: string;
    permissionReviewStatus?: FacebookConnectionView['permissionReviewStatus'];
    routingStatus?: FacebookConnectionView['readiness']['routing'];
    operationalStatus?: FacebookConnectionView['readiness']['operational'];
  },
): Promise<void> {
  await db.transaction().execute(async (tx) => {
    const updated =
      await sql`
        update messaging.facebook_connection_state
        set permission_review_status=coalesce(${input.permissionReviewStatus ?? null}, permission_review_status),
            routing_status=coalesce(${input.routingStatus ?? null}, routing_status),
            routing_confirmed_at=case
              when ${input.routingStatus ?? null}='OWNER_CONFIRMED' then now()
              when ${input.routingStatus ?? null}::text is null then routing_confirmed_at
            end,
            routing_confirmed_by_actor_id=case
              when ${input.routingStatus ?? null}='OWNER_CONFIRMED' then ${input.actorId}::uuid
              when ${input.routingStatus ?? null}::text is null then routing_confirmed_by_actor_id
            end,
            operational_status=coalesce(${input.operationalStatus ?? null}, operational_status),
            operational_checked_at=case
              when ${input.operationalStatus ?? null} in ('PASSED','FAILED') then now()
              when ${input.operationalStatus ?? null}::text is null then operational_checked_at
            end,
            operational_checked_by_actor_id=case
              when ${input.operationalStatus ?? null} in ('PASSED','FAILED') then ${input.actorId}::uuid
              when ${input.operationalStatus ?? null}::text is null then operational_checked_by_actor_id
            end,
            updated_at=now(),
            version=version+1
        where organization_id=${input.organizationId}
          and channel_connection_id=${input.connectionId}::uuid
          and version=${input.expectedVersion}::bigint
          and status<>'DISCONNECTED'
        returning channel_connection_id
      `.execute(
        tx,
      );
    if (!updated.rows[0])
      throw new MessagingDomainError(
        'STALE_VERSION',
        'Facebook connection changed before this request.',
      );
    await sql`update messaging.facebook_connection_state set status=case when status in('SUSPENDED','NEEDS_REAUTHORIZATION','DISCONNECTED') then status when not webhook_subscription_healthy then 'WEBHOOK_INCOMPLETE' when routing_status<>'OWNER_CONFIRMED' then 'ROUTING_UNVERIFIED' when required_scopes<@granted_scopes then 'CONNECTED' else 'LIMITED_PERMISSIONS' end where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid`.execute(
      tx,
    );
    await sql`update messaging.channel_connections connection set status=case when state.status='CONNECTED' then 'ACTIVE' when state.status='SUSPENDED' then 'DISABLED' else 'DEGRADED' end,updated_at=now(),version=connection.version+1 from messaging.facebook_connection_state state where connection.organization_id=${input.organizationId} and connection.id=${input.connectionId}::uuid and state.organization_id=connection.organization_id and state.channel_connection_id=connection.id`.execute(
      tx,
    );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      actorType: 'USER',
      action: 'messaging.facebook.assurance_updated',
      targetType: 'messaging.channel_connection',
      targetId: input.connectionId,
      metadata: {
        permissionReviewStatus: input.permissionReviewStatus ?? null,
        routingStatus: input.routingStatus ?? null,
        operationalStatus: input.operationalStatus ?? null,
      },
    });
  });
}

export async function disconnectFacebookConnection(
  db: Db,
  input: { organizationId: string; connectionId: string; actorId: string; errorCode?: string },
): Promise<void> {
  await db.transaction().execute(async (tx) => {
    const found = await sql<{
      integration_account_id: string;
    }>`update messaging.facebook_connection_state set status='DISCONNECTED',credential_healthy=false,webhook_subscription_healthy=false,disconnected_at=now(),disconnected_by_actor_id=${input.actorId},last_error_code=${input.errorCode ?? null},updated_at=now(),version=version+1 where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid and status<>'DISCONNECTED' returning integration_account_id`.execute(
      tx,
    );
    if (!found.rows[0])
      throw new MessagingDomainError(
        'CONVERSATION_NOT_FOUND',
        'Facebook connection was not found.',
      );
    await sql`update messaging.channel_connections set status='DISCONNECTED',updated_at=now(),version=version+1 where organization_id=${input.organizationId} and id=${input.connectionId}::uuid`.execute(
      tx,
    );
    await sql`delete from integrations.provider_credentials where organization_id=${input.organizationId} and integration_account_id=${found.rows[0].integration_account_id}::uuid`.execute(
      tx,
    );
    await sql`update integrations.integration_accounts set status='DISABLED',updated_at=now(),version=version+1 where organization_id=${input.organizationId} and id=${found.rows[0].integration_account_id}::uuid`.execute(
      tx,
    );
    await sql`with failed as(update messaging.delivery_intents set status='FAILED_FINAL',last_error_code='CONNECTION_DISCONNECTED',completed_at=now(),updated_at=now() where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid and status in('PENDING','RETRY_WAIT') returning message_id) update messaging.messages message set delivery_state='FAILED_PERMANENT',failed_at=now(),failure_code='CONNECTION_DISCONNECTED',updated_at=now() from failed where message.organization_id=${input.organizationId} and message.id=failed.message_id`.execute(
      tx,
    );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      actorType: 'USER',
      action: 'messaging.facebook.disconnected',
      targetType: 'messaging.channel_connection',
      targetId: input.connectionId,
      metadata: {},
    });
  });
}

export async function setFacebookConnectionSuspended(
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
    const updated = await sql<{
      version: string;
    }>`update messaging.facebook_connection_state state set status=case when ${input.suspended} then 'SUSPENDED' when not credential_healthy then 'NEEDS_REAUTHORIZATION' when not webhook_subscription_healthy then 'WEBHOOK_INCOMPLETE' when routing_status<>'OWNER_CONFIRMED' then 'ROUTING_UNVERIFIED' when required_scopes<@granted_scopes then 'CONNECTED' else 'LIMITED_PERMISSIONS' end,updated_at=now(),version=version+1 where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid and version=${input.expectedVersion}::bigint and status<>'DISCONNECTED' returning version::text`.execute(
      tx,
    );
    if (!updated.rows[0])
      throw new MessagingDomainError(
        'STALE_VERSION',
        'Facebook connection changed before this request.',
      );
    await sql`update messaging.channel_connections connection set status=case when state.status='SUSPENDED' then 'DISABLED' when state.status='CONNECTED' then 'ACTIVE' else 'DEGRADED' end,updated_at=now(),version=connection.version+1 from messaging.facebook_connection_state state where connection.organization_id=${input.organizationId} and connection.id=${input.connectionId}::uuid and state.organization_id=connection.organization_id and state.channel_connection_id=connection.id`.execute(
      tx,
    );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorId: input.actorId,
      actorType: 'USER',
      action: input.suspended ? 'messaging.facebook.suspended' : 'messaging.facebook.resumed',
      targetType: 'messaging.channel_connection',
      targetId: input.connectionId,
      metadata: {},
    });
  });
}

export function facebookEventKey(pageId: string, event: Record<string, unknown>): string {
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
  const messageEdit =
    event.message_edit && typeof event.message_edit === 'object'
      ? (event.message_edit as Record<string, unknown>)
      : undefined;
  if (typeof messageEdit?.mid === 'string') {
    const rev = typeof messageEdit.num_edit === 'number' ? messageEdit.num_edit : 0;
    return `message_edit:${messageEdit.mid}:${rev}`;
  }
  return `event:${digest(JSON.stringify({ pageId, sender: event.sender, recipient: event.recipient, timestamp: event.timestamp, delivery: event.delivery, read: event.read, postback: event.postback, reaction: event.reaction, referral: event.referral, optin: event.optin, policy_enforcement: event.policy_enforcement, pass_thread_control: event.pass_thread_control, take_thread_control: event.take_thread_control, request_thread_control: event.request_thread_control }))}`;
}

export async function acceptFacebookWebhookEvents(
  db: Db,
  entries: readonly Record<string, unknown>[],
): Promise<{ accepted: number; duplicates: number; unknownPages: number }> {
  let accepted = 0,
    duplicates = 0,
    unknownPages = 0;
  for (const entry of entries) {
    const pageId = typeof entry.id === 'string' ? entry.id : '';
    if (!pageId) continue;
    const events = metaMessagingEvents(entry, pageId, { includeCustomerStandby: true });
    if (!events.length) continue;
    const connection = await sql<{
      organization_id: string;
      id: string;
    }>`select organization_id,id from messaging.channel_connections where channel_kind='FACEBOOK' and provider_account_id=${pageId} and status<>'DISCONNECTED'`.execute(
      db,
    );
    if (!connection.rows[0]) {
      unknownPages++;
      continue;
    }
    for (const event of events) {
      const key = facebookEventKey(pageId, event);
      const eventType = event.message
        ? 'MESSAGE'
        : event.message_edit
          ? 'MESSAGE_EDIT'
          : event.reaction
            ? 'REACTION'
            : event.referral
              ? 'REFERRAL'
              : event.optin
                ? 'OPTIN'
                : event.postback
                  ? 'POSTBACK'
                  : event.delivery
                    ? 'DELIVERY'
                    : event.read
                      ? 'READ'
                      : event.policy_enforcement
                        ? 'POLICY_ENFORCEMENT'
                        : event.pass_thread_control ||
                            event.take_thread_control ||
                            event.request_thread_control
                          ? 'HANDOVER'
                          : 'UNSUPPORTED';
      const inserted =
        await sql`insert into messaging.provider_events(organization_id,channel_connection_id,provider,provider_account_id,event_key,event_type,payload,provider_occurred_at,status) values(${connection.rows[0].organization_id},${connection.rows[0].id},'META_MESSENGER',${pageId},${key},${eventType},${JSON.stringify(event)}::jsonb,${typeof event.timestamp === 'number' ? new Date(event.timestamp) : null},'PENDING') on conflict(provider,provider_account_id,event_key) do nothing returning id`.execute(
          db,
        );
      if (inserted.rows.length) accepted++;
      else duplicates++;
    }
    if (connection.rows[0])
      await sql`update messaging.facebook_connection_state set last_webhook_at=now(),updated_at=now() where organization_id=${connection.rows[0].organization_id} and channel_connection_id=${connection.rows[0].id}`.execute(
        db,
      );
  }
  return { accepted, duplicates, unknownPages };
}

export interface ClaimedFacebookEvent {
  readonly id: string;
  readonly organizationId: string;
  readonly connectionId: string;
  readonly pageId: string;
  readonly eventType: string;
  readonly payload: Record<string, unknown>;
  readonly receivedAt: Date;
  readonly attemptCount: number;
  readonly maxAttempts: number;
  readonly leaseOwner: string;
}
export async function claimFacebookProviderEvent(
  db: Db,
  workerId: string,
): Promise<ClaimedFacebookEvent | undefined> {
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
  }>`with candidate as(select event.id from messaging.provider_events event join messaging.facebook_connection_state state on state.organization_id=event.organization_id and state.channel_connection_id=event.channel_connection_id where event.provider='META_MESSENGER' and state.status not in('SUSPENDED','DISCONNECTED') and ((event.status in('PENDING','RETRY_WAIT') and event.available_at<=now()) or (event.status='PROCESSING' and event.lease_expires_at<=now())) and event.attempt_count<event.max_attempts order by event.available_at,event.id for update of event skip locked limit 1) update messaging.provider_events event set status='PROCESSING',lease_owner=${workerId},lease_expires_at=now()+interval '60 seconds',attempt_count=attempt_count+1 from candidate where event.id=candidate.id returning event.id::text,event.organization_id,event.channel_connection_id,event.provider_account_id,event.event_type,event.payload,event.received_at,event.attempt_count,event.max_attempts`.execute(
    db,
  );
  const row = result.rows[0];
  return row
    ? {
        id: row.id,
        organizationId: row.organization_id,
        connectionId: row.channel_connection_id,
        pageId: row.provider_account_id,
        eventType: row.event_type,
        payload: row.payload,
        receivedAt: row.received_at,
        attemptCount: row.attempt_count,
        maxAttempts: row.max_attempts,
        leaseOwner: workerId,
      }
    : undefined;
}
export async function completeFacebookProviderEvent(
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

export async function resolveFacebookConversation(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    senderId: string;
    displayName?: string | null;
    avatarUrl?: string | null;
    providerConversationId?: string | null;
    reuseClosed?: boolean;
  },
): Promise<{ conversationId: string; contactIdentityId: string; needsProfileLookup: boolean }> {
  const cleanName = input.displayName?.trim().slice(0, 160) || null;
  const cleanAvatar =
    input.avatarUrl && input.avatarUrl.startsWith('https://') ? input.avatarUrl : null;
  return db.transaction().execute(async (tx) => {
    await sql`select pg_advisory_xact_lock(hashtextextended(${`${input.organizationId}:${input.connectionId}:${input.senderId}`},0))`.execute(
      tx,
    );
    let identity = await sql<{
      id: string;
      contact_id: string;
      display_name: string | null;
    }>`select id,contact_id,display_name from messaging.contact_identities where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid and external_subject_id=${input.senderId}`.execute(
      tx,
    );
    let needsProfileLookup = false;
    if (!identity.rows[0]) {
      const contact = await sql<{
        id: string;
      }>`insert into messaging.contacts(organization_id,display_name) values(${input.organizationId},${cleanName}) returning id`.execute(
        tx,
      );
      identity = await sql<{
        id: string;
        contact_id: string;
        display_name: string | null;
      }>`insert into messaging.contact_identities(organization_id,contact_id,channel_kind,channel_connection_id,external_subject_id,display_name,avatar_url,verification_status) values(${input.organizationId},${contact.rows[0]!.id},'FACEBOOK',${input.connectionId},${input.senderId},${cleanName},${cleanAvatar},'CHANNEL_ASSERTED') returning id,contact_id,display_name`.execute(
        tx,
      );
      needsProfileLookup = !cleanName;
    } else {
      await sql`update messaging.contact_identities
        set display_name=coalesce(display_name,${cleanName}),
            avatar_url=coalesce(avatar_url,${cleanAvatar}),
            last_seen_at=now(),
            updated_at=now()
        where organization_id=${input.organizationId} and id=${identity.rows[0].id}`.execute(tx);
      if (cleanName) {
        await sql`update messaging.contacts
          set display_name=coalesce(display_name,${cleanName}),updated_at=now()
          where organization_id=${input.organizationId} and id=${identity.rows[0].contact_id}`.execute(
          tx,
        );
      }
      needsProfileLookup = !identity.rows[0].display_name && !cleanName;
    }
    let conversation = await sql<{
      id: string;
    }>`select id from messaging.conversations where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid and contact_identity_id=${identity.rows[0]!.id} and (${input.reuseClosed ?? false} or status in('NEW','OPEN','PENDING','RESOLVED')) order by created_at desc limit 1`.execute(
      tx,
    );
    if (!conversation.rows[0])
      conversation = await sql<{
        id: string;
      }>`insert into messaging.conversations(organization_id,channel_connection_id,channel_kind,contact_id,contact_identity_id,provider_conversation_id,status) values(${input.organizationId},${input.connectionId},'FACEBOOK',${identity.rows[0]!.contact_id},${identity.rows[0]!.id},${input.providerConversationId ?? null},'NEW') returning id`.execute(
        tx,
      );
    return {
      conversationId: conversation.rows[0]!.id,
      contactIdentityId: identity.rows[0]!.id,
      needsProfileLookup,
    };
  });
}

export async function updateFacebookContactProfile(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    senderId: string;
    displayName: string | null;
    avatarUrl: string | null;
  },
): Promise<void> {
  const cleanName = input.displayName?.trim().slice(0, 160) || null;
  const cleanAvatar =
    input.avatarUrl && input.avatarUrl.startsWith('https://') ? input.avatarUrl : null;
  if (!cleanName && !cleanAvatar) return;
  await db.transaction().execute(async (tx) => {
    const updated = await sql<{ contact_id: string }>`
      update messaging.contact_identities
      set display_name=coalesce(display_name,${cleanName}),
          avatar_url=coalesce(avatar_url,${cleanAvatar}),
          updated_at=now()
      where organization_id=${input.organizationId}
        and channel_connection_id=${input.connectionId}::uuid
        and external_subject_id=${input.senderId}
      returning contact_id`.execute(tx);
    if (updated.rows[0] && cleanName) {
      await sql`update messaging.contacts
        set display_name=coalesce(display_name,${cleanName}),updated_at=now()
        where organization_id=${input.organizationId} and id=${updated.rows[0].contact_id}`.execute(
        tx,
      );
    }
  });
}

export async function ingestFacebookMessage(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    senderId: string;
    messageId: string;
    displayName?: string | null;
    text?: string | null;
    providerCreatedAt?: Date | null;
    structuredPayload?: Record<string, unknown>;
    messageMetadata?: Record<string, unknown>;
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
): Promise<{ needsProfileLookup: boolean }> {
  if (await hasMetaMessageReference(db, input)) return { needsProfileLookup: false };
  const target = await resolveFacebookConversation(db, input);
  await acceptInboundMessage(db, {
    organizationId: input.organizationId,
    conversationId: target.conversationId,
    contactIdentityId: target.contactIdentityId,
    idempotencyKey: `facebook:${input.connectionId}:${input.messageId}`,
    externalMessageId: input.messageId,
    ...(input.text ? { text: input.text } : {}),
    ...(input.attachments ? { providerAttachments: input.attachments } : {}),
    ...(input.structuredPayload ? { providerContext: input.structuredPayload } : {}),
    ...(input.messageMetadata ? { structuredPayload: { facebook: input.messageMetadata } } : {}),
    ...(input.providerCreatedAt ? { providerCreatedAt: input.providerCreatedAt } : {}),
  });
  await sql`update messaging.facebook_connection_state set last_inbound_at=now(),updated_at=now() where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid`.execute(
    db,
  );
  return { needsProfileLookup: target.needsProfileLookup };
}

export async function applyFacebookReactionEvent(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    senderId: string;
    messageId: string;
    action: 'react' | 'unreact';
    emoji?: string | null;
    reaction?: string | null;
    occurredAt: Date;
  },
): Promise<boolean> {
  return db.transaction().execute(async (tx) => {
    const found = await sql<{ message_id: string; conversation_id: string }>`
      select ref.message_id,m.conversation_id
      from messaging.message_external_references ref
      join messaging.messages m on m.organization_id=ref.organization_id and m.id=ref.message_id
      where ref.organization_id=${input.organizationId}
        and ref.channel_connection_id=${input.connectionId}::uuid
        and ref.reference_type='PROVIDER_MESSAGE'
        and ref.external_id=${input.messageId}
      limit 1`.execute(tx);
    const row = found.rows[0];
    if (!row) return false;
    if (input.action === 'unreact') {
      await sql`update messaging.messages
        set structured_payload=coalesce(structured_payload,'{}'::jsonb) #- array['facebook','reactions',${input.senderId}],
            updated_at=now()
        where organization_id=${input.organizationId} and id=${row.message_id}`.execute(tx);
    } else {
      const value = {
        emoji: input.emoji ?? null,
        reaction: input.reaction ?? null,
        updatedAt: input.occurredAt.toISOString(),
      };
      await sql`update messaging.messages
        set structured_payload=jsonb_set(
              jsonb_set(
                jsonb_set(coalesce(structured_payload,'{}'::jsonb),'{facebook}',coalesce(structured_payload->'facebook','{}'::jsonb),true),
                '{facebook,reactions}',coalesce(structured_payload->'facebook'->'reactions','{}'::jsonb),true
              ),
              array['facebook','reactions',${input.senderId}],
              ${JSON.stringify(value)}::jsonb,
              true
            ),
            updated_at=now()
        where organization_id=${input.organizationId} and id=${row.message_id}`.execute(tx);
    }
    await appendRealtimeEvent(tx as Db, {
      organizationId: input.organizationId,
      audienceType: 'ORGANIZATION',
      conversationId: row.conversation_id,
      eventType: 'messaging.message.updated.v1',
      aggregateId: row.message_id,
      aggregateVersion: 1,
      payload: { conversationId: row.conversation_id, messageId: row.message_id, action: input.action },
    });
    return true;
  });
}

export async function applyFacebookMessageEdit(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    messageId: string;
    newText: string;
    editNumber: number;
    occurredAt: Date;
  },
): Promise<boolean> {
  const cleanText = input.newText.trim().slice(0, 10_000);
  if (!cleanText) return false;
  return db.transaction().execute(async (tx) => {
    const found = await sql<{
      message_id: string;
      conversation_id: string;
      text_body: string | null;
      structured_payload: Record<string, unknown> | null;
    }>`select ref.message_id,m.conversation_id,m.text_body,m.structured_payload
      from messaging.message_external_references ref
      join messaging.messages m on m.organization_id=ref.organization_id and m.id=ref.message_id
      where ref.organization_id=${input.organizationId}
        and ref.channel_connection_id=${input.connectionId}::uuid
        and ref.reference_type='PROVIDER_MESSAGE'
        and ref.external_id=${input.messageId}
      limit 1`.execute(tx);
    const row = found.rows[0];
    if (!row) return false;
    const fbMeta =
      row.structured_payload?.facebook && typeof row.structured_payload.facebook === 'object'
        ? (row.structured_payload.facebook as Record<string, unknown>)
        : {};
    const priorHistory = Array.isArray(fbMeta.editHistory) ? fbMeta.editHistory : [];
    const maxPriorEdit = priorHistory.reduce<number>((max, entry) => {
      const value =
        entry && typeof entry === 'object' && 'editNumber' in entry
          ? Number((entry as { editNumber?: unknown }).editNumber)
          : 0;
      return Number.isFinite(value) && value > max ? value : max;
    }, 0);
    // Ignore stale out-of-order edit revisions so newer text is never overwritten.
    if (input.editNumber > 0 && maxPriorEdit > 0 && input.editNumber <= maxPriorEdit) {
      return true;
    }
    const nextHistory = [
      ...priorHistory.slice(-4),
      { text: row.text_body, editedAt: input.occurredAt.toISOString(), editNumber: input.editNumber },
    ];
    await sql`update messaging.messages
      set text_body=${cleanText},
          edited_at=${input.occurredAt},
          structured_payload=jsonb_set(
            jsonb_set(coalesce(structured_payload,'{}'::jsonb),'{facebook}',coalesce(structured_payload->'facebook','{}'::jsonb),true),
            '{facebook,editHistory}',
            ${JSON.stringify(nextHistory)}::jsonb,
            true
          ),
          updated_at=now()
      where organization_id=${input.organizationId} and id=${row.message_id}`.execute(tx);
    await appendRealtimeEvent(tx as Db, {
      organizationId: input.organizationId,
      audienceType: 'ORGANIZATION',
      conversationId: row.conversation_id,
      eventType: 'messaging.message.updated.v1',
      aggregateId: row.message_id,
      aggregateVersion: Math.max(1, input.editNumber),
      payload: { conversationId: row.conversation_id, messageId: row.message_id, edited: true },
    });
    return true;
  });
}

export async function applyFacebookMessageDeleted(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    messageId: string;
    occurredAt: Date;
  },
): Promise<boolean> {
  return db.transaction().execute(async (tx) => {
    const found = await sql<{ message_id: string; conversation_id: string }>`
      select ref.message_id,m.conversation_id
      from messaging.message_external_references ref
      join messaging.messages m on m.organization_id=ref.organization_id and m.id=ref.message_id
      where ref.organization_id=${input.organizationId}
        and ref.channel_connection_id=${input.connectionId}::uuid
        and ref.reference_type='PROVIDER_MESSAGE'
        and ref.external_id=${input.messageId}
      limit 1`.execute(tx);
    const row = found.rows[0];
    if (!row) return false;
    await sql`update messaging.messages
      set text_body='[Message unsent by customer]',
          retracted_at=coalesce(retracted_at,${input.occurredAt}),
          updated_at=now()
      where organization_id=${input.organizationId} and id=${row.message_id}`.execute(tx);
    await appendRealtimeEvent(tx as Db, {
      organizationId: input.organizationId,
      audienceType: 'ORGANIZATION',
      conversationId: row.conversation_id,
      eventType: 'messaging.message.updated.v1',
      aggregateId: row.message_id,
      aggregateVersion: 1,
      payload: { conversationId: row.conversation_id, messageId: row.message_id, retracted: true },
    });
    const latest = await sql<{ id: string }>`
      select last_message_id id from messaging.conversations
      where organization_id=${input.organizationId} and id=${row.conversation_id}::uuid`.execute(tx);
    if (latest.rows[0]?.id === row.message_id) {
      await appendRealtimeEvent(tx as Db, {
        organizationId: input.organizationId,
        audienceType: 'ORGANIZATION',
        conversationId: row.conversation_id,
        eventType: 'messaging.inbox.invalidated.v1',
        aggregateId: row.conversation_id,
        aggregateVersion: 1,
        payload: { conversationId: row.conversation_id },
      });
    }
    return true;
  });
}

export async function applyFacebookReferralEvent(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    senderId: string;
    referral: Record<string, unknown>;
    occurredAt: Date;
    source: 'REFERRAL' | 'POSTBACK' | 'OPTIN';
  },
): Promise<void> {
  const target = await resolveFacebookConversation(db, {
    organizationId: input.organizationId,
    connectionId: input.connectionId,
    senderId: input.senderId,
    reuseClosed: true,
  });
  const sanitized = {
    source: input.source,
    providerSource: typeof input.referral.source === 'string' ? input.referral.source : null,
    type: typeof input.referral.type === 'string' ? input.referral.type : null,
    ref: typeof input.referral.ref === 'string' ? input.referral.ref.slice(0, 500) : null,
    adId: typeof input.referral.ad_id === 'string' ? input.referral.ad_id : null,
    adsContextData:
      input.referral.ads_context_data && typeof input.referral.ads_context_data === 'object'
        ? input.referral.ads_context_data
        : null,
    occurredAt: input.occurredAt.toISOString(),
  };
  await db.transaction().execute(async (tx) => {
    await sql`update messaging.conversations
      set context=jsonb_set(
            jsonb_set(coalesce(context,'{}'::jsonb),'{facebook}',coalesce(context->'facebook','{}'::jsonb),true),
            '{facebook,referral}',
            ${JSON.stringify(sanitized)}::jsonb,
            true
          ),
          updated_at=now(),
          version=version+1
      where organization_id=${input.organizationId} and id=${target.conversationId}::uuid`.execute(tx);
    await sql`insert into messaging.conversation_events(
        organization_id,conversation_id,event_type,to_value
      ) values(
        ${input.organizationId},${target.conversationId}::uuid,'FACEBOOK_REFERRAL',
        ${JSON.stringify(sanitized)}::jsonb
      )`.execute(tx);
  });
}

export async function ingestHistoricalFacebookMessage(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    senderId: string;
    displayName?: string | null;
    fromPage: boolean;
    messageId: string;
    text?: string | null;
    providerCreatedAt: Date;
    providerConversationId: string;
    attachments?: readonly {
      kind: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE' | 'STICKER' | 'PROVIDER_SHARE';
      externalId?: string;
      mimeType?: string;
      sourceUrl?: string;
    }[];
  },
): Promise<boolean> {
  if (await hasMetaMessageReference(db, input)) return false;
  const target = await resolveFacebookConversation(db, {
    organizationId: input.organizationId,
    connectionId: input.connectionId,
    senderId: input.senderId,
    ...(input.displayName ? { displayName: input.displayName } : {}),
    providerConversationId: input.providerConversationId,
    reuseClosed: true,
  });
  if (!input.fromPage) {
    const accepted = await acceptInboundMessage(db, {
      organizationId: input.organizationId,
      conversationId: target.conversationId,
      contactIdentityId: target.contactIdentityId,
      idempotencyKey: `facebook-history:${input.connectionId}:${input.messageId}`,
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

export async function ingestFacebookNativeReply(
  db: Db,
  input: MetaOutboundReply & { recipientId: string; sourceAppId?: string },
): Promise<boolean> {
  if (await hasMetaMessageReference(db, input)) return false;
  const target = await resolveFacebookConversation(db, {
    ...input,
    senderId: input.recipientId,
    reuseClosed: true,
  });
  return storeMetaOutboundReply(db, { ...input, conversationId: target.conversationId, live: true });
}

export async function reconcileFacebookEcho(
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

export async function applyFacebookReceipt(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    providerMessageIds: readonly string[];
    state: 'DELIVERED' | 'READ';
    occurredAt: Date;
  },
): Promise<number> {
  return db.transaction().execute(async (tx) => {
    const result = await sql<{
      id: string;
      conversation_id: string;
    }>`update messaging.messages message set
        delivery_state=case
          when ${input.state}='READ' and delivery_state in('QUEUED','SENDING','SENT','DELIVERED','UNKNOWN') then 'READ'
          when ${input.state}='DELIVERED' and delivery_state in('SENT','SENDING','QUEUED','UNKNOWN') then 'DELIVERED'
          else delivery_state
        end,
        delivered_at=case when ${input.state} in('DELIVERED','READ') and delivery_state in('QUEUED','SENDING','SENT','DELIVERED','UNKNOWN') then coalesce(delivered_at,${input.occurredAt}) else delivered_at end,
        read_at=case when ${input.state}='READ' and delivery_state in('QUEUED','SENDING','SENT','DELIVERED','UNKNOWN') then coalesce(read_at,${input.occurredAt}) else read_at end,
        failed_at=case when delivery_state='UNKNOWN' then null else failed_at end,
        failure_code=case when delivery_state='UNKNOWN' then null else failure_code end,
        updated_at=now()
      from messaging.message_external_references ref
      where ref.organization_id=${input.organizationId} and ref.channel_connection_id=${input.connectionId}::uuid
        and ref.reference_type='PROVIDER_MESSAGE' and ref.external_id=any(${input.providerMessageIds}::text[])
        and message.organization_id=ref.organization_id and message.id=ref.message_id
        and message.delivery_state in('QUEUED','SENDING','SENT','DELIVERED','UNKNOWN')
      returning message.id,message.conversation_id`.execute(tx);

    for (const row of result.rows) {
      await sql`update messaging.delivery_intents set
          status='SUCCEEDED',completed_at=coalesce(completed_at,now()),lease_owner=null,lease_expires_at=null,
          last_error_code=null,updated_at=now()
        where organization_id=${input.organizationId} and message_id=${row.id} and status in ('PROCESSING','RECONCILIATION_REQUIRED','RETRY_WAIT','PENDING')`.execute(tx);

      const payload = { conversationId: row.conversation_id, messageId: row.id, state: input.state };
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

async function applyFacebookWatermark(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    recipientId: string;
    state: 'DELIVERED' | 'READ';
    occurredAt: Date;
  },
): Promise<number> {
  return db.transaction().execute(async (tx) => {
    const eligibleStates =
      input.state === 'READ'
        ? sql`('QUEUED','SENDING','SENT','DELIVERED','UNKNOWN')`
        : sql`('QUEUED','SENDING','SENT','UNKNOWN')`;
    const result = await sql<{
      id: string;
      conversation_id: string;
    }>`update messaging.messages message set
        delivery_state=${input.state},
        delivered_at=coalesce(delivered_at,${input.occurredAt}),
        read_at=case when ${input.state}='READ' then coalesce(read_at,${input.occurredAt}) else read_at end,
        failed_at=case when delivery_state='UNKNOWN' then null else failed_at end,
        failure_code=case when delivery_state='UNKNOWN' then null else failure_code end,
        updated_at=now()
      from messaging.conversations conversation
      join messaging.contact_identities identity
        on identity.organization_id=conversation.organization_id and identity.id=conversation.contact_identity_id
      where message.organization_id=${input.organizationId}
        and message.conversation_id=conversation.id
        and conversation.channel_connection_id=${input.connectionId}::uuid
        and identity.external_subject_id=${input.recipientId}
        and message.direction='OUTBOUND'
        and coalesce(message.provider_created_at,message.created_at)<=${input.occurredAt}
        and message.delivery_state in ${eligibleStates}
      returning message.id,message.conversation_id`.execute(tx);

    for (const row of result.rows) {
      await sql`update messaging.delivery_intents set
          status='SUCCEEDED',completed_at=coalesce(completed_at,now()),lease_owner=null,lease_expires_at=null,
          last_error_code=null,updated_at=now()
        where organization_id=${input.organizationId} and message_id=${row.id}
          and status in('PROCESSING','RECONCILIATION_REQUIRED','RETRY_WAIT','PENDING')`.execute(tx);

      const payload = { conversationId: row.conversation_id, messageId: row.id, state: input.state };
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

export async function applyFacebookReadWatermark(
  db: Db,
  input: { organizationId: string; connectionId: string; recipientId: string; occurredAt: Date },
): Promise<number> {
  return applyFacebookWatermark(db, { ...input, state: 'READ' });
}

export async function applyFacebookDeliveryWatermark(
  db: Db,
  input: { organizationId: string; connectionId: string; recipientId: string; occurredAt: Date },
): Promise<number> {
  return applyFacebookWatermark(db, { ...input, state: 'DELIVERED' });
}

export async function applyFacebookHandoverEvent(
  db: Db,
  input: {
    organizationId: string;
    connectionId: string;
    senderId: string;
    eventKind: 'PASS_THREAD_CONTROL' | 'TAKE_THREAD_CONTROL' | 'REQUEST_THREAD_CONTROL';
    newOwnerAppId?: string | null;
    previousOwnerAppId?: string | null;
    requestedOwnerAppId?: string | null;
    metadata?: string | null;
    occurredAt: Date;
  },
): Promise<void> {
  const target = await resolveFacebookConversation(db, {
    organizationId: input.organizationId,
    connectionId: input.connectionId,
    senderId: input.senderId,
    reuseClosed: true,
  });
  await db.transaction().execute(async (tx) => {
    const state = await sql<{ app_id: string }>`
      select app_id from messaging.facebook_connection_state
      where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid`.execute(
      tx,
    );
    const localAppId = state.rows[0]?.app_id ?? null;
    const handover = {
      eventKind: input.eventKind,
      newOwnerAppId: input.newOwnerAppId ?? null,
      previousOwnerAppId: input.previousOwnerAppId ?? null,
      requestedOwnerAppId: input.requestedOwnerAppId ?? null,
      metadata: input.metadata ? input.metadata.slice(0, 500) : null,
      occurredAt: input.occurredAt.toISOString(),
    };
    await sql`update messaging.conversations
      set context=jsonb_set(
            jsonb_set(coalesce(context,'{}'::jsonb),'{facebook}',coalesce(context->'facebook','{}'::jsonb),true),
            '{facebook,handover}',
            ${JSON.stringify(handover)}::jsonb,
            true
          ),
          updated_at=now(),
          version=version+1
      where organization_id=${input.organizationId} and id=${target.conversationId}::uuid`.execute(tx);
    await sql`insert into messaging.conversation_events(
        organization_id,conversation_id,event_type,to_value,reason
      ) values(
        ${input.organizationId},${target.conversationId}::uuid,'FACEBOOK_HANDOVER',
        ${JSON.stringify(handover)}::jsonb,${input.metadata ? input.metadata.slice(0, 500) : null}
      )`.execute(tx);
    // Flag routing conflict only when an external app unexpectedly takes thread control away from us.
    if (
      localAppId &&
      input.eventKind === 'TAKE_THREAD_CONTROL' &&
      input.previousOwnerAppId === localAppId &&
      input.newOwnerAppId &&
      input.newOwnerAppId !== localAppId
    ) {
      await sql`update messaging.facebook_connection_state
        set routing_status='CONFLICT',last_error_code='META_HANDOVER_CONFLICT',
            last_error_at=now(),updated_at=now(),version=version+1
        where organization_id=${input.organizationId} and channel_connection_id=${input.connectionId}::uuid
          and routing_status='OWNER_CONFIRMED'`.execute(tx);
    }
    await appendRealtimeEvent(tx as Db, {
      organizationId: input.organizationId,
      audienceType: 'ORGANIZATION',
      conversationId: target.conversationId,
      eventType: 'messaging.conversation.updated.v1',
      aggregateId: target.conversationId,
      aggregateVersion: 1,
      payload: { conversationId: target.conversationId, handover },
    });
  });
}

export async function loadFacebookConversationActionTarget(
  db: Db,
  input: { organizationId: string; conversationId: string; messageId?: string },
): Promise<{
  connectionId: string;
  recipientId: string;
  providerMessageId: string | null;
}> {
  const result = await sql<{
    channel_connection_id: string;
    external_subject_id: string;
    provider_message_id: string | null;
  }>`select c.channel_connection_id,ci.external_subject_id,
      ${input.messageId ? sql`(select ref.external_id from messaging.message_external_references ref where ref.organization_id=c.organization_id and ref.channel_connection_id=c.channel_connection_id and ref.message_id=${input.messageId}::uuid and ref.reference_type='PROVIDER_MESSAGE' limit 1)` : sql`null::text`} provider_message_id
    from messaging.conversations c
    join messaging.contact_identities ci
      on ci.organization_id=c.organization_id and ci.id=c.contact_identity_id
    where c.organization_id=${input.organizationId}
      and c.id=${input.conversationId}::uuid
      and c.channel_kind='FACEBOOK'
    limit 1`.execute(db);
  const row = result.rows[0];
  if (!row)
    throw new MessagingDomainError(
      'CONVERSATION_NOT_FOUND',
      'Facebook conversation was not found.',
    );
  return {
    connectionId: row.channel_connection_id,
    recipientId: row.external_subject_id,
    providerMessageId: row.provider_message_id,
  };
}

export async function getFacebookReplyEligibility(
  db: Db,
  input: { organizationId: string; conversationId: string; humanAgentEnabled?: boolean },
): Promise<FacebookReplyEligibility> {
  const result = await sql<{
    connection_status: string;
    credential_healthy: boolean;
    granted_scopes: string[];
    page_tasks: string[];
    reply_eligible_until: Date | null;
    last_inbound_at: Date | null;
  }>`select state.status connection_status,state.credential_healthy,state.granted_scopes,state.page_tasks,conversation.reply_eligible_until,conversation.last_inbound_at from messaging.conversations conversation join messaging.facebook_connection_state state on state.organization_id=conversation.organization_id and state.channel_connection_id=conversation.channel_connection_id where conversation.organization_id=${input.organizationId} and conversation.id=${input.conversationId}::uuid and conversation.channel_kind='FACEBOOK'`.execute(
    db,
  );
  const row = result.rows[0];
  if (!row)
    throw new MessagingDomainError(
      'CONVERSATION_NOT_FOUND',
      'Facebook conversation was not found.',
    );
  const messagingPermissionMissing =
    !row.granted_scopes.includes('pages_messaging') || !row.page_tasks.includes('MESSAGING');
  const unavailable =
    !row.credential_healthy ||
    messagingPermissionMissing ||
    !['CONNECTED', 'LIMITED_PERMISSIONS'].includes(row.connection_status);
  const now = Date.now();
  const noMessage = !row.reply_eligible_until;
  const standardOpen = row.reply_eligible_until !== null && row.reply_eligible_until.getTime() > now;
  const humanAgentOpen =
    !standardOpen &&
    Boolean(input.humanAgentEnabled) &&
    row.last_inbound_at !== null &&
    now - row.last_inbound_at.getTime() <= 7 * 24 * 60 * 60_000;
  const windowMode: NonNullable<FacebookReplyEligibility['windowMode']> = standardOpen
    ? 'STANDARD_24H'
    : humanAgentOpen
      ? 'HUMAN_AGENT_7D'
      : 'CLOSED';
  const eligibleUntil = standardOpen
    ? iso(row.reply_eligible_until)
    : humanAgentOpen && row.last_inbound_at
      ? new Date(row.last_inbound_at.getTime() + 7 * 24 * 60 * 60_000).toISOString()
      : iso(row.reply_eligible_until);
  const closed = !standardOpen && !humanAgentOpen;
  const reason = unavailable
    ? row.connection_status === 'NEEDS_REAUTHORIZATION' || messagingPermissionMissing
      ? 'PERMISSION_MISSING'
      : ['WEBHOOK_INCOMPLETE', 'ROUTING_UNVERIFIED', 'AUTHORIZATION_PENDING'].includes(
            row.connection_status,
          )
        ? 'ACTIVATION_INCOMPLETE'
        : 'CONNECTION_UNAVAILABLE'
    : noMessage
      ? 'NO_CUSTOMER_MESSAGE'
      : closed
        ? 'WINDOW_CLOSED'
        : 'ELIGIBLE';
  return {
    allowed: reason === 'ELIGIBLE',
    reason,
    eligibleUntil,
    windowMode,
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

export async function createFacebookSyncJob(
  db: Db,
  input: { organizationId: string; connectionId: string; membershipId: string },
): Promise<FacebookSyncView> {
  const result = await sql<{
    id: string;
  }>`insert into messaging.facebook_sync_jobs(organization_id,channel_connection_id,requested_by_membership_id) select state.organization_id,state.channel_connection_id,${input.membershipId} from messaging.facebook_connection_state state where state.organization_id=${input.organizationId} and state.channel_connection_id=${input.connectionId}::uuid and state.credential_healthy and state.status not in('SUSPENDED','DISCONNECTED','NEEDS_REAUTHORIZATION') on conflict(organization_id,channel_connection_id) where status in('PENDING','PROCESSING','PAUSED') do update set updated_at=now() returning id`.execute(
    db,
  );
  if (!result.rows[0])
    throw new MessagingDomainError(
      'CONNECTION_UNAVAILABLE',
      'Facebook historical synchronization is unavailable for this connection.',
    );
  return getFacebookSyncJob(db, input.organizationId, result.rows[0]!.id);
}
export async function getFacebookSyncJob(
  db: Db,
  organizationId: string,
  id: string,
): Promise<FacebookSyncView> {
  const result = await sql<{
    id: string;
    channel_connection_id: string;
    status: FacebookSyncView['status'];
    imported_conversations: number;
    imported_messages: number;
    duplicate_messages: number;
    attachment_failures: number;
    coverage_status: FacebookSyncView['coverageStatus'];
    error_count: number;
    last_error_code: string | null;
    started_at: Date | null;
    completed_at: Date | null;
    last_successful_at: Date | null;
    updated_at: Date;
  }>`select id,channel_connection_id,status,imported_conversations,imported_messages,duplicate_messages,attachment_failures,coverage_status,error_count,last_error_code,started_at,completed_at,last_successful_at,updated_at from messaging.facebook_sync_jobs where organization_id=${organizationId} and id=${id}::uuid`.execute(
    db,
  );
  const row = result.rows[0];
  if (!row)
    throw new MessagingDomainError(
      'CONVERSATION_NOT_FOUND',
      'Facebook synchronization was not found.',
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

export interface ClaimedFacebookSyncJob {
  readonly id: string;
  readonly organizationId: string;
  readonly connectionId: string;
  readonly cursor: {
    conversationAfter?: string;
    conversationId?: string;
    messageAfter?: string;
    participantId?: string;
    participantName?: string | null;
    pendingConversations?: readonly {
      readonly id: string;
      readonly participantId: string;
      readonly participantName: string | null;
    }[];
    endAfterCurrent?: boolean;
  } | null;
  readonly leaseOwner: string;
}
export async function claimFacebookSyncJob(
  db: Db,
  workerId: string,
): Promise<ClaimedFacebookSyncJob | undefined> {
  const result = await sql<{
    id: string;
    organization_id: string;
    channel_connection_id: string;
    cursor: ClaimedFacebookSyncJob['cursor'] | string | null;
  }>`with candidate as(
      select job.id
      from messaging.facebook_sync_jobs job
      join messaging.facebook_connection_state state
        on state.organization_id=job.organization_id
       and state.channel_connection_id=job.channel_connection_id
      where state.status not in('SUSPENDED','DISCONNECTED','NEEDS_REAUTHORIZATION')
        and (state.rate_limited_until is null or state.rate_limited_until<=now())
        and job.status in('PENDING','PROCESSING')
        and job.available_at<=now()
        and (job.lease_expires_at is null or job.lease_expires_at<=now())
      order by job.created_at,job.id
      for update of job skip locked
      limit 1
    ) update messaging.facebook_sync_jobs job
      set status='PROCESSING',lease_owner=${workerId},lease_expires_at=now()+interval '60 seconds',
          started_at=coalesce(started_at,now()),updated_at=now()
      from candidate where job.id=candidate.id
      returning job.id,job.organization_id,job.channel_connection_id,job.cursor`.execute(
    db,
  );
  const row = result.rows[0];
  if (!row) return undefined;
  const cursor =
    row.cursor === null
      ? null
      : typeof row.cursor === 'string'
        ? (JSON.parse(row.cursor) as ClaimedFacebookSyncJob['cursor'])
        : row.cursor;
  return {
    id: row.id,
    organizationId: row.organization_id,
    connectionId: row.channel_connection_id,
    cursor,
    leaseOwner: workerId,
  };
}
export async function advanceFacebookSyncJob(
  db: Db,
  input: {
    id: string;
    leaseOwner: string;
    cursor: ClaimedFacebookSyncJob['cursor'];
    importedConversations?: number;
    importedMessages?: number;
    duplicateMessages?: number;
    attachmentFailures?: number;
    complete?: boolean;
    errorCode?: string;
  },
): Promise<void> {
  await db.transaction().execute(async (tx) => {
    const updated = await sql<{ organization_id: string; imported_messages: number }>`update messaging.facebook_sync_jobs set status=case when ${input.complete ?? false} then 'COMPLETED' else 'PROCESSING' end,cursor=${input.cursor ? JSON.stringify(input.cursor) : null}::jsonb,imported_conversations=imported_conversations+${input.importedConversations ?? 0},imported_messages=imported_messages+${input.importedMessages ?? 0},duplicate_messages=duplicate_messages+${input.duplicateMessages ?? 0},attachment_failures=attachment_failures+${input.attachmentFailures ?? 0},coverage_status=case when ${input.complete ?? false} then 'PROVIDER_EXHAUSTED' when coverage_status='UNKNOWN' then 'PARTIAL' else coverage_status end,error_count=error_count+${input.errorCode ? 1 : 0},last_error_code=${input.errorCode ?? null},available_at=now()+interval '1 second',lease_owner=null,lease_expires_at=null,completed_at=case when ${input.complete ?? false} then now() else null end,last_successful_at=now(),updated_at=now() where id=${input.id}::uuid and status='PROCESSING' and lease_owner=${input.leaseOwner} returning organization_id,imported_messages`.execute(tx);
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
export async function failFacebookSyncJob(
  db: Db,
  claim: Pick<ClaimedFacebookSyncJob, 'id' | 'leaseOwner'>,
  code: string,
  retry: boolean,
  unavailable = false,
): Promise<void> {
  await sql`update messaging.facebook_sync_jobs
    set status=case when ${retry} and error_count+1<max_errors then 'PROCESSING' else 'FAILED' end,
        coverage_status=case when ${unavailable} then 'UNAVAILABLE' else coverage_status end,
        error_count=error_count+1,
        last_error_code=${code},
        available_at=now()+(least(900,power(2,least(error_count,5))*30)::text||' seconds')::interval,
        lease_owner=null,
        lease_expires_at=null,
        completed_at=case when ${retry} and error_count+1<max_errors then null else now() end,
        updated_at=now()
    where id=${claim.id}::uuid and status='PROCESSING' and lease_owner=${claim.leaseOwner}`.execute(
    db,
  );
}

/** Bounded cleanup per worker tick to avoid long row locks or worker stalls. */
export async function purgeExpiredFacebookResources(db: Db, batchLimit = 500): Promise<number> {
  const limit = Math.min(Math.max(1, Math.trunc(batchLimit)), 2_000);
  const result = await sql<{
    id: string;
  }>`with oauth_target as(
      select id from messaging.facebook_oauth_attempts
      where expires_at<now()-interval '1 day'
      order by expires_at,id
      for update skip locked
      limit ${limit}
    ), oauth as(
      delete from messaging.facebook_oauth_attempts target
      using oauth_target where target.id=oauth_target.id
      returning target.id
    ), events_target as(
      select id from messaging.provider_events
      where expires_at<=now()
      order by expires_at,id
      for update skip locked
      limit ${limit}
    ), events as(
      delete from messaging.provider_events target
      using events_target where target.id=events_target.id
      returning target.id
    ), attachments_target as(
      select attachment.id
      from messaging.message_attachments attachment
      join messaging.messages message
        on message.organization_id=attachment.organization_id and message.id=attachment.message_id
      join messaging.conversations conversation
        on conversation.organization_id=message.organization_id and conversation.id=message.conversation_id
      where conversation.channel_kind in('FACEBOOK','INSTAGRAM')
        and attachment.expires_at<=now()
        and attachment.provider_metadata ? 'sourceUrl'
      order by attachment.expires_at,attachment.id
      for update of attachment skip locked
      limit ${limit}
    ), attachments as(
      update messaging.message_attachments attachment set
        provider_metadata=attachment.provider_metadata-'sourceUrl',
        security_status=case when attachment.security_status='REMOTE_ONLY' then 'PURGED' else attachment.security_status end,
        purged_at=case when attachment.security_status='REMOTE_ONLY' then now() else attachment.purged_at end
      from attachments_target where attachment.id=attachments_target.id
      returning attachment.id
    ) select id::text from oauth union all select id::text from events union all select id::text from attachments`.execute(
    db,
  );
  return result.rows.length;
}

export async function refreshFacebookAttachmentSecurity(db: Db, batchLimit = 200): Promise<number> {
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
      where conversation.channel_kind='FACEBOOK'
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
