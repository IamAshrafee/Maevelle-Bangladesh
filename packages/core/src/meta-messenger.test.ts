import { describe, expect, it, vi } from 'vitest';

import {
  computeAppSecretProof,
  isRetryableMetaCategory,
  MetaMessengerClient,
  parseMetaUsageHeaders,
  parseRetryAfterMs,
} from './meta-messenger.js';

const config = {
  appId: 'app-1',
  appSecret: 'secret-secret-secret',
  graphApiVersion: 'v26.0',
  oauthCallbackUrl: 'https://admin.example.test/integrations/messaging/facebook/oauth/callback',
  requestTimeoutMs: 1_000,
};

describe('MetaMessengerClient', () => {
  it.each(['listConversations', 'listInstagramConversations', 'listConversationMessages'] as const)(
    '%s follows empty pages and stops at the final page',
    async (method) => {
      const fetcher = vi
        .fn<typeof fetch>()
        .mockImplementationOnce(async () =>
          Response.json({
            data: [],
            paging: { next: 'https://graph.facebook.com/next?after=next-page' },
          }),
        )
        .mockImplementationOnce(async (url) => {
          expect(new URL(String(url)).searchParams.get('after')).toBe('next-page');
          return Response.json({ data: [], paging: { cursors: { after: 'unused' } } });
        });
      const client = new MetaMessengerClient(config, fetcher);
      const first = await client[method]('account', 'token');
      expect(first.nextCursor).toBe('next-page');
      await expect(client[method]('account', 'token', first.nextCursor!)).resolves.toMatchObject({
        nextCursor: null,
      });
    },
  );

  it('builds versioned OAuth URLs without exposing the app secret', () => {
    const url = new URL(
      new MetaMessengerClient(config).authorizationUrl('state-token', ['pages_messaging']),
    );
    expect(url.pathname).toBe('/v26.0/dialog/oauth');
    expect(url.searchParams.get('state')).toBe('state-token');
    expect(url.searchParams.get('scope')).toBe('pages_messaging');
    expect(url.toString()).not.toContain(config.appSecret);
  });

  it('attaches appsecret_proof to bearer-authenticated Graph API calls', async () => {
    const expectedProof = computeAppSecretProof('page-token', config.appSecret);
    const fetcher = vi.fn(async (url: string | URL | Request) => {
      const parsed = new URL(String(url));
      expect(parsed.searchParams.get('appsecret_proof')).toBe(expectedProof);
      return Response.json({ id: 'page-1', name: 'Maevelle' });
    }) as typeof fetch;

    await expect(
      new MetaMessengerClient(config, fetcher).verifyPage('page-1', 'page-token'),
    ).resolves.toEqual({ id: 'page-1', name: 'Maevelle' });
  });

  it('exchanges a short-lived user token for a long-lived user token', async () => {
    const fetcher = vi.fn(async (url: string | URL | Request) => {
      const parsed = new URL(String(url));
      expect(parsed.pathname).toBe('/v26.0/oauth/access_token');
      expect(parsed.searchParams.get('grant_type')).toBe('fb_exchange_token');
      expect(parsed.searchParams.get('client_id')).toBe(config.appId);
      expect(parsed.searchParams.get('client_secret')).toBe(config.appSecret);
      expect(parsed.searchParams.get('fb_exchange_token')).toBe('short-token');
      return Response.json({ access_token: 'long-token', expires_in: 5184000 });
    }) as typeof fetch;

    await expect(
      new MetaMessengerClient(config, fetcher).exchangeForLongLivedUserToken('short-token'),
    ).resolves.toEqual({ accessToken: 'long-token', expiresInSeconds: 5184000 });
  });

  it('inspects token metadata via debug_token and maps expires_at 0 to null', async () => {
    const appAccessToken = `${config.appId}|${config.appSecret}`;
    const expectedProof = computeAppSecretProof(appAccessToken, config.appSecret);
    const fetcher = vi.fn(async (url: string | URL | Request) => {
      const parsed = new URL(String(url));
      expect(parsed.pathname).toBe('/v26.0/debug_token');
      expect(parsed.searchParams.get('input_token')).toBe('page-token');
      expect(parsed.searchParams.get('access_token')).toBe(appAccessToken);
      expect(parsed.searchParams.get('appsecret_proof')).toBe(expectedProof);
      return Response.json({
        data: {
          app_id: config.appId,
          type: 'PAGE',
          user_id: 'asid-123',
          is_valid: true,
          expires_at: 0,
          data_access_expires_at: 1754846089,
          issued_at: 1747070132,
          scopes: ['pages_messaging'],
          granular_scopes: [{ scope: 'pages_messaging', target_ids: ['page-1'] }],
        },
      });
    }) as typeof fetch;

    await expect(
      new MetaMessengerClient(config, fetcher).debugToken('page-token'),
    ).resolves.toEqual({
      isValid: true,
      appId: config.appId,
      type: 'PAGE',
      userId: 'asid-123',
      expiresAt: null,
      dataAccessExpiresAt: new Date(1754846089 * 1000).toISOString(),
      issuedAt: new Date(1747070132 * 1000).toISOString(),
      scopes: ['pages_messaging'],
      granularScopes: [{ scope: 'pages_messaging', targetIds: ['page-1'] }],
    });
  });

  it('sends a response message with bearer authorization and validates the provider response', async () => {
    const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>).authorization).toBe('Bearer page-token');
      expect(JSON.parse(String(init?.body))).toMatchObject({
        messaging_type: 'RESPONSE',
        recipient: { id: 'psid-1' },
      });
      return new Response(JSON.stringify({ recipient_id: 'psid-1', message_id: 'mid.1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;
    await expect(
      new MetaMessengerClient(config, fetcher).sendText(
        'page-1',
        'psid-1',
        'হ্যালো 👋',
        'page-token',
      ),
    ).resolves.toEqual({ recipientId: 'psid-1', messageId: 'mid.1' });
  });

  it('classifies structured Meta authentication errors', async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: { code: 190, error_subcode: 463, message: 'Expired token', fbtrace_id: 'trace' },
          }),
          { status: 400, headers: { 'content-type': 'application/json' } },
        ),
    ) as typeof fetch;
    await expect(
      new MetaMessengerClient(config, fetcher).verifyPage('page-1', 'expired'),
    ).rejects.toMatchObject({
      category: 'AUTHENTICATION',
      code: 'META_190_463',
      requestId: 'trace',
    });
  });

  it('inspects the current app subscription without mutating the Page', async () => {
    const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(init?.method ?? 'GET').toBe('GET');
      return new Response(
        JSON.stringify({
          data: [
            {
              id: config.appId,
              subscribed_fields: ['messages', 'message_reads'],
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;

    await expect(
      new MetaMessengerClient(config, fetcher).inspectPageSubscription('page-1', 'page-token'),
    ).resolves.toEqual({ subscribed: true, fields: ['messages', 'message_reads'] });
  });

  it('treats an unstructured provider outage as retryable', async () => {
    const fetcher = vi.fn(
      async () => new Response('upstream unavailable', { status: 503 }),
    ) as typeof fetch;
    await expect(
      new MetaMessengerClient(config, fetcher).verifyPage('page-1', 'page-token'),
    ).rejects.toMatchObject({ category: 'TEMPORARY', code: 'META_HTTP_503' });
  });

  it('discovers only professional Instagram accounts proven by the authorized Page response', async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            data: [
              {
                id: 'page-1',
                name: 'Maevelle Page',
                access_token: 'page-token',
                tasks: ['MESSAGING'],
                instagram_business_account: {
                  id: 'ig-1',
                  username: 'maevelle',
                  name: 'Maevelle Bangladesh',
                  account_type: 'BUSINESS',
                },
              },
              { id: 'page-2', name: 'Page without Instagram', access_token: 'other', tasks: [] },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    ) as typeof fetch;

    await expect(
      new MetaMessengerClient(config, fetcher).listInstagramAccounts('user-token'),
    ).resolves.toEqual([
      expect.objectContaining({
        id: 'ig-1',
        username: 'maevelle',
        pageId: 'page-1',
        pageAccessToken: 'page-token',
        pageTasks: ['MESSAGING'],
      }),
    ]);
  });

  it('sends Instagram text without Messenger-only messaging_type', async () => {
    const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toContain('/v26.0/ig-1/messages');
      expect(JSON.parse(String(init?.body))).toEqual({
        recipient: { id: 'igsid-1' },
        message: { text: 'হ্যালো Instagram' },
      });
      return new Response(JSON.stringify({ recipient_id: 'igsid-1', message_id: 'ig-mid-1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;

    await expect(
      new MetaMessengerClient(config, fetcher).sendInstagramText(
        'ig-1',
        'igsid-1',
        'হ্যালো Instagram',
        'page-token',
      ),
    ).resolves.toEqual({ recipientId: 'igsid-1', messageId: 'ig-mid-1' });
  });

  it.each([
    { code: 10, subcode: 2018278, category: 'POLICY', retryable: false },
    { code: 10, subcode: 1893063, category: 'POLICY', retryable: false },
    { code: 100, subcode: 2018001, category: 'RECIPIENT', retryable: false },
    { code: 551, subcode: 1545041, category: 'RECIPIENT', retryable: false },
    { code: 100, subcode: 2018109, category: 'VALIDATION', retryable: false },
    { code: 80004, subcode: undefined, category: 'RATE_LIMIT', retryable: true },
    { code: 1, subcode: undefined, category: 'TEMPORARY', retryable: true },
    { code: 2, subcode: undefined, category: 'TEMPORARY', retryable: true },
    { code: 10, subcode: undefined, category: 'PERMISSION', retryable: false },
    { code: 190, subcode: 463, category: 'AUTHENTICATION', retryable: false },
  ] as const)(
    'classifies Meta error $code/$subcode as $category (retryable=$retryable)',
    async ({ code, subcode, category, retryable }) => {
      const fetcher = vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: {
                code,
                ...(subcode ? { error_subcode: subcode } : {}),
                message: 'Meta error',
              },
            }),
            { status: 400, headers: { 'content-type': 'application/json' } },
          ),
      ) as typeof fetch;

      await expect(
        new MetaMessengerClient(config, fetcher).sendText('page-1', 'psid-1', 'hi', 'page-token'),
      ).rejects.toMatchObject({
        category,
        code: subcode ? `META_${code}_${subcode}` : `META_${code}`,
        meta: {
          numericCode: code,
          ...(subcode ? { numericSubcode: subcode } : {}),
        },
      });
      expect(isRetryableMetaCategory(category)).toBe(retryable);
    },
  );

  it('parses Retry-After seconds and HTTP-date values safely', () => {
    expect(parseRetryAfterMs('60')).toBe(60_000);
    expect(parseRetryAfterMs('0')).toBe(0);
    const future = new Date(Date.now() + 120_000).toUTCString();
    const parsedFuture = parseRetryAfterMs(future);
    expect(parsedFuture).toBeGreaterThan(100_000);
    expect(parsedFuture).toBeLessThanOrEqual(125_000);
    expect(parseRetryAfterMs('not-a-date')).toBeUndefined();
    expect(parseRetryAfterMs(undefined)).toBeUndefined();
  });

  it('parses X-App-Usage, X-Page-Usage, and X-Business-Use-Case-Usage headers', () => {
    const headers = new Headers({
      'x-app-usage': JSON.stringify({ call_count: 25, total_cputime: 10, total_time: 12 }),
      'x-page-usage': JSON.stringify({ call_count: 68, total_cputime: 20, total_time: 22 }),
      'x-business-use-case-usage': JSON.stringify({
        '123456': [
          {
            type: 'pages',
            call_count: 96,
            total_cputime: 45,
            total_time: 50,
            estimated_time_to_regain_access: 15,
          },
        ],
      }),
    });
    expect(parseMetaUsageHeaders(headers)).toEqual({
      app: { callCount: 25, totalCpuTime: 10, totalTime: 12 },
      page: { callCount: 68, totalCpuTime: 20, totalTime: 22 },
      businessUseCase: [
        {
          type: 'pages',
          callCount: 96,
          totalCpuTime: 45,
          totalTime: 50,
          estimatedTimeToRegainAccessMinutes: 15,
        },
      ],
      maxUsagePercent: 96,
      estimatedTimeToRegainAccessMinutes: 15,
    });
    expect(parseMetaUsageHeaders(new Headers())).toBeNull();
  });

  it('invokes onUsage without failing an accepted response if telemetry throws', async () => {
    const onUsage = vi.fn().mockRejectedValue(new Error('db down'));
    const fetcher = vi.fn(
      async () =>
        new Response(JSON.stringify({ id: 'page-1', name: 'Maevelle' }), {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'x-page-usage': JSON.stringify({ call_count: 42, total_cputime: 10, total_time: 11 }),
          },
        }),
    ) as typeof fetch;

    await expect(
      new MetaMessengerClient({ ...config, onUsage }, fetcher).verifyPage('page-1', 'page-token'),
    ).resolves.toEqual({ id: 'page-1', name: 'Maevelle' });
    expect(onUsage).toHaveBeenCalledWith(expect.objectContaining({ maxUsagePercent: 42 }));
  });

  it('fetches Messenger user profile and returns null on phone-only account error 2018218', async () => {
    const okFetcher = vi.fn(async (url: string | URL | Request) => {
      const parsed = new URL(String(url));
      expect(parsed.searchParams.get('fields')).toBe('first_name,last_name,profile_pic');
      return Response.json({
        id: 'psid-1',
        first_name: 'Nusrat',
        last_name: 'Jahan',
        profile_pic: 'https://platform-lookaside.fbsbx.com/pic.jpg',
      });
    }) as typeof fetch;

    await expect(
      new MetaMessengerClient(config, okFetcher).getUserProfile('psid-1', 'page-token'),
    ).resolves.toEqual({
      id: 'psid-1',
      firstName: 'Nusrat',
      lastName: 'Jahan',
      displayName: 'Nusrat Jahan',
      profilePicUrl: 'https://platform-lookaside.fbsbx.com/pic.jpg',
    });

    const missingFetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 100,
              error_subcode: 2018218,
              message: 'No profile available for this user',
            },
          }),
          { status: 400, headers: { 'content-type': 'application/json' } },
        ),
    ) as typeof fetch;

    await expect(
      new MetaMessengerClient(config, missingFetcher).getUserProfile('psid-phone', 'page-token'),
    ).resolves.toBeNull();
  });

  it('clamps listConversations batch limit between 1 and 25', async () => {
    const fetcher = vi.fn(async (url: string | URL | Request) => {
      expect(new URL(String(url)).searchParams.get('limit')).toBe('25');
      return Response.json({ data: [] });
    }) as typeof fetch;

    await new MetaMessengerClient(config, fetcher).listConversations(
      'page-1',
      'page-token',
      undefined,
      100,
    );
  });

  it('uploads and sends video and file attachments with matching Meta types', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(async (url, init) => {
        expect(String(url)).toContain('/page-1/message_attachments');
        const form = init?.body as FormData;
        expect(JSON.parse(String(form.get('message')))).toEqual({
          attachment: { type: 'video', payload: { is_reusable: true } },
        });
        expect((form.get('filedata') as File).name).toBe('lookbook.mp4');
        return Response.json({ attachment_id: 'att-video-1' });
      })
      .mockImplementationOnce(async (_url, init) => {
        expect(JSON.parse(String(init?.body))).toEqual({
          recipient: { id: 'psid-1' },
          messaging_type: 'RESPONSE',
          message: { attachment: { type: 'video', payload: { attachment_id: 'att-video-1' } } },
        });
        return Response.json({ recipient_id: 'psid-1', message_id: 'mid.video' });
      });

    const client = new MetaMessengerClient(config, fetcher);
    const id = await client.uploadAttachment(
      'page-1',
      Buffer.from('mp4bytes'),
      'video/mp4',
      'video',
      'lookbook.mp4',
      'page-token',
    );
    expect(id).toBe('att-video-1');
    await expect(
      client.sendAttachment('page-1', 'psid-1', id, 'page-token', 'video'),
    ).resolves.toEqual({ recipientId: 'psid-1', messageId: 'mid.video' });
  });

  it('supports HUMAN_AGENT tag, reply_to, quick replies, sender actions, reactions, and profile', async () => {
    const quickReplies = Array.from({ length: 15 }, (_, index) => ({
      title: `Quick option number ${index + 1} with extra text`,
      payload: `QR_${index + 1}`,
    }));
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        expect(body.messaging_type).toBe('MESSAGE_TAG');
        expect(body.tag).toBe('HUMAN_AGENT');
        expect(body.reply_to).toEqual({ mid: 'mid.orig' });
        expect(body.message.quick_replies).toHaveLength(13);
        expect(body.message.quick_replies[0].title.length).toBeLessThanOrEqual(20);
        return Response.json({ recipient_id: 'psid-1', message_id: 'mid.ha' });
      })
      .mockImplementationOnce(async (_url, init) => {
        expect(JSON.parse(String(init?.body))).toEqual({
          recipient: { id: 'psid-1' },
          sender_action: 'typing_on',
        });
        return Response.json({ recipient_id: 'psid-1' });
      })
      .mockImplementationOnce(async (_url, init) => {
        expect(JSON.parse(String(init?.body))).toEqual({
          recipient: { id: 'psid-1' },
          sender_action: 'react',
          payload: { message_id: 'mid.orig', reaction: 'love' },
        });
        return Response.json({ recipient_id: 'psid-1' });
      })
      .mockImplementationOnce(async (url, init) => {
        expect(String(url)).toContain('/page-1/messenger_profile');
        const body = JSON.parse(String(init?.body));
        expect(body.get_started).toEqual({ payload: 'GET_STARTED' });
        expect(body.ice_breakers).toHaveLength(4);
        return Response.json({ result: 'success' });
      });

    const client = new MetaMessengerClient(config, fetcher);
    await expect(
      client.sendText('page-1', 'psid-1', 'Following up', 'page-token', {
        tag: 'HUMAN_AGENT',
        replyToMid: 'mid.orig',
        quickReplies,
      }),
    ).resolves.toEqual({ recipientId: 'psid-1', messageId: 'mid.ha' });
    await client.sendSenderAction('page-1', 'psid-1', 'typing_on', 'page-token');
    await client.sendMessageReaction('page-1', 'psid-1', 'mid.orig', 'react', 'page-token', 'love');
    await client.setMessengerProfile(
      'page-1',
      {
        getStarted: { payload: 'GET_STARTED' },
        iceBreakers: [
          { question: 'Q1', payload: 'P1' },
          { question: 'Q2', payload: 'P2' },
          { question: 'Q3', payload: 'P3' },
          { question: 'Q4', payload: 'P4' },
          { question: 'Q5', payload: 'P5' },
        ],
      },
      'page-token',
    );
  });

  it('sends Generic Template product cards and Utility Message Templates', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        expect(body.message.attachment.type).toBe('template');
        expect(body.message.attachment.payload.template_type).toBe('generic');
        const el = body.message.attachment.payload.elements[0];
        expect(el.image_url).toBe('https://maevelle.bd/kurti.jpg');
        expect(el.title.length).toBeLessThanOrEqual(80);
        expect(el.buttons).toEqual([
          { type: 'web_url', url: 'https://maevelle.bd/products/eid-kurti', title: 'View Product' },
          { type: 'postback', title: 'Order via Chat', payload: 'ORDER_PRODUCT:p1:v1' },
        ]);
        return Response.json({ recipient_id: 'psid-1', message_id: 'mid.card' });
      })
      .mockImplementationOnce(async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        expect(body.messaging_type).toBe('UTILITY');
        expect(body.message).toBeUndefined();
        expect(body.template).toMatchObject({
          name: 'order_confirmed',
          language: { code: 'en_US' },
          components: [{ type: 'body', parameters: [{ type: 'text', text: 'ORD-ABC1234' }] }],
        });
        return Response.json({ recipient_id: 'psid-1', message_id: 'mid.util' });
      });

    const client = new MetaMessengerClient(config, fetcher);
    await expect(
      client.sendGenericTemplate(
        'page-1',
        'psid-1',
        [
          {
            title: 'Eid Embroidered Kurti '.repeat(6),
            subtitle: 'Size M · ৳2,450 · In stock',
            imageUrl: 'https://maevelle.bd/kurti.jpg',
            defaultActionUrl: 'https://maevelle.bd/products/eid-kurti',
            buttons: [
              { type: 'web_url', url: 'https://maevelle.bd/products/eid-kurti', title: 'View Product' },
              { type: 'postback', title: 'Order via Chat', payload: 'ORDER_PRODUCT:p1:v1' },
              { type: 'web_url', url: 'http://insecure.example/skip', title: 'Unsafe' },
            ],
          },
        ],
        'page-token',
      ),
    ).resolves.toEqual({ recipientId: 'psid-1', messageId: 'mid.card' });

    await expect(
      client.sendUtilityTemplate(
        'page-1',
        'psid-1',
        'order_confirmed',
        'en_US',
        [{ type: 'body', parameters: [{ type: 'text', text: 'ORD-ABC1234' }] }],
        'page-token',
      ),
    ).resolves.toEqual({ recipientId: 'psid-1', messageId: 'mid.util' });
  });

  it('truncates sendText by Unicode code points without splitting emoji surrogate pairs', async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementationOnce(async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      const text = String(body.message.text);
      expect(Array.from(text)).toHaveLength(2_000);
      expect(text.endsWith('😊')).toBe(true);
      return Response.json({ recipient_id: 'psid-1', message_id: 'mid.emoji' });
    });
    const client = new MetaMessengerClient(config, fetcher);
    await client.sendText('page-1', 'psid-1', `${'a'.repeat(1_999)}😊extra`, 'page-token');
  });
});
