import { createHmac } from 'node:crypto';

export interface MetaUsageMetrics {
  readonly callCount: number;
  readonly totalCpuTime: number;
  readonly totalTime: number;
  readonly estimatedTimeToRegainAccessMinutes?: number;
  readonly type?: string;
}

export interface MetaUsageSnapshot {
  readonly app: MetaUsageMetrics | null;
  readonly page: MetaUsageMetrics | null;
  readonly businessUseCase: readonly MetaUsageMetrics[];
  readonly maxUsagePercent: number;
  readonly estimatedTimeToRegainAccessMinutes: number;
}

export interface MetaMessengerConfig {
  readonly appId: string;
  readonly appSecret: string;
  readonly graphApiVersion: string;
  readonly oauthCallbackUrl: string;
  readonly requestTimeoutMs: number;
  readonly onUsage?: (usage: MetaUsageSnapshot) => void | Promise<void>;
}

export interface MetaLongLivedTokenResult {
  readonly accessToken: string;
  readonly expiresInSeconds: number | null;
}

export interface MetaDebugTokenResult {
  readonly isValid: boolean;
  readonly appId: string | null;
  readonly type: string | null;
  readonly userId: string | null;
  readonly expiresAt: string | null;
  readonly dataAccessExpiresAt: string | null;
  readonly issuedAt: string | null;
  readonly scopes: readonly string[];
  readonly granularScopes: readonly {
    readonly scope: string;
    readonly targetIds: readonly string[];
  }[];
}

export function computeAppSecretProof(accessToken: string, appSecret: string): string {
  return createHmac('sha256', appSecret).update(accessToken, 'utf8').digest('hex');
}

function unixTimestampToIso(value: unknown): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  return new Date(value * 1000).toISOString();
}

export interface MetaPageCredential {
  readonly id: string;
  readonly name: string;
  readonly category: string | null;
  readonly accessToken: string;
  readonly tasks: readonly string[];
}

export interface MetaInstagramCredential {
  readonly id: string;
  readonly username: string | null;
  readonly name: string;
  readonly profilePictureUrl: string | null;
  readonly accountType: string | null;
  readonly pageId: string;
  readonly pageName: string;
  readonly pageAccessToken: string;
  readonly pageTasks: readonly string[];
}

export interface MetaConversationPage {
  readonly conversations: readonly {
    id: string;
    participants: readonly { id: string; name: string | null }[];
  }[];
  readonly nextCursor: string | null;
}

export interface MetaMessagePage {
  readonly messages: readonly {
    id: string;
    createdAt: string;
    fromId: string | null;
    text: string | null;
    attachments: readonly {
      id: string | null;
      mimeType: string | null;
      name: string | null;
      size: number | null;
      url?: string | null;
    }[];
  }[];
  readonly nextCursor: string | null;
}

export interface MetaUserProfile {
  readonly id: string;
  readonly firstName: string | null;
  readonly lastName: string | null;
  readonly displayName: string | null;
  readonly profilePicUrl: string | null;
}

export class MetaGraphError extends Error {
  public constructor(
    public readonly category:
      | 'AUTHENTICATION'
      | 'PERMISSION'
      | 'RATE_LIMIT'
      | 'POLICY'
      | 'RECIPIENT'
      | 'VALIDATION'
      | 'TEMPORARY'
      | 'UNKNOWN_OUTCOME'
      | 'PROVIDER',
    public readonly code: string,
    message: string,
    public readonly retryAfter?: string,
    public readonly requestId?: string,
    public readonly meta?: {
      readonly numericCode?: number;
      readonly numericSubcode?: number;
      readonly retryAfterMs?: number;
      readonly usage?: MetaUsageSnapshot;
    },
  ) {
    super(message);
    this.name = 'MetaGraphError';
  }
}

export function isRetryableMetaCategory(category: MetaGraphError['category']): boolean {
  return category === 'RATE_LIMIT' || category === 'TEMPORARY';
}

export function parseRetryAfterMs(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : undefined;
  }
  const timestamp = Date.parse(trimmed);
  if (!Number.isFinite(timestamp)) return undefined;
  return Math.max(0, timestamp - Date.now());
}

function parseUsageMetrics(raw: unknown): MetaUsageMetrics | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const num = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
  const regain =
    typeof obj.estimated_time_to_regain_access === 'number' &&
    Number.isFinite(obj.estimated_time_to_regain_access) &&
    obj.estimated_time_to_regain_access > 0
      ? obj.estimated_time_to_regain_access
      : undefined;
  return {
    callCount: num(obj.call_count),
    totalCpuTime: num(obj.total_cputime),
    totalTime: num(obj.total_time),
    ...(regain !== undefined ? { estimatedTimeToRegainAccessMinutes: regain } : {}),
    ...(typeof obj.type === 'string' ? { type: obj.type } : {}),
  };
}

function safeParseJsonHeader(value: string | null): unknown {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/** Parses Meta `X-App-Usage`, `X-Page-Usage`, and `X-Business-Use-Case-Usage` headers. */
export function parseMetaUsageHeaders(headers: Headers): MetaUsageSnapshot | null {
  const app = parseUsageMetrics(safeParseJsonHeader(headers.get('x-app-usage')));
  const page = parseUsageMetrics(safeParseJsonHeader(headers.get('x-page-usage')));
  const bucRoot = safeParseJsonHeader(headers.get('x-business-use-case-usage'));
  const businessUseCase: MetaUsageMetrics[] = [];
  if (bucRoot && typeof bucRoot === 'object' && !Array.isArray(bucRoot)) {
    for (const entries of Object.values(bucRoot as Record<string, unknown>)) {
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        const parsed = parseUsageMetrics(entry);
        if (parsed) businessUseCase.push(parsed);
      }
    }
  }
  if (!app && !page && businessUseCase.length === 0) return null;
  const all = [...(app ? [app] : []), ...(page ? [page] : []), ...businessUseCase];
  const maxUsagePercent = all.reduce(
    (max, item) => Math.max(max, item.callCount, item.totalCpuTime, item.totalTime),
    0,
  );
  const estimatedTimeToRegainAccessMinutes = all.reduce(
    (max, item) => Math.max(max, item.estimatedTimeToRegainAccessMinutes ?? 0),
    0,
  );
  return {
    app,
    page,
    businessUseCase,
    maxUsagePercent,
    estimatedTimeToRegainAccessMinutes,
  };
}

type Fetcher = typeof fetch;

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new MetaGraphError(
      'PROVIDER',
      'META_RESPONSE_INVALID',
      'Meta returned an invalid response.',
    );
  return value as Record<string, unknown>;
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value)
    throw new MetaGraphError(
      'PROVIDER',
      'META_RESPONSE_INVALID',
      `Meta response omitted ${field}.`,
    );
  return value;
}

function nextPageCursor(response: Record<string, unknown>, previous?: string): string | null {
  const paging = object(response.paging ?? {});
  if (typeof paging.next !== 'string' || !paging.next) return null;
  const cursors = object(paging.cursors ?? {});
  const cursor =
    typeof cursors.after === 'string' && cursors.after
      ? cursors.after
      : URL.parse(paging.next)?.searchParams.get('after');
  if (!cursor || cursor === previous)
    throw new MetaGraphError(
      'PROVIDER',
      'META_PAGINATION_INVALID',
      'Meta returned an invalid next page cursor.',
    );
  return cursor;
}

const RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80001, 80002, 80003, 80004, 80006]);
const POLICY_SUBCODES = new Set([2018278, 1893063]);
const RECIPIENT_SUBCODES = new Set([2018001, 1545041]);

function classifyError(
  payload: unknown,
  status: number,
  retryAfter?: string,
  usage?: MetaUsageSnapshot,
): MetaGraphError {
  const retryAfterMs =
    parseRetryAfterMs(retryAfter) ??
    (usage && usage.estimatedTimeToRegainAccessMinutes > 0
      ? usage.estimatedTimeToRegainAccessMinutes * 60_000
      : undefined);
  const normalizedRetryAfter =
    retryAfterMs !== undefined ? new Date(Date.now() + retryAfterMs).toISOString() : undefined;
  const root = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
  const rawError = (root as Record<string, unknown>).error;
  if (!rawError || typeof rawError !== 'object' || Array.isArray(rawError))
    return new MetaGraphError(
      status === 429 ? 'RATE_LIMIT' : status >= 500 ? 'TEMPORARY' : 'PROVIDER',
      `META_HTTP_${status}`,
      'Meta request failed.',
      normalizedRetryAfter,
      undefined,
      { ...(retryAfterMs !== undefined ? { retryAfterMs } : {}), ...(usage ? { usage } : {}) },
    );
  const error = rawError as Record<string, unknown>;
  const code = typeof error.code === 'number' ? error.code : 0;
  const subcode = typeof error.error_subcode === 'number' ? error.error_subcode : 0;
  const safeCode = `META_${code}${subcode ? `_${subcode}` : ''}`;
  const requestId = typeof error.fbtrace_id === 'string' ? error.fbtrace_id : undefined;
  const message =
    typeof error.message === 'string' ? error.message.slice(0, 300) : 'Meta request failed.';
  // Subcode checks MUST precede generic top-level codes (e.g., code 10 with
  // subcode 2018278 is a 24h messaging window violation, NOT a revoked token).
  const category: MetaGraphError['category'] = POLICY_SUBCODES.has(subcode)
    ? 'POLICY'
    : code === 190
      ? 'AUTHENTICATION'
      : RATE_LIMIT_CODES.has(code) || status === 429
        ? 'RATE_LIMIT'
        : code === 551 || RECIPIENT_SUBCODES.has(subcode)
          ? 'RECIPIENT'
          : subcode === 2018109 || code === 100
            ? 'VALIDATION'
            : code === 1 || code === 2 || status >= 500
              ? 'TEMPORARY'
              : code === 10 || code === 200
                ? 'PERMISSION'
                : 'PROVIDER';
  return new MetaGraphError(category, safeCode, message, normalizedRetryAfter, requestId, {
    ...(code ? { numericCode: code } : {}),
    ...(subcode ? { numericSubcode: subcode } : {}),
    ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
    ...(usage ? { usage } : {}),
  });
}

export interface MetaQuickReply {
  readonly title: string;
  readonly payload: string;
}

export type MetaTemplateButton =
  | { readonly type: 'web_url'; readonly url: string; readonly title: string }
  | { readonly type: 'postback'; readonly title: string; readonly payload: string };

export interface MetaGenericTemplateElement {
  readonly title: string;
  readonly subtitle?: string | null;
  readonly imageUrl?: string | null;
  readonly defaultActionUrl?: string | null;
  readonly buttons?: readonly MetaTemplateButton[];
}

export interface MetaUtilityTemplateComponent {
  readonly type: 'header' | 'body' | 'button';
  readonly parameters: readonly {
    readonly type: 'text';
    readonly text: string;
  }[];
  readonly subType?: 'url' | 'quick_reply';
  readonly index?: number;
}

export interface MetaSendOptions {
  readonly messagingType?: 'RESPONSE' | 'MESSAGE_TAG';
  readonly tag?: 'HUMAN_AGENT';
  readonly replyToMid?: string;
  readonly quickReplies?: readonly MetaQuickReply[];
}

export interface MetaMessengerProfilePayload {
  readonly getStarted?: { readonly payload: string };
  readonly iceBreakers?: readonly { readonly question: string; readonly payload: string }[];
  readonly persistentMenu?: readonly {
    readonly locale: string;
    readonly composerInputDisabled?: boolean;
    readonly callToActions: readonly Record<string, unknown>[];
  }[];
}

/** Slices a string cleanly by Unicode code points so emojis/surrogate pairs are never split. */
function truncateCodePoints(value: string, maxCodePoints: number): string {
  if (maxCodePoints <= 0) return '';
  let result = '';
  let count = 0;
  for (const char of value) {
    if (count >= maxCodePoints) break;
    result += char;
    count += 1;
  }
  return result;
}

function buildSendEnvelope(
  recipientId: string,
  message: Record<string, unknown>,
  options?: MetaSendOptions,
): Record<string, unknown> {
  const messagingType = options?.tag ? 'MESSAGE_TAG' : (options?.messagingType ?? 'RESPONSE');
  const nextMessage: Record<string, unknown> = { ...message };
  if (options?.quickReplies?.length) {
    nextMessage.quick_replies = options.quickReplies.slice(0, 13).map((item) => ({
      content_type: 'text',
      title: truncateCodePoints(item.title.trim(), 20),
      payload: item.payload.slice(0, 1000),
    }));
  }
  return {
    recipient: { id: recipientId },
    messaging_type: messagingType,
    ...(options?.tag ? { tag: options.tag } : {}),
    ...(options?.replyToMid ? { reply_to: { mid: options.replyToMid } } : {}),
    message: nextMessage,
  };
}

export class MetaMessengerClient {
  public constructor(
    private readonly config: MetaMessengerConfig,
    private readonly fetcher: Fetcher = fetch,
  ) {}

  public authorizationUrl(state: string, scopes: readonly string[]): string {
    const url = new URL(`https://www.facebook.com/${this.config.graphApiVersion}/dialog/oauth`);
    url.searchParams.set('client_id', this.config.appId);
    url.searchParams.set('redirect_uri', this.config.oauthCallbackUrl);
    url.searchParams.set('state', state);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', scopes.join(','));
    return url.toString();
  }

  public async exchangeCode(code: string): Promise<string> {
    const url = this.url('/oauth/access_token');
    const body = new URLSearchParams({
      client_id: this.config.appId,
      client_secret: this.config.appSecret,
      redirect_uri: this.config.oauthCallbackUrl,
      code,
    });
    return requiredText(
      object(
        await this.request(url, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body,
        }),
      ).access_token,
      'access_token',
    );
  }

  /**
   * Exchanges a short-lived user token for a long-lived user token (~60 days).
   * Querying `/me/accounts` with this long-lived user token yields non-expiring
   * Page access tokens (until password/role/permission revocation).
   */
  public async exchangeForLongLivedUserToken(
    shortLivedUserToken: string,
  ): Promise<MetaLongLivedTokenResult> {
    const url = this.url('/oauth/access_token');
    url.searchParams.set('grant_type', 'fb_exchange_token');
    url.searchParams.set('client_id', this.config.appId);
    url.searchParams.set('client_secret', this.config.appSecret);
    url.searchParams.set('fb_exchange_token', shortLivedUserToken);
    const response = object(await this.request(url, { method: 'GET' }));
    return {
      accessToken: requiredText(response.access_token, 'access_token'),
      expiresInSeconds:
        typeof response.expires_in === 'number' && Number.isFinite(response.expires_in)
          ? response.expires_in
          : null,
    };
  }

  /**
   * Inspects token validity, expiry, data-access window, scopes, and app-scoped
   * user identity via Meta's `/debug_token` endpoint using the app access token.
   */
  public async debugToken(inputToken: string): Promise<MetaDebugTokenResult> {
    const appAccessToken = `${this.config.appId}|${this.config.appSecret}`;
    const url = this.url('/debug_token');
    url.searchParams.set('input_token', inputToken);
    url.searchParams.set('access_token', appAccessToken);
    url.searchParams.set(
      'appsecret_proof',
      computeAppSecretProof(appAccessToken, this.config.appSecret),
    );
    const response = object(await this.request(url, { method: 'GET' }));
    const data = object(response.data ?? {});
    const granularScopes = Array.isArray(data.granular_scopes)
      ? data.granular_scopes.flatMap((entry) => {
          const item = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : null;
          if (!item || typeof item.scope !== 'string') return [];
          return [
            {
              scope: item.scope,
              targetIds: Array.isArray(item.target_ids)
                ? item.target_ids.filter((id): id is string => typeof id === 'string')
                : [],
            },
          ];
        })
      : [];
    return {
      isValid: data.is_valid === true,
      appId: typeof data.app_id === 'string' ? data.app_id : null,
      type: typeof data.type === 'string' ? data.type : null,
      userId: typeof data.user_id === 'string' ? data.user_id : null,
      expiresAt: unixTimestampToIso(data.expires_at),
      dataAccessExpiresAt: unixTimestampToIso(data.data_access_expires_at),
      issuedAt: unixTimestampToIso(data.issued_at),
      scopes: Array.isArray(data.scopes)
        ? data.scopes.filter((scope): scope is string => typeof scope === 'string')
        : [],
      granularScopes,
    };
  }

  public async listPages(userToken: string): Promise<readonly MetaPageCredential[]> {
    const url = this.url('/me/accounts');
    url.searchParams.set('fields', 'id,name,category,access_token,tasks');
    url.searchParams.set('limit', '100');
    const response = object(await this.request(url, { headers: this.auth(userToken) }));
    if (!Array.isArray(response.data))
      throw new MetaGraphError(
        'PROVIDER',
        'META_RESPONSE_INVALID',
        'Meta response omitted Page data.',
      );
    return response.data.map((item) => {
      const page = object(item);
      return {
        id: requiredText(page.id, 'page.id'),
        name: requiredText(page.name, 'page.name'),
        category: typeof page.category === 'string' ? page.category : null,
        accessToken: requiredText(page.access_token, 'page.access_token'),
        tasks: Array.isArray(page.tasks)
          ? page.tasks.filter((task): task is string => typeof task === 'string')
          : [],
      };
    });
  }

  /** Discover only Instagram professional accounts proven by the authorized Page response. */
  public async listInstagramAccounts(
    userToken: string,
  ): Promise<readonly MetaInstagramCredential[]> {
    const url = this.url('/me/accounts');
    url.searchParams.set(
      'fields',
      'id,name,access_token,tasks,instagram_business_account{id,username,name,profile_picture_url,account_type}',
    );
    url.searchParams.set('limit', '100');
    const response = object(await this.request(url, { headers: this.auth(userToken) }));
    if (!Array.isArray(response.data))
      throw new MetaGraphError(
        'PROVIDER',
        'META_RESPONSE_INVALID',
        'Meta response omitted Page data.',
      );
    return response.data.flatMap((item) => {
      const page = object(item);
      if (!page.instagram_business_account) return [];
      const account = object(page.instagram_business_account);
      return [
        {
          id: requiredText(account.id, 'instagram_business_account.id'),
          username: typeof account.username === 'string' ? account.username : null,
          name:
            typeof account.name === 'string' && account.name
              ? account.name
              : typeof account.username === 'string' && account.username
                ? account.username
                : 'Instagram professional account',
          profilePictureUrl:
            typeof account.profile_picture_url === 'string' ? account.profile_picture_url : null,
          accountType: typeof account.account_type === 'string' ? account.account_type : null,
          pageId: requiredText(page.id, 'page.id'),
          pageName: requiredText(page.name, 'page.name'),
          pageAccessToken: requiredText(page.access_token, 'page.access_token'),
          pageTasks: Array.isArray(page.tasks)
            ? page.tasks.filter((task): task is string => typeof task === 'string')
            : [],
        },
      ];
    });
  }

  public async inspectPermissions(userToken: string): Promise<readonly string[]> {
    const url = this.url('/me/permissions');
    const response = object(await this.request(url, { headers: this.auth(userToken) }));
    return Array.isArray(response.data)
      ? response.data.flatMap((item) => {
          const permission = object(item);
          return permission.status === 'granted' && typeof permission.permission === 'string'
            ? [permission.permission]
            : [];
        })
      : [];
  }

  public async subscribePage(
    pageId: string,
    pageToken: string,
    fields: readonly string[],
  ): Promise<void> {
    const url = this.url(`/${encodeURIComponent(pageId)}/subscribed_apps`);
    url.searchParams.set('subscribed_fields', fields.join(','));
    await this.request(url, { method: 'POST', headers: this.auth(pageToken) });
  }

  public async unsubscribePage(pageId: string, pageToken: string): Promise<void> {
    await this.request(this.url(`/${encodeURIComponent(pageId)}/subscribed_apps`), {
      method: 'DELETE',
      headers: this.auth(pageToken),
    });
  }

  public async inspectPageSubscription(
    pageId: string,
    pageToken: string,
  ): Promise<{ subscribed: boolean; fields: readonly string[] }> {
    const url = this.url(`/${encodeURIComponent(pageId)}/subscribed_apps`);
    const response = object(await this.request(url, { headers: this.auth(pageToken) }));
    if (!Array.isArray(response.data))
      throw new MetaGraphError(
        'PROVIDER',
        'META_RESPONSE_INVALID',
        'Meta response omitted subscription data.',
      );
    const ownSubscription = response.data
      .map((item) => object(item))
      .find((item) => item.id === this.config.appId);
    return {
      subscribed: Boolean(ownSubscription),
      fields: Array.isArray(ownSubscription?.subscribed_fields)
        ? ownSubscription.subscribed_fields.filter(
            (field): field is string => typeof field === 'string',
          )
        : [],
    };
  }

  public async verifyPage(
    pageId: string,
    pageToken: string,
  ): Promise<{ id: string; name: string }> {
    const url = this.url(`/${encodeURIComponent(pageId)}`);
    url.searchParams.set('fields', 'id,name');
    const response = object(await this.request(url, { headers: this.auth(pageToken) }));
    return { id: requiredText(response.id, 'id'), name: requiredText(response.name, 'name') };
  }

  public async verifyInstagramAccount(
    instagramAccountId: string,
    pageToken: string,
  ): Promise<{
    id: string;
    username: string | null;
    name: string | null;
    accountType: string | null;
  }> {
    const url = this.url(`/${encodeURIComponent(instagramAccountId)}`);
    url.searchParams.set('fields', 'id,username,name,account_type');
    const response = object(await this.request(url, { headers: this.auth(pageToken) }));
    return {
      id: requiredText(response.id, 'id'),
      username: typeof response.username === 'string' ? response.username : null,
      name: typeof response.name === 'string' ? response.name : null,
      accountType: typeof response.account_type === 'string' ? response.account_type : null,
    };
  }

  public async subscribeInstagramAccount(
    instagramAccountId: string,
    pageToken: string,
    fields: readonly string[],
  ): Promise<void> {
    const url = this.url(`/${encodeURIComponent(instagramAccountId)}/subscribed_apps`);
    url.searchParams.set('subscribed_fields', fields.join(','));
    await this.request(url, { method: 'POST', headers: this.auth(pageToken) });
  }

  public async unsubscribeInstagramAccount(
    instagramAccountId: string,
    pageToken: string,
  ): Promise<void> {
    await this.request(this.url(`/${encodeURIComponent(instagramAccountId)}/subscribed_apps`), {
      method: 'DELETE',
      headers: this.auth(pageToken),
    });
  }

  public async inspectInstagramSubscription(
    instagramAccountId: string,
    pageToken: string,
  ): Promise<{ subscribed: boolean; fields: readonly string[] }> {
    const response = object(
      await this.request(this.url(`/${encodeURIComponent(instagramAccountId)}/subscribed_apps`), {
        headers: this.auth(pageToken),
      }),
    );
    const data = Array.isArray(response.data) ? response.data.map(object) : [];
    const ownSubscription = data.find((item) => item.id === this.config.appId);
    return {
      subscribed: Boolean(ownSubscription),
      fields: Array.isArray(ownSubscription?.subscribed_fields)
        ? ownSubscription.subscribed_fields.filter(
            (field): field is string => typeof field === 'string',
          )
        : [],
    };
  }

  public async listInstagramConversations(
    instagramAccountId: string,
    pageToken: string,
    after?: string,
  ): Promise<MetaConversationPage> {
    const url = this.url(`/${encodeURIComponent(instagramAccountId)}/conversations`);
    url.searchParams.set('platform', 'instagram');
    url.searchParams.set('fields', 'id,participants');
    // One conversation per durable checkpoint prevents a crash from skipping
    // the remainder of a provider page after partially importing messages.
    url.searchParams.set('limit', '1');
    if (after) url.searchParams.set('after', after);
    const response = object(await this.request(url, { headers: this.auth(pageToken) }));
    const data = Array.isArray(response.data) ? response.data : [];
    return {
      conversations: data.map((item) => {
        const conversation = object(item);
        const participants = object(conversation.participants ?? {});
        return {
          id: requiredText(conversation.id, 'conversation.id'),
          participants: Array.isArray(participants.data)
            ? participants.data.map((participant) => {
                const value = object(participant);
                return {
                  id: requiredText(value.id, 'participant.id'),
                  name: typeof value.name === 'string' ? value.name : null,
                };
              })
            : [],
        };
      }),
      nextCursor: nextPageCursor(response, after),
    };
  }

  public async listConversations(
    pageId: string,
    pageToken: string,
    after?: string,
    limit = 10,
  ): Promise<MetaConversationPage> {
    const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 25);
    const url = this.url(`/${encodeURIComponent(pageId)}/conversations`);
    url.searchParams.set('platform', 'messenger');
    url.searchParams.set('fields', 'id,participants');
    url.searchParams.set('limit', String(safeLimit));
    if (after) url.searchParams.set('after', after);
    const response = object(await this.request(url, { headers: this.auth(pageToken) }));
    const data = Array.isArray(response.data) ? response.data : [];
    return {
      conversations: data.map((item) => {
        const conversation = object(item);
        const participantsContainer = object(conversation.participants ?? {});
        const participants = Array.isArray(participantsContainer.data)
          ? participantsContainer.data
          : [];
        return {
          id: requiredText(conversation.id, 'conversation.id'),
          participants: participants.map((participant) => {
            const value = object(participant);
            return {
              id: requiredText(value.id, 'participant.id'),
              name: typeof value.name === 'string' ? value.name : null,
            };
          }),
        };
      }),
      nextCursor: nextPageCursor(response, after),
    };
  }

  /**
   * Fetches basic Messenger profile fields for a PSID. Returns `null` cleanly
   * when Meta omits a profile (e.g. phone-number-only accounts error `2018218`,
   * unavailable user `2018001`/`551`, or missing Business Asset User Profile Access).
   */
  public async getUserProfile(
    psid: string,
    pageToken: string,
  ): Promise<MetaUserProfile | null> {
    const url = this.url(`/${encodeURIComponent(psid)}`);
    url.searchParams.set('fields', 'first_name,last_name,profile_pic');
    try {
      const response = object(await this.request(url, { headers: this.auth(pageToken) }));
      const firstName =
        typeof response.first_name === 'string' && response.first_name.trim()
          ? response.first_name.trim()
          : null;
      const lastName =
        typeof response.last_name === 'string' && response.last_name.trim()
          ? response.last_name.trim()
          : null;
      const fullName = [firstName, lastName].filter(Boolean).join(' ') || null;
      const profilePicUrl =
        typeof response.profile_pic === 'string' && response.profile_pic.startsWith('https://')
          ? response.profile_pic
          : null;
      return {
        id: typeof response.id === 'string' ? response.id : psid,
        firstName,
        lastName,
        displayName: fullName,
        profilePicUrl,
      };
    } catch (error) {
      if (
        error instanceof MetaGraphError &&
        (error.meta?.numericSubcode === 2018218 ||
          error.category === 'RECIPIENT' ||
          error.category === 'PERMISSION')
      ) {
        return null;
      }
      throw error;
    }
  }

  public async listConversationMessages(
    conversationId: string,
    pageToken: string,
    after?: string,
  ): Promise<MetaMessagePage> {
    const url = this.url(`/${encodeURIComponent(conversationId)}/messages`);
    url.searchParams.set(
      'fields',
      'id,created_time,from,message,attachments{id,mime_type,name,size,image_data,file_url,video_data}',
    );
    url.searchParams.set('limit', '50');
    if (after) url.searchParams.set('after', after);
    const response = object(await this.request(url, { headers: this.auth(pageToken) }));
    const data = Array.isArray(response.data) ? response.data : [];
    return {
      messages: data.map((item) => {
        const message = object(item);
        const from = object(message.from ?? {});
        const attachmentContainer = object(message.attachments ?? {});
        const attachments = Array.isArray(attachmentContainer.data) ? attachmentContainer.data : [];
        return {
          id: requiredText(message.id, 'message.id'),
          createdAt: requiredText(message.created_time, 'message.created_time'),
          fromId: typeof from.id === 'string' ? from.id : null,
          text: typeof message.message === 'string' && message.message ? message.message : null,
          attachments: attachments.map((item) => {
            const attachment = object(item);
            const imageData =
              attachment.image_data && typeof attachment.image_data === 'object'
                ? (attachment.image_data as Record<string, unknown>)
                : undefined;
            const videoData =
              attachment.video_data && typeof attachment.video_data === 'object'
                ? (attachment.video_data as Record<string, unknown>)
                : undefined;
            const sourceUrl =
              typeof attachment.file_url === 'string'
                ? attachment.file_url
                : typeof imageData?.url === 'string'
                  ? imageData.url
                  : typeof videoData?.url === 'string'
                    ? videoData.url
                    : null;
            return {
              id: typeof attachment.id === 'string' ? attachment.id : null,
              mimeType: typeof attachment.mime_type === 'string' ? attachment.mime_type : null,
              name: typeof attachment.name === 'string' ? attachment.name : null,
              size: typeof attachment.size === 'number' ? attachment.size : null,
              ...(sourceUrl ? { url: sourceUrl } : {}),
            };
          }),
        };
      }),
      nextCursor: nextPageCursor(response, after),
    };
  }

  public async sendText(
    pageId: string,
    recipientId: string,
    message: string,
    pageToken: string,
    options?: MetaSendOptions,
  ) {
    return this.send(
      pageId,
      pageToken,
      buildSendEnvelope(recipientId, { text: truncateCodePoints(message, 2_000) }, options),
    );
  }

  /**
   * Sends a Messenger Generic Template carousel (e.g. product cards with
   * image, price/stock subtitle, "View Product" URL, and "Order via Chat" postback).
   */
  public async sendGenericTemplate(
    pageId: string,
    recipientId: string,
    elements: readonly MetaGenericTemplateElement[],
    pageToken: string,
    options?: MetaSendOptions,
  ) {
    const safeElements = elements.slice(0, 10).map((element) => {
      const safeImage =
        element.imageUrl && element.imageUrl.startsWith('https://') ? element.imageUrl : undefined;
      const safeDefaultUrl =
        element.defaultActionUrl && element.defaultActionUrl.startsWith('https://')
          ? element.defaultActionUrl
          : undefined;
      const safeButtons = (element.buttons ?? [])
        .filter((button) => button.type === 'postback' || button.url.startsWith('https://'))
        .slice(0, 3)
        .map((button) =>
          button.type === 'web_url'
            ? { type: 'web_url', url: button.url, title: truncateCodePoints(button.title.trim(), 20) }
            : {
                type: 'postback',
                title: truncateCodePoints(button.title.trim(), 20),
                payload: button.payload.slice(0, 1000),
              },
        );
      return {
        title: truncateCodePoints(element.title.trim(), 80),
        ...(element.subtitle ? { subtitle: truncateCodePoints(element.subtitle.trim(), 80) } : {}),
        ...(safeImage ? { image_url: safeImage } : {}),
        ...(safeDefaultUrl
          ? { default_action: { type: 'web_url', url: safeDefaultUrl } }
          : {}),
        ...(safeButtons.length ? { buttons: safeButtons } : {}),
      };
    });
    if (!safeElements.length) {
      throw new MetaGraphError(
        'VALIDATION',
        'META_TEMPLATE_EMPTY',
        'Generic template requires at least one element.',
      );
    }
    return this.send(
      pageId,
      pageToken,
      buildSendEnvelope(
        recipientId,
        {
          attachment: {
            type: 'template',
            payload: { template_type: 'generic', elements: safeElements },
          },
        },
        options,
      ),
    );
  }

  /**
   * Sends a pre-approved Meta Utility Message Template (`pages_utility_messaging`)
   * for transactional post-purchase/shipping updates outside the 24h window.
   * Per Meta's Messenger Platform spec, `template` is a top-level field (not
   * nested under `message.attachment`).
   */
  public async sendUtilityTemplate(
    pageId: string,
    recipientId: string,
    templateName: string,
    languageCode: string,
    components: readonly MetaUtilityTemplateComponent[],
    pageToken: string,
  ) {
    return this.send(pageId, pageToken, {
      recipient: { id: recipientId },
      messaging_type: 'UTILITY',
      template: {
        name: templateName,
        language: { code: languageCode },
        components: components.map((component) => ({
          type: component.type,
          ...(component.subType ? { sub_type: component.subType } : {}),
          ...(component.index !== undefined ? { index: String(component.index) } : {}),
          parameters: component.parameters,
        })),
      },
    });
  }

  public async sendSenderAction(
    pageId: string,
    recipientId: string,
    action: 'mark_seen' | 'typing_on' | 'typing_off',
    pageToken: string,
  ): Promise<void> {
    await this.request(this.url(`/${encodeURIComponent(pageId)}/messages`), {
      method: 'POST',
      headers: { ...this.auth(pageToken), 'content-type': 'application/json' },
      body: JSON.stringify({ recipient: { id: recipientId }, sender_action: action }),
    });
  }

  public async sendMessageReaction(
    pageId: string,
    recipientId: string,
    targetMessageId: string,
    action: 'react' | 'unreact',
    pageToken: string,
    reaction?: string,
  ): Promise<void> {
    await this.request(this.url(`/${encodeURIComponent(pageId)}/messages`), {
      method: 'POST',
      headers: { ...this.auth(pageToken), 'content-type': 'application/json' },
      body: JSON.stringify({
        recipient: { id: recipientId },
        sender_action: action,
        payload: {
          message_id: targetMessageId,
          ...(action === 'react' && reaction ? { reaction } : {}),
        },
      }),
    });
  }

  public async setMessengerProfile(
    pageId: string,
    profile: MetaMessengerProfilePayload,
    pageToken: string,
  ): Promise<void> {
    const body: Record<string, unknown> = {};
    if (profile.getStarted) body.get_started = profile.getStarted;
    if (profile.iceBreakers) body.ice_breakers = profile.iceBreakers.slice(0, 4);
    if (profile.persistentMenu) body.persistent_menu = profile.persistentMenu;
    await this.request(this.url(`/${encodeURIComponent(pageId)}/messenger_profile`), {
      method: 'POST',
      headers: { ...this.auth(pageToken), 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  public async getMessengerProfile(
    pageId: string,
    pageToken: string,
    fields: readonly string[] = ['get_started', 'ice_breakers', 'persistent_menu'],
  ): Promise<Record<string, unknown>> {
    const url = this.url(`/${encodeURIComponent(pageId)}/messenger_profile`);
    url.searchParams.set('fields', fields.join(','));
    return object(await this.request(url, { headers: this.auth(pageToken) }));
  }

  public async sendInstagramText(
    instagramAccountId: string,
    recipientId: string,
    message: string,
    pageToken: string,
  ) {
    return this.send(instagramAccountId, pageToken, {
      recipient: { id: recipientId },
      message: { text: message },
    });
  }

  public async sendInstagramImage(
    instagramAccountId: string,
    recipientId: string,
    imageUrl: string,
    pageToken: string,
  ) {
    return this.send(instagramAccountId, pageToken, {
      recipient: { id: recipientId },
      message: { attachment: { type: 'image', payload: { url: imageUrl } } },
    });
  }

  public async sendAttachment(
    pageId: string,
    recipientId: string,
    attachmentId: string,
    pageToken: string,
    type: 'image' | 'video' | 'audio' | 'file' = 'image',
    options?: MetaSendOptions,
  ) {
    return this.send(
      pageId,
      pageToken,
      buildSendEnvelope(
        recipientId,
        { attachment: { type, payload: { attachment_id: attachmentId } } },
        options,
      ),
    );
  }

  public async uploadAttachment(
    pageId: string,
    content: Buffer,
    mimeType: string,
    type: 'image' | 'video' | 'audio' | 'file',
    fileName: string,
    pageToken: string,
  ): Promise<string> {
    const form = new FormData();
    form.set(
      'message',
      JSON.stringify({ attachment: { type, payload: { is_reusable: true } } }),
    );
    form.set('filedata', new Blob([content], { type: mimeType }), fileName || type);
    const response = object(
      await this.request(this.url(`/${encodeURIComponent(pageId)}/message_attachments`), {
        method: 'POST',
        headers: this.auth(pageToken),
        body: form,
      }),
    );
    return requiredText(response.attachment_id, 'attachment_id');
  }

  public async uploadImage(
    pageId: string,
    content: Buffer,
    mimeType: string,
    pageToken: string,
  ): Promise<string> {
    const ext =
      mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
    return this.uploadAttachment(pageId, content, mimeType, 'image', `image.${ext}`, pageToken);
  }

  private async send(pageId: string, pageToken: string, body: unknown) {
    const response = object(
      await this.request(this.url(`/${encodeURIComponent(pageId)}/messages`), {
        method: 'POST',
        headers: { ...this.auth(pageToken), 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );
    return {
      recipientId: requiredText(response.recipient_id, 'recipient_id'),
      messageId: requiredText(response.message_id, 'message_id'),
    };
  }

  private url(path: string): URL {
    return new URL(`https://graph.facebook.com/${this.config.graphApiVersion}${path}`);
  }
  private auth(token: string): Record<string, string> {
    return { authorization: `Bearer ${token}` };
  }

  private async request(url: URL, init: RequestInit): Promise<unknown> {
    const requestUrl = new URL(url.toString());
    if (!requestUrl.searchParams.has('appsecret_proof') && init.headers) {
      const headers = new Headers(init.headers);
      const authorization = headers.get('authorization');
      if (authorization?.startsWith('Bearer ')) {
        const token = authorization.slice(7).trim();
        if (token) {
          requestUrl.searchParams.set(
            'appsecret_proof',
            computeAppSecretProof(token, this.config.appSecret),
          );
        }
      }
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.requestTimeoutMs);
    let response: Response;
    try {
      response = await this.fetcher(requestUrl, { ...init, signal: controller.signal });
    } catch (error) {
      throw new MetaGraphError(
        'UNKNOWN_OUTCOME',
        error instanceof DOMException && error.name === 'AbortError'
          ? 'META_TIMEOUT'
          : 'META_NETWORK_ERROR',
        'Meta request outcome is unknown.',
      );
    } finally {
      clearTimeout(timeout);
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      payload = {};
    }
    const usage = parseMetaUsageHeaders(response.headers) ?? undefined;
    if (usage && this.config.onUsage) {
      try {
        await this.config.onUsage(usage);
      } catch {
        // Usage telemetry must never turn an accepted provider call into an unknown outcome.
      }
    }
    if (!response.ok)
      throw classifyError(
        payload,
        response.status,
        response.headers.get('retry-after') ?? undefined,
        usage,
      );
    return payload;
  }
}
