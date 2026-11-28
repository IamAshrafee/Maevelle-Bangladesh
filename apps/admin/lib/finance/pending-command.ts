export interface FinanceCommandOwner {
  readonly organizationId: string;
  readonly actorId: string;
}
export interface PendingFinanceCommand {
  readonly path: string;
  readonly payload: string;
  readonly body: string;
  readonly owner: string;
  readonly idempotent: boolean;
}
export type FinanceCommandStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export const financePendingEvent = 'maevelle:finance-pending-changed';
export const financeOwnerKey = (owner: FinanceCommandOwner) =>
  `${owner.organizationId}:${owner.actorId}`;
const storageKey = (owner: FinanceCommandOwner) =>
  `maevelle.finance.pending.v1:${financeOwnerKey(owner)}`;

export function financeCommandStorage(): FinanceCommandStorage | undefined {
  if (typeof window === 'undefined') return;
  try {
    return window.sessionStorage;
  } catch {
    throw new Error(
      'Recovery storage is unavailable. No new financial request was sent. Enable session storage before submitting.',
    );
  }
}
function notify() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(financePendingEvent));
}

export function readPendingFinanceCommand(
  owner: FinanceCommandOwner,
  storage = financeCommandStorage(),
): PendingFinanceCommand | undefined {
  let raw: string | null;
  try {
    raw = storage?.getItem(storageKey(owner)) ?? null;
  } catch {
    throw new Error(
      'Saved financial recovery details could not be read. Review account activity before another operation.',
    );
  }
  if (!raw) return;
  try {
    if (raw.length > 2_000_000) throw new Error('Oversized record');
    const value = JSON.parse(raw) as PendingFinanceCommand;
    if (
      value.owner !== financeOwnerKey(owner) ||
      !/^\/admin\/finance\/[a-zA-Z0-9/-]+$/.test(value.path) ||
      typeof value.payload !== 'string' ||
      typeof value.body !== 'string' ||
      typeof value.idempotent !== 'boolean'
    )
      throw new Error('Invalid record');
    const body = JSON.parse(value.body) as Record<string, unknown>;
    const payload = JSON.parse(value.payload) as Record<string, unknown>;
    if (
      !body ||
      !payload ||
      Array.isArray(body) ||
      Array.isArray(payload) ||
      typeof body !== 'object' ||
      typeof payload !== 'object'
    )
      throw new Error('Invalid body');
    if (value.idempotent && (typeof body.idempotencyKey !== 'string' || !body.idempotencyKey))
      throw new Error('Missing key');
    if (value.idempotent) delete body.idempotencyKey;
    if (JSON.stringify(body) !== JSON.stringify(payload)) throw new Error('Changed body');
    return value;
  } catch {
    throw new Error(
      'Saved financial recovery details are invalid. Review account activity before clearing them; do not submit a replacement blindly.',
    );
  }
}

export function savePendingFinanceCommand(
  owner: FinanceCommandOwner,
  value: PendingFinanceCommand,
  storage = financeCommandStorage(),
) {
  try {
    storage?.setItem(storageKey(owner), JSON.stringify(value));
  } catch {
    throw new Error(
      'Recovery details could not be saved. No new financial request was sent. Check session storage.',
    );
  }
  notify();
}

/** Call after a confirmed response/rejection, or an explicit operator review. Never automatically discard ambiguity. */
export function clearPendingFinanceCommand(
  owner: FinanceCommandOwner,
  storage = financeCommandStorage(),
) {
  try {
    storage?.removeItem(storageKey(owner));
  } catch {
    throw new Error(
      'Recovery details could not be cleared. Review the saved operation before another action.',
    );
  }
  notify();
}
