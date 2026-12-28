import Fastify from 'fastify';
import { afterEach, expect, it, vi } from 'vitest';
import { verifyTrafficChallenge } from './turnstile.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('keeps ordinary browsing independent and verifies hostname and action before a challenged mutation', async () => {
  vi.stubEnv('SECURITY_TURNSTILE_SITE_KEY', 'fixture-key');
  vi.stubEnv('SECURITY_TURNSTILE_SECRET_KEY', 'fixture-secret');
  const provider = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', provider);
  const app = Fastify();
  app.post('/submit', async (request, reply) => {
    if (
      !(await verifyTrafficChallenge(
        request,
        reply,
        { storefrontBaseUrl: 'https://shop.example' },
        'checkout_placement',
        request.headers['x-lockdown'] === 'true',
      ))
    )
      return reply;
    return { accepted: true };
  });
  const submit = (headers: Record<string, string>) =>
    app.inject({ method: 'POST', url: '/submit', headers });
  try {
    expect((await submit({})).statusCode).toBe(200);
    expect(provider).not.toHaveBeenCalled();
    expect((await submit({ 'x-lockdown': 'true' })).statusCode).toBe(403);
    provider.mockResolvedValueOnce(
      Response.json({ success: true, hostname: 'other.example', action: 'checkout_placement' }),
    );
    const headers = { 'x-lockdown': 'true', 'x-maevelle-challenge': 'fixture-response' };
    expect((await submit(headers)).statusCode).toBe(403);
    provider.mockResolvedValueOnce(
      Response.json({ success: true, hostname: 'shop.example', action: 'shopper_email' }),
    );
    expect((await submit(headers)).statusCode).toBe(403);
    provider.mockResolvedValueOnce(
      Response.json({ success: true, hostname: 'shop.example', action: 'checkout_placement' }),
    );
    expect((await submit(headers)).statusCode).toBe(200);
    provider.mockRejectedValueOnce(new Error('provider unavailable'));
    expect((await submit(headers)).statusCode).toBe(200);
  } finally {
    await app.close();
  }
});
