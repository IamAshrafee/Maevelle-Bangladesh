import type { PendingMessage } from './types';

const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_PENDING = 30;

export function adminSendJournalKey(organizationId: string, membershipId: string): string {
  return `maevelle:admin:pending-messages:v1:${organizationId}:${membershipId}`;
}

export function restoreAdminSends(raw: string | null, now = Date.now()): PendingMessage[] {
  try {
    const rows: unknown = JSON.parse(raw ?? '[]');
    if (!Array.isArray(rows)) return [];
    return (rows as PendingMessage[])
      .filter(
        (row) =>
          row &&
          typeof row.key === 'string' &&
          typeof row.conversationId === 'string' &&
          typeof row.clientMessageId === 'string' &&
          typeof row.idempotencyKey === 'string' &&
          typeof row.text === 'string' &&
          Array.isArray(row.attachmentIds) &&
          typeof row.createdAt === 'string' &&
          Date.parse(row.createdAt) > now - MAX_AGE_MS &&
          ['SENDING', 'UNCERTAIN', 'REJECTED'].includes(row.state),
      )
      .slice(0, MAX_PENDING)
      .map((row) =>
        row.state === 'SENDING'
          ? {
              ...row,
              state: 'UNCERTAIN',
              error: 'Send was interrupted. Retry to confirm delivery.',
            }
          : row,
      );
  } catch {
    return [];
  }
}

export function readAdminSends(key: string): PendingMessage[] {
  try {
    return restoreAdminSends(window.sessionStorage.getItem(key));
  } catch {
    return [];
  }
}

export function persistAdminSends(key: string, rows: readonly PendingMessage[]): boolean {
  try {
    if (rows.length) window.sessionStorage.setItem(key, JSON.stringify(rows));
    else window.sessionStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function canQueueAdminSend(rows: readonly PendingMessage[]): boolean {
  return rows.length < MAX_PENDING;
}
