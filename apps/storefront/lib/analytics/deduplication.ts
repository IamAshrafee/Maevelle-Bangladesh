const maxRecentEvents = 500;
const processedEventIds = new Set<string>();

/** The caller namespaces IDs by destination. Distinct actions keep distinct IDs. */
export function deduplicateEventId(eventId: string): boolean {
  if (processedEventIds.has(eventId)) return false;
  processedEventIds.add(eventId);
  if (processedEventIds.size > maxRecentEvents) {
    const oldest = processedEventIds.values().next().value;
    if (oldest !== undefined) processedEventIds.delete(oldest);
  }
  return true;
}

export function resetDeduplicationCache(): void {
  processedEventIds.clear();
}
