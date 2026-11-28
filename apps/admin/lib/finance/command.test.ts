import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@/lib/api';
import type * as Api from '@/lib/api';
import { createFinanceCommand } from './command';
import { readPendingFinanceCommand } from './pending-command';

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof Api>()),
  fetchApiData: send,
}));
const owner = { organizationId: 'org-a', actorId: 'actor-a' };
beforeEach(() => {
  send.mockReset();
});

describe('Treasury submission recovery', () => {
  it('does not erase an uncertain original request when a retry loses permission', async () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
      removeItem: (key: string) => {
        values.delete(key);
      },
    };
    const command = createFinanceCommand(() => storage),
      path = '/admin/finance/transfers';
    send
      .mockRejectedValueOnce(new TypeError('Lost response'))
      .mockRejectedValueOnce(new ApiRequestError('Permission changed', 'FORBIDDEN', 403))
      .mockResolvedValue({ id: 'saved' });
    await expect(command(path, { amount: '1' }, owner)).rejects.toThrow('uncertain');
    await expect(command(path, { amount: '1' }, owner)).rejects.toThrow('Permission changed');
    expect(readPendingFinanceCommand(owner, storage)).toBeDefined();
    await expect(command(path, { amount: '2' }, owner)).rejects.toThrow('previous result');
    await command(path, { amount: '1' }, owner);
    expect(values.size).toBe(0);
  });
  it('recovers the exact request after a reload, isolated from a different owner', async () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
      removeItem: (key: string) => {
        values.delete(key);
      },
    };
    send.mockRejectedValueOnce(new TypeError('Connection lost')).mockResolvedValue({ id: 'saved' });
    const path = '/admin/finance/transfers',
      payload = { amount: '1' };
    await expect(createFinanceCommand(() => storage)(path, payload, owner)).rejects.toThrow(
      'uncertain',
    );
    const original = send.mock.calls[0]![1].body;
    expect(
      readPendingFinanceCommand({ ...owner, actorId: 'another-actor' }, storage),
    ).toBeUndefined();
    const reloaded = createFinanceCommand(() => storage);
    await reloaded(path, payload, owner);
    expect(send.mock.calls[1]![1].body).toBe(original);
    expect(values.size).toBe(0);
  });

  it('sends nothing when recovery storage cannot be written or contains corrupt data', async () => {
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new Error('Quota');
      },
      removeItem: () => {},
    };
    await expect(
      createFinanceCommand(() => full)('/admin/finance/transfers', { amount: '1' }, owner),
    ).rejects.toThrow('No new financial request was sent');
    const corrupt = { ...full, getItem: () => '{invalid' };
    await expect(
      createFinanceCommand(() => corrupt)('/admin/finance/transfers', { amount: '1' }, owner),
    ).rejects.toThrow('recovery details are invalid');
    expect(send).not.toHaveBeenCalled();
  });
  it('retains retry identity when a success response has no saved entity', async () => {
    const command = createFinanceCommand();
    send.mockResolvedValueOnce({}).mockResolvedValue({ id: 'saved' });
    await expect(command('/transfer', { amount: '1' }, owner)).rejects.toThrow('uncertain');
    await command('/transfer', { amount: '1' }, owner);
    expect(send.mock.calls[1]![1].body).toBe(send.mock.calls[0]![1].body);
  });
  it('retains the exact body and key after a lost response, then starts a new intentional operation', async () => {
    const command = createFinanceCommand();
    send
      .mockRejectedValueOnce(new TypeError('Disconnected'))
      .mockResolvedValue({ financeTransactionId: 'saved' });
    const payload = { amount: '0.0001' };
    await expect(command('/admin/finance/transfers', payload, owner)).rejects.toThrow('uncertain');
    const first = send.mock.calls[0]![1];
    await expect(command('/admin/finance/transfers', payload, owner)).resolves.toEqual({
      financeTransactionId: 'saved',
    });
    expect(send.mock.calls[1]![1]).toEqual(first);
    expect(first.headers).toEqual({
      'x-organization-id': 'org-a',
      'x-expected-actor-id': 'actor-a',
    });
    await command('/admin/finance/transfers', payload, owner);
    expect(send.mock.calls[2]![1].body).not.toBe(first.body);
  });

  it('blocks changed details and changed owners while a submission result is uncertain', async () => {
    const command = createFinanceCommand();
    send.mockRejectedValue(new ApiRequestError('Unavailable', 'UNAVAILABLE', 503));
    await expect(command('/transfer', { amount: '1' }, owner)).rejects.toThrow('uncertain');
    await expect(command('/transfer', { amount: '2' }, owner)).rejects.toThrow('previous result');
    await expect(
      command('/transfer', { amount: '1' }, { ...owner, organizationId: 'org-b' }),
    ).rejects.toThrow('previous result');
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('allows correction after a definite validation rejection and blocks simultaneous submission', async () => {
    const command = createFinanceCommand();
    send
      .mockRejectedValueOnce(new ApiRequestError('Insufficient balance', 'CONFLICT', 409))
      .mockResolvedValue({ id: 'saved' });
    await expect(command('/transfer', { amount: '2' }, owner)).rejects.toThrow(
      'Insufficient balance',
    );
    await command('/transfer', { amount: '1' }, owner);
    let finish!: () => void;
    send.mockImplementationOnce(
      () =>
        new Promise<{ id: string }>((resolve) => {
          finish = () => resolve({ id: 'saved' });
        }),
    );
    const pending = command('/transfer', { amount: '1' }, owner);
    await expect(command('/transfer', { amount: '1' }, owner)).rejects.toThrow(
      'already being submitted',
    );
    finish();
    await pending;
  });
});
