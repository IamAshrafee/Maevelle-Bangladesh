import { expect, it } from 'vitest';
import type { DatabaseClient } from '@maevelle/database';
import { buildApi } from './app.js';

it('reports a rejected financial guard with a safe operator reference', async () => {
  const app = buildApi({ database: {} as DatabaseClient, logger: false });
  app.post('/admin/finance/synthetic-guard', async () => {
    throw Object.assign(new Error('secret SQL diagnostic'), {
      code: '23514',
      constraint: 'finance_transfer_conservation',
    });
  });
  try {
    const response = await app.inject({ method: 'POST', url: '/admin/finance/synthetic-guard' });
    expect(response.statusCode).toBe(409);
    expect(response.json().error).toMatchObject({
      code: 'FINANCIAL_SAFETY_BLOCKED',
      requestId: expect.any(String),
    });
    expect(response.body).not.toContain('secret SQL');
  } finally {
    await app.close();
  }
});
