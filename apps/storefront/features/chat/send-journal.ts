import type { PendingMessage } from './types';

const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const DB_NAME = 'maevelle-website-chat';
const STORE = 'pending-sends';

interface JournalRecord {
  key: string;
  owner: string;
  conversationId: string;
  expiresAt: number;
  message: PendingMessage;
}

export function restoreChatSend(message: PendingMessage): PendingMessage {
  return message.state === 'sending'
    ? { ...message, state: 'uncertain', error: 'Send was interrupted. Retry to confirm delivery.' }
    : message;
}

export function chatSendKey(owner: string, clientMessageId: string): string {
  return `${owner}:${clientMessageId}`;
}

async function runJournal<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE, { keyPath: 'key' });
      store.createIndex('owner', 'owner');
      store.createIndex('expiresAt', 'expiresAt');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = database.transaction(STORE, mode);
      const request = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    database.close();
  }
}

export async function restoreChatSends(owner: string) {
  try {
    return (
      await runJournal<JournalRecord[]>('readonly', (store) => store.index('owner').getAll(owner))
    )
      .filter((row) => row.expiresAt > Date.now())
      .map(({ conversationId, message }) => ({
        conversationId,
        message: restoreChatSend(message),
      }));
  } catch {
    return [];
  }
}

export async function persistChatSend(
  owner: string,
  conversationId: string,
  message: PendingMessage,
): Promise<boolean> {
  try {
    const row = {
      key: chatSendKey(owner, message.clientMessageId),
      owner,
      conversationId,
      expiresAt: Date.parse(message.createdAt) + MAX_AGE_MS,
      message,
    } satisfies JournalRecord;
    await runJournal('readwrite', (store) => store.put(row));
    return true;
  } catch {
    return false;
  }
}

export async function removeChatSend(owner: string, clientMessageId: string): Promise<void> {
  try {
    await runJournal('readwrite', (store) => store.delete(chatSendKey(owner, clientMessageId)));
  } catch {
    /* The canonical transcript can reconcile a committed send on the next load. */
  }
}

export async function cleanChatSendJournal(clearAll = false): Promise<void> {
  try {
    if (clearAll) {
      await runJournal('readwrite', (store) => store.clear());
      return;
    }
    await runJournal('readwrite', (store) => {
      const request = store.index('expiresAt').openKeyCursor(IDBKeyRange.upperBound(Date.now()));
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor) {
          store.delete(cursor.primaryKey);
          cursor.continue();
        }
      };
      return request;
    });
  } catch {
    /* Browser storage may be blocked. */
  }
}
