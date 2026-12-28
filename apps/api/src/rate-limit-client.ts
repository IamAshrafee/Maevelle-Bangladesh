import type { FastifyRequest } from 'fastify';
import { clientIp } from '@maevelle/security';

export const verifiedAuthIpHeader = 'x-maevelle-auth-ip';

/** Client attribution is independent of host and protocol trust. */
export function rateLimitClientIp(
  request: FastifyRequest,
  trustedGatewayIp: string | undefined,
): string | undefined {
  return clientIp(request.ip, trustedGatewayIp, request.headers['x-maevelle-client-ip']);
}

export function verifiedAuthHeaders(request: FastifyRequest, trustedGatewayIp: string | undefined): Headers {
  const headers = new Headers(Object.entries(request.headers).flatMap(([name, value]) =>
    typeof value === 'string' ? [[name, value]] : [],
  ));
  headers.delete(verifiedAuthIpHeader);
  const ip = rateLimitClientIp(request, trustedGatewayIp);
  if (ip) headers.set(verifiedAuthIpHeader, ip);
  return headers;
}
