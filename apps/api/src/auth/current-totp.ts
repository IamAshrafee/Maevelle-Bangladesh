import type { FastifyReply, FastifyRequest } from 'fastify';

import type { MaevelleAuth } from './auth.js';

type RequestHeaders = Record<string, string | string[] | undefined>;

function webHeaders(source: RequestHeaders): Headers {
  return new Headers(
    Object.entries(source).flatMap(([name, value]) =>
      typeof value === 'string' ? [[name, value]] : [],
    ),
  );
}

export async function invokeAuth(
  auth: MaevelleAuth,
  request: FastifyRequest,
  path: string,
  body: unknown,
): Promise<Response> {
  const host = request.headers.host ?? 'localhost';
  const headers = webHeaders(request.headers);
  headers.set('content-type', 'application/json');
  return auth.handler(
    new Request(`${request.protocol}://${host}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    }),
  );
}

export async function authFailure(reply: FastifyReply, response: Response) {
  const payload = (await response.json().catch(() => undefined)) as
    { code?: string; message?: string } | undefined;
  return reply.code(response.status).send({
    error: {
      code: payload?.code ?? 'TWO_FACTOR_OPERATION_FAILED',
      message: payload?.message ?? 'The authenticator operation could not be completed.',
    },
  });
}

export async function verifyCurrentTotp(
  auth: MaevelleAuth,
  request: FastifyRequest,
  reply: FastifyReply,
  code: string,
  expectedUserId: string,
): Promise<boolean> {
  const verification = await invokeAuth(auth, request, '/auth/two-factor/verify-totp', {
    code,
    trustDevice: false,
  });
  if (!verification.ok) {
    await authFailure(reply, verification);
    return false;
  }
  const verified = (await verification.json().catch(() => null)) as {
    user?: { id?: string };
  } | null;
  if (verified?.user?.id !== expectedUserId) {
    reply.code(401).send({
      error: { code: 'UNAUTHENTICATED', message: 'Your session changed. Sign in and try again.' },
    });
    return false;
  }
  return true;
}
