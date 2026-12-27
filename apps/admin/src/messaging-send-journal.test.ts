import { expect, it } from 'vitest';

import { adminSendJournalKey, restoreAdminSends } from '../components/messaging/send-journal';

it('restores interrupted Admin sends with the original thread, product, attachment and retry identity', () => {
  const now = Date.now();
  const message = {
    key: 'send',
    clientMessageId: 'client',
    idempotencyKey: 'intent',
    conversationId: 'first',
    state: 'SENDING',
    text: 'Product reply',
    attachmentIds: ['image'],
    productId: 'product',
    variantId: 'variant',
    createdAt: new Date(now).toISOString(),
  };
  const rows = restoreAdminSends(
    JSON.stringify([
      message,
      {
        ...message,
        key: 'expired',
        conversationId: 'second',
        createdAt: new Date(now - 90_000_000).toISOString(),
      },
    ]),
    now,
  );
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ ...message, state: 'UNCERTAIN' });
  expect(adminSendJournalKey('org', 'one')).not.toBe(adminSendJournalKey('org', 'two'));
});
