import { describe, expect, it, vi } from 'vitest';
import fastify from 'fastify';
import { parseConfig } from '@maevelle/config';
import type { DatabaseClient } from '@maevelle/database';
import * as notifications from '@maevelle/database/notifications';
import type { createAuth } from '../auth/auth.js';
import { registerNotificationRoutes } from './notifications.js';

const testConfig = parseConfig({
  DATABASE_URL: 'postgres://user:pass@127.0.0.1:5432/maevelle_test',
  BETTER_AUTH_SECRET: 's'.repeat(32),
  AUTH_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
  AUTH_BASE_URL: 'https://api.maevelle.bd',
  STOREFRONT_BASE_URL: 'https://maevelle.bd',
  EMAIL_REPLY_TO: 'support@maevelle.bd',
  EMAIL_UNSUBSCRIBE_BASE_URL: 'https://api.maevelle.bd',
});

function createApp() {
  const app = fastify();
  app.addContentTypeParser('*', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
  registerNotificationRoutes(
    app,
    { db: {} as DatabaseClient['db'] } as DatabaseClient,
    {} as ReturnType<typeof createAuth>,
    testConfig,
  );
  return app;
}

describe('public RFC 8058 unsubscribe routes', () => {
  it('GET renders a scanner-safe confirmation page without mutating preferences', async () => {
    const spy = vi
      .spyOn(notifications, 'unsubscribeCustomerFromEmailNotification')
      .mockResolvedValue({ updated: true });
    const app = createApp();
    const token = notifications.createEmailUnsubscribeToken(
      {
        organizationId: '11111111-1111-4111-8111-111111111111',
        customerId: '22222222-2222-4222-8222-222222222222',
        notificationType: 'REVIEW_REQUEST',
      },
      testConfig.betterAuthSecret,
    );

    const res = await app.inject({
      method: 'GET',
      url: `/public/email/unsubscribe?token=${encodeURIComponent(token)}`,
    });

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('<form method="POST"');
    expect(res.body).toContain('Confirm unsubscribe');
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    await app.close();
  });

  it('POST accepts RFC 8058 form-urlencoded One-Click requests and returns 200 JSON', async () => {
    const spy = vi
      .spyOn(notifications, 'unsubscribeCustomerFromEmailNotification')
      .mockResolvedValue({ updated: true });
    const app = createApp();
    const token = notifications.createEmailUnsubscribeToken(
      {
        organizationId: '11111111-1111-4111-8111-111111111111',
        customerId: '22222222-2222-4222-8222-222222222222',
        notificationType: 'REVIEW_REQUEST',
      },
      testConfig.betterAuthSecret,
    );

    const res = await app.inject({
      method: 'POST',
      url: `/public/email/unsubscribe?token=${encodeURIComponent(token)}`,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'List-Unsubscribe=One-Click',
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      ok: true,
      unsubscribed: true,
      notificationType: 'REVIEW_REQUEST',
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(expect.anything(), {
      organizationId: '11111111-1111-4111-8111-111111111111',
      customerId: '22222222-2222-4222-8222-222222222222',
      notificationType: 'REVIEW_REQUEST',
    });
    spy.mockRestore();
    await app.close();
  });

  it('POST returns HTML confirmation when triggered from a browser form and rejects invalid tokens', async () => {
    const spy = vi
      .spyOn(notifications, 'unsubscribeCustomerFromEmailNotification')
      .mockResolvedValue({ updated: true });
    const app = createApp();
    const token = notifications.createEmailUnsubscribeToken(
      {
        organizationId: '11111111-1111-4111-8111-111111111111',
        customerId: '22222222-2222-4222-8222-222222222222',
        notificationType: 'REVIEW_RESPONSE',
      },
      testConfig.betterAuthSecret,
    );

    const ok = await app.inject({
      method: 'POST',
      url: `/public/email/unsubscribe?token=${encodeURIComponent(token)}`,
      headers: {
        accept: 'text/html',
        'content-type': 'application/x-www-form-urlencoded',
      },
      payload: 'List-Unsubscribe=One-Click',
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.body).toContain('You are unsubscribed');

    const bad = await app.inject({
      method: 'POST',
      url: '/public/email/unsubscribe?token=forged.token',
    });
    expect(bad.statusCode).toBe(400);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
    await app.close();
  });
});
