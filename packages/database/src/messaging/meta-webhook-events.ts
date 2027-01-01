function records(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is Record<string, unknown> =>
      Boolean(item) && typeof item === 'object' && !Array.isArray(item),
  );
}

function participantId(value: unknown): string | undefined {
  if (typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string') {
    return value.id;
  }
  return undefined;
}

export function metaMessagingEvents(
  entry: Record<string, unknown>,
  accountId: string,
  options?: { readonly includeCustomerStandby?: boolean },
): Record<string, unknown>[] {
  const standbyEvents = records(entry.standby)
    .filter((item) => {
      if (participantId(item.sender) === accountId) {
        return options?.includeCustomerStandby || Boolean(item.message);
      }
      return options?.includeCustomerStandby && participantId(item.recipient) === accountId;
    })
    .map((item) => ({ ...item, __metaStandby: true }));
  const changes = records(entry.changes)
    .filter(({ field }) => field === 'messages' || field === 'message_echoes')
    .flatMap(({ value }) => records([value]));
  return [...records(entry.messaging), ...standbyEvents, ...changes];
}
