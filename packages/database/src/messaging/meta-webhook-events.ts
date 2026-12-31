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
  options?: { readonly includeCustomerStandby?: boolean },
): Record<string, unknown>[] {
  const standbyEvents = records(entry.standby)
    .filter((item) => {
      if (options?.includeCustomerStandby) return true;
      const { sender, message } = item;
      return (
        Boolean(message) &&
        typeof sender === 'object' &&
        sender !== null &&
        'id' in sender &&
        sender.id === accountId
      );
    })
    .map((item) => ({ ...item, __metaStandby: true }));
  const changes = records(entry.changes)
    .filter(({ field }) => field === 'messages' || field === 'message_echoes')
    .flatMap(({ value }) => records([value]));
  return [...records(entry.messaging), ...standbyEvents, ...changes];
}
