import type { FastifyReply, FastifyRequest } from 'fastify';
import type { RuntimeConfig } from '@maevelle/config';
import { trafficMonitor } from './traffic-monitor.js';

export async function verifyTrafficChallenge(
  request: FastifyRequest,
  reply: FastifyReply,
  config: Pick<RuntimeConfig, 'storefrontBaseUrl'>,
  action: string,
  active = trafficMonitor(request.server)?.lockdown ?? false,
) {
  const siteKey = process.env.SECURITY_TURNSTILE_SITE_KEY;
  const secret = process.env.SECURITY_TURNSTILE_SECRET_KEY;
  if (!active || !siteKey || !secret) return true;
  const token = request.headers['x-maevelle-challenge'];
  if (typeof token === 'string' && token.length <= 2048) {
    try {
      const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: new URLSearchParams({ secret, response: token }),
        redirect: 'error',
        signal: AbortSignal.timeout(2500),
      });
      if (response.status >= 500) throw new Error('Turnstile temporarily unavailable');
      const result = (await response.json()) as {
        success?: boolean;
        action?: string;
        hostname?: string;
      };
      if (
        result.success &&
        result.action === action &&
        result.hostname === new URL(config.storefrontBaseUrl).hostname
      )
        return true;
    } catch {
      request.log.warn(
        { component: 'traffic-security', action },
        'Bot verification provider unavailable',
      );
      // Local quotas still apply when the provider is unavailable.
      return true;
    }
  }
  void reply.code(403).send({
    error: {
      code: 'BOT_VERIFICATION_REQUIRED',
      message: 'Complete the security check to continue.',
      details: { siteKey, action },
    },
  });
  return false;
}
