'use client';
import { currentCommerceConsent, permitsAnalytics } from './consent';
import { sendStorefrontObservation } from './observation-transport';
import { minimalBrowserData } from './observation-allowlist';

import type {
  CommerceAttributionDto,
  CommerceConsentStateDto,
  CommerceEventDataMapDto,
  CommerceEventDto,
  CommerceEventNameDto,
} from '@maevelle/contracts';
import { dispatchCanonicalCommerceEvent } from './dispatcher';
import { normalizeCommerceItem } from './types';
import { storefrontAnalyticsSessionId } from './session';

export { storefrontAnalyticsSessionId } from './session';

export const COMMERCE_EVENT_CHANNEL = 'maevelle:commerce-event';

export interface BrowserCommerceEventInput<Name extends CommerceEventNameDto> {
  readonly name: Name;
  readonly data: CommerceEventDataMapDto[Name];
  readonly consent: CommerceConsentStateDto;
  readonly sessionId: string;
  readonly anonymousId?: string;
  readonly attribution?: CommerceAttributionDto;
  /** Supply the initiating intent ID when a matching server event will be emitted. */
  readonly eventId?: string;
  readonly occurredAt?: string;
}

export function createBrowserCommerceEvent<Name extends CommerceEventNameDto>(
  input: BrowserCommerceEventInput<Name>,
): CommerceEventDto<Name> {
  return {
    schemaVersion: 1,
    name: input.name,
    eventId: input.eventId ?? crypto.randomUUID(),
    occurredAt: input.occurredAt ?? new Date().toISOString(),
    origin: 'BROWSER',
    sessionId: input.sessionId,
    ...(input.anonymousId ? { anonymousId: input.anonymousId } : {}),
    consent: input.consent,
    ...(input.attribution ? { attribution: input.attribution } : {}),
    data: input.data,
  } as CommerceEventDto<Name>;
}

function forwardToExternalProviders(event: CommerceEventDto): void {
  const base = {
    eventId: event.eventId,
    occurredAt: event.occurredAt,
    sessionId: event.sessionId ?? storefrontAnalyticsSessionId(),
  };
  switch (event.name) {
    case 'PRODUCT_VIEWED':
      dispatchCanonicalCommerceEvent({
        ...base,
        type: 'PRODUCT_VIEWED',
        item: normalizeCommerceItem(event.data.item),
      });
      break;
    case 'PRODUCT_LIST_VIEWED':
      if (!event.data.items.length) return;
      dispatchCanonicalCommerceEvent({
        ...base,
        type: 'PRODUCT_LIST_VIEWED',
        listId: event.data.listId,
        listName: event.data.listName,
        items: event.data.items.map((item, index) => normalizeCommerceItem(item, index)),
      });
      break;
    case 'PRODUCT_SELECTED': {
      const position = event.data.position === undefined ? undefined : event.data.position - 1;
      dispatchCanonicalCommerceEvent({
        ...base,
        type: 'PRODUCT_SELECTED',
        listId: event.data.listId ?? '',
        item: normalizeCommerceItem(event.data.item, position),
        ...(position !== undefined ? { position } : {}),
      });
      break;
    }
  }
}

/** Keep first-party proof/allowlist and external purpose checks independent. */
export function publishCommerceEvent(
  event: CommerceEventDto,
  { firstParty = true, external = true }: { firstParty?: boolean; external?: boolean } = {},
): void {
  try {
    if (event.origin !== 'BROWSER') return;
    if (external) forwardToExternalProviders(event);
    const consent = currentCommerceConsent();
    if (!firstParty || !permitsAnalytics(consent)) return;

    const input = event.data as unknown as Record<string, unknown>;
    // Generic first-party observations allow UUIDs only. The recommendation
    // request UUID groups its observation without exporting a placement label.
    const data = minimalBrowserData(
      event.name,
      input.recommendationRequestId ? { ...input, listId: input.recommendationRequestId } : input,
    );
    if (!data) return;
    const minimal = {
      schemaVersion: 1,
      eventId: event.eventId,
      name: event.name,
      origin: 'BROWSER',
      occurredAt: event.occurredAt,
      sessionId: event.sessionId,
      consent,
      data,
    };
    void sendStorefrontObservation(minimal);
  } catch {
    // Optional measurement never changes a commerce result.
  }
}
