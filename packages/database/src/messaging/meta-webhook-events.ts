function records(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is Record<string, unknown> =>
      Boolean(item) && typeof item === 'object' && !Array.isArray(item),
  );
}

export function metaMessagingEvents(
  entry: Record<string, unknown>,
  accountId: string,
): Record<string, unknown>[] {
  const standbyReplies = records(entry.standby).filter(
    ({ sender, message }) =>
      message &&
      typeof sender === 'object' &&
      sender !== null &&
      'id' in sender &&
      sender.id === accountId,
  );
  const changes = records(entry.changes)
    .filter(({ field }) => field === 'messages' || field === 'message_echoes')
    .flatMap(({ value }) => records([value]));
  return [...records(entry.messaging), ...standbyReplies, ...changes];
}
