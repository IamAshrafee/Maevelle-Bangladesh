import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiRequest, fetchApiData } from './api';

afterEach(() => {
  vi.unstubAllGlobals();
});
describe('API response safety', () => {
  it.each(['', '{}', '{"data":null}', '{"success":true}'])(
    'does not treat %s as a confirmed financial result',
    async (body) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { status: 200 })));
      await expect(
        fetchApiData('/admin/finance/transfers', { method: 'POST' }, { requireData: true }),
      ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    },
  );
  it('keeps a request reference without displaying raw proxy or SQL text', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response('<html>secret-database-diagnostic</html>', { status: 502 }),
        ),
    );
    await expect(apiRequest('/admin/finance/safety')).rejects.toThrow('Refresh the record');
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({
              error: {
                code: 'FINANCIAL_SAFETY_BLOCKED',
                message: 'Safety check blocked the change.',
                requestId: 'review-123',
              },
            }),
            { status: 409 },
          ),
        ),
    );
    await expect(apiRequest('/admin/finance/transfers')).rejects.toMatchObject({
      code: 'FINANCIAL_SAFETY_BLOCKED',
      requestId: 'review-123',
      message: 'Safety check blocked the change. Reference: review-123',
    });
  });
});
