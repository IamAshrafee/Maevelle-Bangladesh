import { ApiRequestError, fetchApiData } from '@/lib/api';
import {
  clearPendingFinanceCommand,
  financeCommandStorage,
  financeOwnerKey,
  readPendingFinanceCommand,
  savePendingFinanceCommand,
  type FinanceCommandStorage,
  type PendingFinanceCommand,
} from './pending-command';

/** Keep one exact request through a lost response; edits require reconciling it first. */
export function createFinanceCommand(
  storageProvider: () => FinanceCommandStorage | undefined = financeCommandStorage,
) {
  let pending: PendingFinanceCommand | undefined;
  let inFlight = false;
  return async (
    path: string,
    payload: Record<string, unknown>,
    owner: { organizationId: string; actorId: string },
    idempotent = true,
  ) => {
    if (inFlight) throw new Error('An operation is already being submitted.');
    const ownerKey = financeOwnerKey(owner);
    if (!owner.organizationId || !owner.actorId)
      throw new Error('Reload your account access before submitting.');
    const serialized = JSON.stringify(payload);
    const storage = storageProvider();
    if (storage) pending = readPendingFinanceCommand(owner, storage);
    const recovering = Boolean(pending);
    if (pending && !idempotent)
      throw new Error(
        'Review account history and reload before repeating this operation; its previous result is uncertain.',
      );
    if (
      pending &&
      (pending.path !== path || pending.payload !== serialized || pending.owner !== ownerKey)
    )
      throw new Error(
        'The previous result is uncertain. Retry its exact details or review account activity before starting another operation.',
      );
    const request = pending ?? {
      path,
      payload: serialized,
      owner: ownerKey,
      idempotent,
      body: JSON.stringify({
        ...payload,
        ...(idempotent ? { idempotencyKey: crypto.randomUUID() } : {}),
      }),
    };
    pending = request;
    savePendingFinanceCommand(owner, request, storage);
    inFlight = true;
    try {
      const result = await fetchApiData<unknown>(
        path,
        {
          method: 'POST',
          body: request.body,
          headers: {
            'x-organization-id': owner.organizationId,
            'x-expected-actor-id': owner.actorId,
          },
        },
        { requireData: true },
      );
      if (
        !result ||
        typeof result !== 'object' ||
        Array.isArray(result) ||
        !['id', 'expenseId', 'financeTransactionId', 'capitalEventId'].some(
          (key) =>
            key in result &&
            typeof (result as Record<string, unknown>)[key] === 'string' &&
            String((result as Record<string, unknown>)[key]).trim().length > 0,
        )
      )
        throw new ApiRequestError(
          'The server did not confirm a saved financial record.',
          'INVALID_RESPONSE',
          502,
        );
      clearPendingFinanceCommand(owner, storage);
      pending = undefined;
      return result;
    } catch (error) {
      if (
        error instanceof ApiRequestError &&
        (error.status < 500 || error.code === 'FINANCIAL_PROTECTION_UNAVAILABLE') &&
        error.code !== 'INVALID_RESPONSE'
      ) {
        if (!recovering) {
          clearPendingFinanceCommand(owner, storage);
          pending = undefined;
        }
        throw error;
      }
      throw new Error(
        idempotent
          ? 'The result is uncertain. Keep these details and retry the exact request to recover the saved result.'
          : 'The result is uncertain. Review account history before submitting again.',
      );
    } finally {
      inFlight = false;
    }
  };
}
