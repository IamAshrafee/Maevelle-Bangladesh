/**
 * Resilient, loop-free cross-tab synchronization engine for the Maevelle Storefront.
 *
 * Design invariants:
 * - Strict privacy allow-list: never broadcast raw auth tokens, passwords, PII, emails,
 *   phones, addresses, or payment details. Only compact versioned signals & revisions.
 * - Zero echo loops: every message carries an ephemeral `tabId`, monotonic `seq`,
 *   `nonce`, and schema `version`. Messages from the same `tabId`, unknown versions,
 *   or previously seen nonces are dropped immediately before reaching subscribers.
 * - Dual transport: `BroadcastChannel` primary (zero storage churn) with a
 *   `localStorage` `storage` event fallback for restricted/legacy webviews.
 * - Suspended mobile tab safety: a tiny persisted revision ledger lets waking tabs
 *   (`visibilitychange`, `pageshow`, `online`) detect missed peer mutations without
 *   spamming unnecessary API calls on every tab switch.
 * - `bfcache` safe: zero `unload` listeners; tears down on `pagehide` when not persisted.
 */

export const CROSS_TAB_CHANNEL_NAME = 'maevelle:storefront-sync:v1';
export const CROSS_TAB_FALLBACK_KEY = 'maevelle:storefront-sync:fallback:v1';
export const CROSS_TAB_REVISIONS_KEY = 'maevelle:storefront-revisions:v1';
export const CROSS_TAB_SCHEMA_VERSION = 1;
const MAX_SEEN_NONCES = 256;

export type CrossTabRevisionDomain = 'cart' | 'wishlist' | 'session' | 'preferences';

export type CrossTabEventPayload =
  | {
      readonly type: 'CART_UPDATED';
      readonly context: string;
      readonly revision: number;
    }
  | {
      readonly type: 'CART_SESSION';
      readonly phase: 'begin' | 'settled';
    }
  | {
      readonly type: 'WISHLIST_UPDATED';
      readonly mode: 'guest' | 'account';
      readonly version?: number | undefined;
      readonly count?: number | undefined;
    }
  | {
      readonly type: 'SESSION_TRANSITION';
      readonly phase: 'begin' | 'settled';
      readonly signedOut?: boolean | undefined;
    }
  | {
      readonly type: 'SESSION_SIGNED_IN';
    }
  | {
      readonly type: 'SESSION_SIGNED_OUT';
    }
  | {
      readonly type: 'PREFERENCES_UPDATED';
      readonly key: 'recent_searches';
    };

export type CrossTabEventType = CrossTabEventPayload['type'];

export type CrossTabMessageEnvelope = {
  readonly version: typeof CROSS_TAB_SCHEMA_VERSION;
  readonly tabId: string;
  readonly seq: number;
  readonly nonce: string;
  readonly timestamp: number;
  readonly payload: CrossTabEventPayload;
};

type RevisionLedger = Partial<Record<CrossTabRevisionDomain, number>>;

type BroadcastChannelLike = {
  onmessage: ((event: { data: unknown }) => void) | null;
  postMessage(message: unknown): void;
  close(): void;
};

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

type EventTargetLike = {
  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions,
  ): void;
  removeEventListener?: (type: string, listener: EventListenerOrEventListenerObject) => void;
};

export type CrossTabSyncDependencies = {
  readonly channelName?: string;
  readonly fallbackKey?: string;
  readonly revisionsKey?: string;
  readonly tabId?: string;
  readonly createChannel?: (name: string) => BroadcastChannelLike | null;
  readonly getStorage?: () => StorageLike | null;
  readonly getWindow?: () => EventTargetLike | null;
  readonly now?: () => number;
  readonly uuid?: () => string;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isValidPayload(value: unknown): value is CrossTabEventPayload {
  if (!isRecord(value) || typeof value.type !== 'string') return false;
  switch (value.type) {
    case 'CART_UPDATED':
      return (
        typeof value.context === 'string' &&
        UUID_PATTERN.test(value.context) &&
        typeof value.revision === 'number' &&
        Number.isSafeInteger(value.revision) &&
        value.revision >= 1
      );
    case 'CART_SESSION':
      return value.phase === 'begin' || value.phase === 'settled';
    case 'WISHLIST_UPDATED':
      return (
        (value.mode === 'guest' || value.mode === 'account') &&
        (value.version === undefined ||
          (typeof value.version === 'number' &&
            Number.isSafeInteger(value.version) &&
            value.version >= 1)) &&
        (value.count === undefined ||
          (typeof value.count === 'number' &&
            Number.isSafeInteger(value.count) &&
            value.count >= 0))
      );
    case 'SESSION_TRANSITION':
      return (
        (value.phase === 'begin' || value.phase === 'settled') &&
        (value.signedOut === undefined || typeof value.signedOut === 'boolean')
      );
    case 'SESSION_SIGNED_IN':
    case 'SESSION_SIGNED_OUT':
      return true;
    case 'PREFERENCES_UPDATED':
      return value.key === 'recent_searches';
    default:
      return false;
  }
}

export function isValidCrossTabEnvelope(value: unknown): value is CrossTabMessageEnvelope {
  if (!isRecord(value)) return false;
  if (value.version !== CROSS_TAB_SCHEMA_VERSION) return false;
  if (typeof value.tabId !== 'string' || value.tabId.length < 1 || value.tabId.length > 64) {
    return false;
  }
  if (typeof value.seq !== 'number' || !Number.isSafeInteger(value.seq) || value.seq < 1) {
    return false;
  }
  if (typeof value.nonce !== 'string' || value.nonce.length < 1 || value.nonce.length > 64) {
    return false;
  }
  if (typeof value.timestamp !== 'number' || !Number.isFinite(value.timestamp) || value.timestamp < 0) {
    return false;
  }
  return isValidPayload(value.payload);
}

function revisionDomainForPayload(payload: CrossTabEventPayload): CrossTabRevisionDomain | null {
  switch (payload.type) {
    case 'CART_UPDATED':
    case 'CART_SESSION':
      return 'cart';
    case 'WISHLIST_UPDATED':
      return 'wishlist';
    case 'SESSION_TRANSITION':
    case 'SESSION_SIGNED_IN':
    case 'SESSION_SIGNED_OUT':
      return 'session';
    case 'PREFERENCES_UPDATED':
      return 'preferences';
  }
}

function defaultUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function defaultCreateChannel(name: string): BroadcastChannelLike | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  try {
    return new BroadcastChannel(name) as unknown as BroadcastChannelLike;
  } catch {
    return null;
  }
}

function defaultGetStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function defaultGetWindow(): EventTargetLike | null {
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    return window;
  }
  if (typeof globalThis.addEventListener === 'function') {
    return globalThis as unknown as EventTargetLike;
  }
  return null;
}

export function createCrossTabSync(deps: CrossTabSyncDependencies = {}) {
  const channelName = deps.channelName ?? CROSS_TAB_CHANNEL_NAME;
  const fallbackKey = deps.fallbackKey ?? CROSS_TAB_FALLBACK_KEY;
  const revisionsKey = deps.revisionsKey ?? CROSS_TAB_REVISIONS_KEY;
  const now = deps.now ?? Date.now;
  const uuid = deps.uuid ?? defaultUuid;
  const createChannel = deps.createChannel ?? defaultCreateChannel;
  const getStorage = deps.getStorage ?? defaultGetStorage;
  const getWindow = deps.getWindow ?? defaultGetWindow;
  const tabId = deps.tabId ?? uuid();

  let seq = 0;
  let channel: BroadcastChannelLike | null = null;
  let attached = false;
  let attachAbort: AbortController | null = null;
  let listeningCount = 0;
  let inReceive = false;
  const seenNonces = new Set<string>();
  const lastRemoteSeqByTab = new Map<string, number>();
  const seenRevisions: RevisionLedger = {};
  const listeners = new Set<(payload: CrossTabEventPayload, envelope: CrossTabMessageEnvelope) => void>();

  function readLedger(): RevisionLedger {
    const storage = getStorage();
    if (!storage) return {};
    try {
      const raw = storage.getItem(revisionsKey);
      if (!raw) return {};
      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed)) return {};
      const next: RevisionLedger = {};
      for (const domain of ['cart', 'wishlist', 'session', 'preferences'] as const) {
        const value = parsed[domain];
        if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
          next[domain] = value;
        }
      }
      return next;
    } catch {
      return {};
    }
  }

  function writeLedger(domain: CrossTabRevisionDomain, stamp: number): number {
    const current = readLedger();
    const nextStamp = Math.max(stamp, (current[domain] ?? 0) + 1);
    current[domain] = nextStamp;
    const storage = getStorage();
    if (storage) {
      try {
        storage.setItem(revisionsKey, JSON.stringify(current));
      } catch {
        // Storage is optional (private mode / quota).
      }
    }
    return nextStamp;
  }

  function rememberNonce(nonce: string) {
    seenNonces.add(nonce);
    if (seenNonces.size > MAX_SEEN_NONCES) {
      const oldest = seenNonces.values().next().value;
      if (oldest !== undefined) seenNonces.delete(oldest);
    }
  }

  function syncLocalSeenRevisions() {
    const ledger = readLedger();
    for (const domain of ['cart', 'wishlist', 'session', 'preferences'] as const) {
      if (ledger[domain] !== undefined) {
        seenRevisions[domain] = ledger[domain];
      }
    }
  }

  function handleIncoming(raw: unknown) {
    if (!isValidCrossTabEnvelope(raw)) return;
    // Drop self-originated echoes and duplicate dual-transport deliveries immediately.
    if (raw.tabId === tabId) return;
    if (seenNonces.has(raw.nonce)) return;
    const prevSeq = lastRemoteSeqByTab.get(raw.tabId) ?? 0;
    if (raw.seq <= prevSeq) return;

    rememberNonce(raw.nonce);
    lastRemoteSeqByTab.set(raw.tabId, raw.seq);
    if (lastRemoteSeqByTab.size > 64) {
      const oldestTab = lastRemoteSeqByTab.keys().next().value;
      if (oldestTab !== undefined) lastRemoteSeqByTab.delete(oldestTab);
    }

    const domain = revisionDomainForPayload(raw.payload);
    if (domain) {
      const stored = readLedger()[domain];
      const nextSeen = Math.max(seenRevisions[domain] ?? 0, stored ?? 0, raw.timestamp);
      seenRevisions[domain] = nextSeen;
    }

    // Never allow receiving handlers to accidentally re-broadcast this exact event.
    const wasInReceive = inReceive;
    inReceive = true;
    try {
      for (const listener of listeners) {
        try {
          listener(raw.payload, raw);
        } catch {
          // Isolate subscriber errors so sibling domains keep syncing.
        }
      }
    } finally {
      inReceive = wasInReceive;
    }
  }

  const onStorage = (event: Event) => {
    const storageEvent = event as StorageEvent;
    if (storageEvent.key !== fallbackKey || !storageEvent.newValue) return;
    try {
      const parsed: unknown = JSON.parse(storageEvent.newValue);
      handleIncoming(parsed);
    } catch {
      // Ignore malformed storage entries.
    }
  };

  const onPageHide = (event: Event) => {
    const transition = event as PageTransitionEvent;
    // Only release channel on non-bfcache page exits; bfcache restores re-attach on pageshow.
    if (!transition.persisted) {
      closeChannel();
    }
  };

  const onPageShow = (event: Event) => {
    const transition = event as PageTransitionEvent;
    if (transition.persisted && listeningCount > 0 && !channel) {
      openChannel();
    }
  };

  function openChannel() {
    if (channel) return;
    const next = createChannel(channelName);
    if (!next) return;
    next.onmessage = (event) => handleIncoming(event.data);
    channel = next;
  }

  function closeChannel() {
    if (!channel) return;
    try {
      channel.onmessage = null;
      channel.close();
    } catch {
      // Ignore teardown errors on restricted engines.
    }
    channel = null;
  }

  function attach() {
    if (attached) return;
    const win = getWindow();
    if (!win) return;
    attached = true;
    attachAbort = new AbortController();
    const options = { signal: attachAbort.signal };
    syncLocalSeenRevisions();
    openChannel();
    win.addEventListener('storage', onStorage, options);
    win.addEventListener('pagehide', onPageHide, options);
    win.addEventListener('pageshow', onPageShow, options);
  }

  function detach() {
    if (!attached) return;
    const win = getWindow();
    attached = false;
    attachAbort?.abort();
    attachAbort = null;
    closeChannel();
    if (win && typeof win.removeEventListener === 'function') {
      win.removeEventListener('storage', onStorage);
      win.removeEventListener('pagehide', onPageHide);
      win.removeEventListener('pageshow', onPageShow);
    }
  }

  function publish(payload: CrossTabEventPayload): CrossTabMessageEnvelope | null {
    // Hard anti-loop guard: never re-broadcast while handling an incoming peer event.
    if (inReceive) return null;
    if (!isValidPayload(payload)) return null;

    const timestamp = now();
    seq += 1;
    const nonce = uuid();
    const envelope: CrossTabMessageEnvelope = {
      version: CROSS_TAB_SCHEMA_VERSION,
      tabId,
      seq,
      nonce,
      timestamp,
      payload,
    };

    const domain = revisionDomainForPayload(payload);
    if (domain) {
      seenRevisions[domain] = writeLedger(domain, timestamp);
    }

    // Ensure lazy channel exists when publishing without an active subscriber.
    if (!channel && getWindow()) {
      openChannel();
    }

    let deliveredViaChannel = false;
    if (channel) {
      try {
        channel.postMessage(envelope);
        deliveredViaChannel = true;
      } catch {
        // Channel may be closed after bfcache or restricted environment.
        closeChannel();
      }
    }

    // Always mirror to the fallback key so environments where BroadcastChannel is
    // unavailable or dropped during mobile suspension still observe the update.
    // Peer tabs dedupe dual deliveries via `nonce` and `seq`.
    const storage = getStorage();
    if (storage) {
      try {
        storage.setItem(fallbackKey, JSON.stringify(envelope));
      } catch {
        if (!deliveredViaChannel) {
          // Focus / online / visibilitychange will reconcile from server authority.
        }
      }
    }

    return envelope;
  }

  function subscribe(
    listener: (payload: CrossTabEventPayload, envelope: CrossTabMessageEnvelope) => void,
  ): () => void {
    listeners.add(listener);
    listeningCount += 1;
    attach();
    return () => {
      listeners.delete(listener);
      listeningCount = Math.max(0, listeningCount - 1);
      if (listeningCount === 0) {
        detach();
      }
    };
  }

  function hasRemoteRevision(domain: CrossTabRevisionDomain): boolean {
    const ledgerStamp = readLedger()[domain];
    if (ledgerStamp === undefined) return false;
    return ledgerStamp > (seenRevisions[domain] ?? 0);
  }

  function acknowledgeRevision(domain: CrossTabRevisionDomain): void {
    const ledgerStamp = readLedger()[domain];
    if (ledgerStamp !== undefined) {
      seenRevisions[domain] = Math.max(seenRevisions[domain] ?? 0, ledgerStamp);
    }
  }

  function recordLocalRevision(domain: CrossTabRevisionDomain): number {
    const stamp = writeLedger(domain, now());
    seenRevisions[domain] = stamp;
    return stamp;
  }

  return {
    tabId,
    publish,
    subscribe,
    hasRemoteRevision,
    acknowledgeRevision,
    recordLocalRevision,
    /** Exposed strictly for tests and explicit cleanup. */
    dispose: () => {
      listeners.clear();
      listeningCount = 0;
      detach();
    },
    /** Exposed strictly for tests simulating incoming transport delivery. */
    receiveForTest: (raw: unknown) => handleIncoming(raw),
    /** Exposed strictly for tests checking echo-suppression guard. */
    isReceiving: () => inReceive,
  };
}

/** Shared storefront singleton safe to import from Server Components (no-op on server). */
export const storefrontCrossTabSync = createCrossTabSync();
