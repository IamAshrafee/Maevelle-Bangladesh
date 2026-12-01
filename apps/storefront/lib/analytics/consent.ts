'use client';

import type {
  CommerceConsentStateDto,
  PrivacyPreferencesDto,
  SavePrivacyPreferencesDto,
} from '@maevelle/contracts';
import { requestWithDeadline } from '@/lib/api/client/deadline';
import { StorefrontClientApiError } from '@/lib/api/client/http';

export type PrivacyClientState = {
  phase: 'unresolved' | 'loading' | 'ready' | 'saving' | 'conflict' | 'unavailable';
  snapshot?: PrivacyPreferencesDto;
  message?: string;
  locallyPaused?: boolean;
};
const initial: PrivacyClientState = { phase: 'unresolved' };
let state = initial;
let epoch = 0;
let paused = true;
let localSavePause = false;
let request: AbortController | undefined;
let loading: Promise<void> | undefined;
const listeners = new Set<() => void>();
const denyKey = 'maevelle_privacy_paused_v1';
export const privacySignalKey = 'maevelle_privacy_signal_v1';
export function privacySnapshotKey(snapshot: PrivacyPreferencesDto) {
  const { ANALYTICS, ADVERTISING } = snapshot.purposes;
  return [
    snapshot.context,
    snapshot.policyVersion,
    snapshot.externalDispatchEnabled,
    ANALYTICS.effectiveDecision,
    ANALYTICS.revision,
    ANALYTICS.browserRevision,
    ADVERTISING.effectiveDecision,
    ADVERTISING.revision,
    ADVERTISING.browserRevision,
  ].join(':');
}
export function subscribePrivacy(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export const privacyClientState = () => state;
export const privacyServerState = () => initial;
function publish(next: PrivacyClientState) {
  state = next;
  for (const listener of listeners) listener();
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('maevelle:consent-changed'));
}
function guardPresent() {
  try {
    return window.localStorage.getItem(denyKey) === '1';
  } catch {
    return false;
  }
}
function broadcast() {
  try {
    window.localStorage.setItem(privacySignalKey, crypto.randomUUID());
  } catch {
    /* Server checks remain authoritative across tabs. */
  }
}
export function pauseCommerceConsent(persist = false) {
  paused = true;
  if (persist) {
    localSavePause = true;
    try {
      window.localStorage.setItem(denyKey, '1');
    } catch {
      /* In-memory refusal remains effective. */
    }
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('maevelle:consent-changed'));
}
export function invalidatePrivacyPreferences() {
  epoch++;
  request?.abort();
  loading = undefined;
  pauseCommerceConsent();
  publish({ phase: 'unresolved' });
}
export function acceptPrivacySnapshot(
  snapshot: PrivacyPreferencesDto,
  confirmedSave = false,
  conflict?: string,
) {
  if (typeof window === 'undefined') return;
  if (
    snapshot.schemaVersion !== 1 ||
    !/^[A-Za-z0-9_-]{43}$/.test(snapshot.context) ||
    typeof snapshot.externalDispatchEnabled !== 'boolean'
  )
    throw new Error('Invalid privacy response');
  if (confirmedSave) {
    localSavePause = false;
    try {
      window.localStorage.removeItem(denyKey);
    } catch {
      /* Never rely on storage to grant consent. */
    }
  }
  const locallyPaused = localSavePause || guardPresent();
  paused = locallyPaused || (typeof document !== 'undefined' && document.hidden);
  publish({
    phase: conflict ? 'conflict' : 'ready',
    snapshot,
    locallyPaused,
    ...(conflict ? { message: conflict } : {}),
  });
}
export async function loadPrivacyPreferences({
  background = false,
  restart = false,
  conflict,
}: { background?: boolean; restart?: boolean; conflict?: string } = {}): Promise<void> {
  if (loading && !restart) return loading;
  if (state.phase === 'saving' && !conflict) return;
  const previous = background ? state : undefined;
  const generation = ++epoch;
  request?.abort();
  request = new AbortController();
  pauseCommerceConsent();
  if (!previous?.snapshot) publish({ phase: 'loading' });
  const signal = request.signal;
  loading = (async () => {
    try {
      const snapshot = await requestWithDeadline<PrivacyPreferencesDto>(
        '/api/storefront/v1/analytics/consent',
        {
          signal,
          cache: 'no-store',
          headers: { 'x-privacy-request': '1' },
          referrerPolicy: 'no-referrer',
        },
      );
      if (generation === epoch) {
        const changed =
          previous?.snapshot &&
          privacySnapshotKey(previous.snapshot) !== privacySnapshotKey(snapshot);
        const notice = changed
          ? 'Your privacy choices changed. Review the current settings before saving.'
          : previous?.phase === 'conflict'
            ? previous.message
            : conflict;
        acceptPrivacySnapshot(snapshot, false, notice);
      }
    } catch {
      if (generation === epoch)
        publish({
          phase: 'unavailable',
          message:
            'We couldn’t load your privacy choices. Optional measurement is off on this page. Try again when you’re ready.',
        });
    } finally {
      if (generation === epoch) loading = undefined;
    }
  })();
  return loading;
}
export async function savePrivacyChoices(
  analytics: boolean,
  advertising: boolean,
): Promise<boolean> {
  const snapshot = state.snapshot;
  if (!snapshot || state.phase === 'saving') return false;
  const generation = ++epoch;
  request?.abort();
  loading = undefined;
  request = new AbortController();
  pauseCommerceConsent(true);
  broadcast();
  publish({ phase: 'saving', snapshot });
  const choices = {} as SavePrivacyPreferencesDto['choices'];
  for (const purpose of ['ANALYTICS', 'ADVERTISING'] as const)
    choices[purpose] = {
      decision: (purpose === 'ANALYTICS' ? analytics : advertising) ? 'GRANTED' : 'DENIED',
      expectedRevision: snapshot.purposes[purpose].revision,
      expectedBrowserRevision: snapshot.purposes[purpose].browserRevision,
    };
  try {
    const saved = await requestWithDeadline<PrivacyPreferencesDto>(
      '/api/storefront/v1/analytics/consent',
      {
        method: 'PUT',
        signal: request.signal,
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        headers: {
          'content-type': 'application/json',
          'x-privacy-request': '1',
          'x-privacy-context': snapshot.context,
        },
        body: JSON.stringify({
          policyVersion: snapshot.policyVersion,
          choices,
        } satisfies SavePrivacyPreferencesDto),
      },
    );
    if (generation !== epoch) return false;
    acceptPrivacySnapshot(saved, true);
    broadcast();
    return true;
  } catch (error) {
    if (generation !== epoch) return false;
    if (error instanceof StorefrontClientApiError && [401, 409].includes(error.status)) {
      await loadPrivacyPreferences({
        conflict:
          error.status === 401 || error.code === 'PRIVACY_CONTEXT_CHANGED'
            ? 'Your privacy session changed. Review your choices and try again. If it keeps happening, check that your browser allows cookies for Maevelle.'
            : 'Your privacy choices changed. Review the current settings before saving again.',
      });
    } else
      publish({
        phase: 'unavailable',
        message:
          'We couldn’t confirm your changes. Optional measurement is off on this page. Reload your choices to check what was saved.',
      });
    return false;
  }
}
export function unknownConsentState(
  recordedAt = new Date().toISOString(),
): CommerceConsentStateDto {
  return {
    necessary: 'GRANTED',
    analytics: 'UNKNOWN',
    marketing: 'UNKNOWN',
    preferences: 'UNKNOWN',
    recordedAt,
  };
}
export function currentCommerceConsent(): CommerceConsentStateDto {
  const snapshot = state.snapshot;
  if (!snapshot || !['ready', 'conflict'].includes(state.phase)) return unknownConsentState();
  const decision = (purpose: 'ANALYTICS' | 'ADVERTISING') => {
    const { effectiveDecision, expiresAt } = snapshot.purposes[purpose];
    if (paused || guardPresent()) return 'DENIED';
    return expiresAt && Date.parse(expiresAt) > Date.now() ? effectiveDecision : 'UNKNOWN';
  };
  return {
    necessary: 'GRANTED',
    analytics: decision('ANALYTICS'),
    marketing: decision('ADVERTISING'),
    preferences: 'DENIED',
    recordedAt: snapshot.observationNotBefore ?? new Date().toISOString(),
  };
}
export function externalMeasurementAllowed(): boolean {
  return (
    !paused &&
    (state.phase === 'ready' || state.phase === 'conflict') &&
    state.snapshot?.externalDispatchEnabled === true
  );
}
export const permitsAnalytics = (consent: CommerceConsentStateDto) =>
  consent.analytics === 'GRANTED';
export const permitsMarketing = (consent?: CommerceConsentStateDto) =>
  (consent ?? currentCommerceConsent()).marketing === 'GRANTED';
export function currentObservationAuthority() {
  const snapshot = state.snapshot;
  return snapshot &&
    !paused &&
    permitsAnalytics(currentCommerceConsent()) &&
    snapshot.observationToken
    ? { context: snapshot.context, token: snapshot.observationToken }
    : undefined;
}
/** Legacy local preferences may pause collection, but never grant server consent. */
export function saveCommerceConsent(analytics: 'GRANTED' | 'DENIED'): CommerceConsentStateDto {
  if (analytics === 'DENIED') pauseCommerceConsent(true);
  return analytics === 'DENIED'
    ? { ...unknownConsentState(), analytics: 'DENIED' }
    : unknownConsentState();
}
