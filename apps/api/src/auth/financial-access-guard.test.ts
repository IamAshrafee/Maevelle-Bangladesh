import Fastify from 'fastify';
import { beforeEach, expect, it, vi } from 'vitest';
import type { DatabaseClient } from '@maevelle/database';
import { registerAdminAccessGuard } from './admin-access-guard.js';

const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  security: vi.fn(),
  guards: vi.fn(),
  session: vi.fn(),
}));
vi.mock('@maevelle/database/platform', () => ({ findActiveAdminContext: mocks.context }));
vi.mock('@maevelle/database/iam', () => ({ resolveTwoFactorAccessState: mocks.security }));
vi.mock('@maevelle/database/finance', () => ({ getFinanceDatabaseGuards: mocks.guards }));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue({ user: { id: 'actor' }, session: { id: 'session' } });
  mocks.context.mockResolvedValue({ organizationId: 'org' });
  mocks.security.mockResolvedValue({ accessRestricted: false });
  mocks.guards.mockResolvedValue({ enforced: true });
});
function fixture() {
  const app = Fastify();
  const write = vi.fn().mockResolvedValue({ data: { id: 'saved' } });
  registerAdminAccessGuard(
    app,
    {} as DatabaseClient,
    { api: { getSession: mocks.session } } as never,
  );
  app.post('/admin/finance/transfers', write);
  app.get('/admin/finance/accounts', async () => ({ data: [] }));
  return { app, write };
}
it.each(['missing', 'unavailable'])(
  'blocks financial writes when protection is %s while preserving reads',
  async (mode) => {
    if (mode === 'missing') mocks.guards.mockResolvedValue({ enforced: false });
    else mocks.guards.mockRejectedValue(new Error('secret database diagnostic'));
    const { app, write } = fixture();
    try {
      const response = await app.inject({ method: 'POST', url: '/admin/finance/transfers' });
      expect(response.statusCode).toBe(503);
      expect(response.json().error).toMatchObject({
        code: 'FINANCIAL_PROTECTION_UNAVAILABLE',
        requestId: expect.any(String),
      });
      expect(response.body).not.toContain('secret database');
      expect(write).not.toHaveBeenCalled();
      expect((await app.inject({ method: 'GET', url: '/admin/finance/accounts' })).statusCode).toBe(
        200,
      );
    } finally {
      await app.close();
    }
  },
);
it('allows guarded writes and authenticates before examining financial protection', async () => {
  const { app, write } = fixture();
  try {
    expect((await app.inject({ method: 'POST', url: '/admin/finance/transfers' })).statusCode).toBe(
      200,
    );
    expect(write).toHaveBeenCalledTimes(1);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/admin/finance/transfers',
          headers: { 'x-expected-actor-id': 'previous-actor' },
        })
      ).statusCode,
    ).toBe(409);
    expect(write).toHaveBeenCalledTimes(1);
    mocks.guards.mockClear();
    mocks.session.mockResolvedValue(null);
    expect((await app.inject({ method: 'POST', url: '/admin/finance/transfers' })).statusCode).toBe(
      401,
    );
    expect(mocks.guards).not.toHaveBeenCalled();
  } finally {
    await app.close();
  }
});
