import { StorefrontClientApiError } from '@/lib/api/client/http';
import { cartIssue, CartCoordinationError } from './errors';
import {
  EMPTY_OPTIMISTIC_OVERLAY,
  type OptimisticOverlayState,
} from './optimistic-money';
import type { CartIssue, CartView } from './types';

export const DEFAULT_QUANTITY_DEBOUNCE_MS = 300;
export const DEFAULT_REMOVE_UNDO_MS = 5500;

export type OptimisticFlushResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly issue: CartIssue;
      readonly lineId?: string;
      readonly clampedQuantity?: number;
      readonly error: unknown;
    };

export interface OptimisticRejectionEvent {
  readonly kind: 'set-quantity' | 'remove';
  readonly lineId: string;
  readonly attemptedQuantity?: number;
  readonly clampedQuantity?: number;
  readonly issue: CartIssue;
  readonly error: unknown;
  /** Retry callback replays the exact target action idempotently. */
  readonly retry?: () => Promise<void>;
}

export interface OptimisticQueueDeps {
  /** Execute an authoritative PATCH quantity command against the cart controller. */
  commitQuantity(lineId: string, quantity: number): Promise<CartView>;
  /** Execute an authoritative DELETE line command against the cart controller. */
  commitRemove(lineId: string, observed?: Pick<CartView, 'ownerContext' | 'version'>): Promise<CartView>;
  /** Refresh authoritative CartView after stock/availability conflict to read suggestedQuantity. */
  refreshCart(): Promise<CartView | null>;
  /** Read current confirmed CartView (for rollback/suggestedQuantity inspection). */
  getConfirmed(): CartView | null;
  /** Notify subscribers whenever the optimistic overlay snapshot changes. */
  onChange(overlay: OptimisticOverlayState): void;
  /** Optional listener for background rejection/stock-clamp notifications. */
  onRejection?(event: OptimisticRejectionEvent): void;
  /** Optional hook to check browser connectivity. */
  isOnline?(): boolean;
  /** Injectable debounce window for quantity coalescing (default 300ms). */
  quantityDebounceMs?: number;
  /** Injectable Undo deferral window for removals (default 5500ms). */
  removeUndoMs?: number;
  now?(): number;
}

interface PendingQuantityEntry {
  lineId: string;
  targetQuantity: number;
  baselineQuantity: number;
  seq: number;
  timer: ReturnType<typeof setTimeout> | null;
  inFlight: Promise<void> | null;
  /** True when a newer tap arrived while an older PATCH was already in flight. */
  dirty: boolean;
}

interface PendingRemoveEntry {
  lineId: string;
  seq: number;
  observed?: Pick<CartView, 'ownerContext' | 'version'> | undefined;
  timer: ReturnType<typeof setTimeout> | null;
  inFlight: Promise<void> | null;
  /** Invoked when flush/commit forces the delete before the Undo toast naturally expires. */
  onForceCommit?: (() => void) | undefined;
}

export function isStockConflictCode(code: string, error?: unknown): boolean {
  if (error instanceof StorefrontClientApiError && error.status >= 500) {
    return false;
  }
  return (
    code === 'UNAVAILABLE' ||
    code === 'INSUFFICIENT_STOCK' ||
    code === 'LIMIT_EXCEEDED'
  );
}

/** Extract server-provided suggestedQuantity from a refreshed CartView when present. */
export function findSuggestedQuantity(cart: CartView | null, lineId: string): number | undefined {
  const issue = cart?.commerceReview?.issues.find(
    (entry) => 'lineId' in entry && entry.lineId === lineId,
  );
  if (issue && 'suggestedQuantity' in issue && typeof issue.suggestedQuantity === 'number') {
    return issue.suggestedQuantity;
  }
  return undefined;
}

/**
 * Concurrency-safe, per-entity optimistic mutation queue for the Shopping Bag.
 *
 * Invariants:
 * 1. Monotonic per-entity sequence IDs (`seq`): stale in-flight responses never overwrite newer intent.
 * 2. Coalesced numeric edits: rapid `+ + + +` updates UI on every tap on Frame 1 while debouncing
 *    outbound PATCH requests per line (~300ms) so only the settled quantity hits the server.
 * 3. Zero-race deferred Undo deletes: removals collapse on Frame 1 and defer DELETE until the
 *    5.5s Undo window expires (or flush barrier fires). Undo cancels the timer locally with zero
 *    network call, zero duplicate rows, and original list position intact.
 * 4. Smart stock-conflict clamping: on UNAVAILABLE/INSUFFICIENT_STOCK/LIMIT_EXCEEDED, refreshes
 *    the authoritative CartView and clamps to `suggestedQuantity` when the backend provides it.
 * 5. Fail-fast offline guard: refuses to leave stuck optimistic ghosts when `navigator.onLine === false`.
 * 6. Flush barrier: `flush()` bypasses all debounce/Undo timers immediately for Checkout safety.
 */
export function createOptimisticCartQueue(deps: OptimisticQueueDeps) {
  const quantityDebounceMs = deps.quantityDebounceMs ?? DEFAULT_QUANTITY_DEBOUNCE_MS;
  const removeUndoMs = deps.removeUndoMs ?? DEFAULT_REMOVE_UNDO_MS;
  const now = deps.now ?? Date.now;
  const checkOnline =
    deps.isOnline ??
    (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));

  let revision = 0;
  let seqCounter = 0;
  let addCountDelta = 0;
  let overlay: OptimisticOverlayState = EMPTY_OPTIMISTIC_OVERLAY;

  const quantities = new Map<string, PendingQuantityEntry>();
  const removals = new Map<string, PendingRemoveEntry>();

  function emit() {
    revision += 1;
    const lineQuantities: Record<string, number> = {};
    const syncingLineIds: string[] = [];
    let queuedCount = 0;

    for (const [lineId, entry] of quantities) {
      if (!removals.has(lineId)) {
        lineQuantities[lineId] = entry.targetQuantity;
      }
      if (entry.inFlight) syncingLineIds.push(lineId);
      if (entry.timer !== null || entry.dirty) queuedCount += 1;
    }

    const hiddenLineIds: string[] = [];
    for (const [lineId, entry] of removals) {
      hiddenLineIds.push(lineId);
      if (entry.inFlight && !syncingLineIds.includes(lineId)) syncingLineIds.push(lineId);
      if (entry.timer !== null) queuedCount += 1;
    }

    overlay = Object.freeze({
      revision,
      lineQuantities: Object.freeze(lineQuantities),
      hiddenLineIds: Object.freeze(hiddenLineIds),
      addCountDelta,
      syncingLineIds: Object.freeze(syncingLineIds),
      queuedCount,
    });
    deps.onChange(overlay);
  }

  function clearTimer(timer: ReturnType<typeof setTimeout> | null) {
    if (timer !== null) clearTimeout(timer);
  }

  function offlineIssue(): CartIssue {
    return {
      code: 'NETWORK_UNAVAILABLE',
      message: "You're offline. Reconnect to update your bag.",
      recovery: 'refresh',
      retryAt: 0,
    };
  }

  function hasPending(): boolean {
    return quantities.size > 0 || removals.size > 0 || addCountDelta > 0;
  }

  function hasPendingForLine(lineId: string): boolean {
    return quantities.has(lineId) || removals.has(lineId);
  }

  function isLineHidden(lineId: string): boolean {
    return removals.has(lineId);
  }

  /**
   * Optimistically adjust a bag line's quantity on Frame 1 and coalesce outbound PATCH requests.
   * Returns `false` if offline (failing fast with no stuck ghost state).
   */
  function queueQuantity(lineId: string, nextQuantity: number): boolean {
    const safeNext = Math.max(1, Math.trunc(nextQuantity));
    if (!checkOnline()) {
      const error = new StorefrontClientApiError(
        0,
        'NETWORK_UNAVAILABLE',
        "You're offline. Reconnect to update your bag.",
      );
      // Fail fast without firing a duplicate global toast when line UI shows its inline notice.
      if (!deps.onRejection) return false;
      deps.onRejection({
        kind: 'set-quantity',
        lineId,
        attemptedQuantity: safeNext,
        issue: offlineIssue(),
        error,
        retry: async () => {
          queueQuantity(lineId, safeNext);
        },
      });
      return false;
    }

    // If a deferred removal was active for this line, cancel it so the item stays alive.
    const existingRemove = removals.get(lineId);
    if (existingRemove && existingRemove.timer !== null) {
      clearTimer(existingRemove.timer);
      removals.delete(lineId);
    }

    const confirmedLine = deps.getConfirmed()?.lines.find((line) => line.id === lineId);
    const baseline = confirmedLine ? Math.max(1, Math.trunc(Number(confirmedLine.quantity))) : safeNext;
    const seq = ++seqCounter;

    const existing = quantities.get(lineId);
    if (existing) {
      clearTimer(existing.timer);
      existing.targetQuantity = safeNext;
      existing.seq = seq;
      existing.dirty = true;
      existing.timer = setTimeout(() => {
        void dispatchQuantity(lineId);
      }, quantityDebounceMs);
    } else {
      const entry: PendingQuantityEntry = {
        lineId,
        targetQuantity: safeNext,
        baselineQuantity: baseline,
        seq,
        timer: setTimeout(() => {
          void dispatchQuantity(lineId);
        }, quantityDebounceMs),
        inFlight: null,
        dirty: true,
      };
      quantities.set(lineId, entry);
    }

    emit();
    return true;
  }

  const inFlightResults = new Map<Promise<void>, OptimisticFlushResult>();

  async function dispatchQuantity(lineId: string): Promise<OptimisticFlushResult> {
    const entry = quantities.get(lineId);
    if (!entry) return { ok: true };
    clearTimer(entry.timer);
    entry.timer = null;

    // Wait for any prior PATCH on this same line and propagate its failure if no newer edit exists.
    if (entry.inFlight) {
      const priorFlight = entry.inFlight;
      await priorFlight.catch(() => undefined);
      const priorResult = inFlightResults.get(priorFlight);
      const after = quantities.get(lineId);
      if (!after || !after.dirty) return priorResult ?? { ok: true };
      return dispatchQuantity(lineId);
    }

    if (removals.has(lineId)) {
      quantities.delete(lineId);
      emit();
      return { ok: true };
    }

    const sentSeq = entry.seq;
    const targetQuantity = entry.targetQuantity;
    const confirmedLine = deps.getConfirmed()?.lines.find((line) => line.id === lineId);

    // No-op optimization: shopper stepped 2 -> 3 -> 2 before debounce fired!
    if (confirmedLine && Math.trunc(Number(confirmedLine.quantity)) === targetQuantity) {
      quantities.delete(lineId);
      emit();
      return { ok: true };
    }

    if (!checkOnline()) {
      const issue = offlineIssue();
      const error = new StorefrontClientApiError(0, 'NETWORK_UNAVAILABLE', issue.message);
      quantities.delete(lineId);
      emit();
      deps.onRejection?.({
        kind: 'set-quantity',
        lineId,
        attemptedQuantity: targetQuantity,
        issue,
        error,
        retry: async () => {
          queueQuantity(lineId, targetQuantity);
        },
      });
      return { ok: false, issue, lineId, error };
    }

    entry.dirty = false;
    let result: OptimisticFlushResult = { ok: true };

    const task = async () => {
      try {
        await deps.commitQuantity(lineId, targetQuantity);
        const latest = quantities.get(lineId);
        // Ignore stale completion if the user tapped again while this request was in flight.
        if (!latest || latest.seq !== sentSeq) {
          if (latest && latest.dirty && latest.timer === null) {
            latest.inFlight = null;
            result = await dispatchQuantity(lineId);
          }
          return;
        }
        quantities.delete(lineId);
        emit();
      } catch (error) {
        const latest = quantities.get(lineId);
        // A newer tap already superseded this request — do NOT roll back newer user intent.
        if (latest && latest.seq !== sentSeq) {
          if (latest.dirty && latest.timer === null) {
            latest.inFlight = null;
            result = await dispatchQuantity(lineId);
          }
          return;
        }

        const issue = cartIssue(error, now(), true);
        // If a stock/limit error occurred, refresh authoritative cart to read suggestedQuantity.
        if (isStockConflictCode(issue.code, error)) {
          let refreshed: CartView | null = null;
          try {
            refreshed = await deps.refreshCart();
          } catch {
            /* Fall back to existing confirmed state. */
          }
          const suggested = findSuggestedQuantity(refreshed, lineId);
          const clampedQuantity =
            suggested !== undefined && suggested > 0 ? suggested : undefined;
          quantities.delete(lineId);
          emit();

          const clampMessage =
            clampedQuantity !== undefined
              ? `Only ${clampedQuantity} available right now. Your previous quantity was kept.`
              : issue.message;

          deps.onRejection?.({
            kind: 'set-quantity',
            lineId,
            attemptedQuantity: targetQuantity,
            ...(clampedQuantity !== undefined ? { clampedQuantity } : {}),
            issue:
              clampedQuantity !== undefined
                ? { ...issue, message: clampMessage }
                : issue,
            error,
          });
          result = {
            ok: false,
            issue:
              clampedQuantity !== undefined
                ? { ...issue, message: clampMessage }
                : issue,
            lineId,
            ...(clampedQuantity !== undefined ? { clampedQuantity } : {}),
            error,
          };
          return;
        }

        // Transient / 5xx / coordination rollback: restore pre-mutation confirmed value cleanly.
        quantities.delete(lineId);
        emit();
        deps.onRejection?.({
          kind: 'set-quantity',
          lineId,
          attemptedQuantity: targetQuantity,
          issue,
          error,
          retry: async () => {
            queueQuantity(lineId, targetQuantity);
            await dispatchQuantity(lineId);
          },
        });
        result = { ok: false, issue, lineId, error };
      }
    };
    const flight: Promise<void> = task().finally(() => {
      const current = quantities.get(lineId);
      if (current?.inFlight === flight) {
        current.inFlight = null;
        emit();
      }
    });

    entry.inFlight = flight;
    emit();
    await flight;
    return result;
  }

  /**
   * Optimistically remove a bag line on Frame 1 and defer the destructive DELETE until
   * the Undo window expires (or flush barrier commits it).
   * Returns `false` if offline (failing fast with no ghost removal).
   */
  function scheduleRemove(
    lineId: string,
    observed?: Pick<CartView, 'ownerContext' | 'version'>,
    options?: { onForceCommit?: () => void },
  ): boolean {
    if (!checkOnline()) {
      const issue = offlineIssue();
      const error = new StorefrontClientApiError(0, 'NETWORK_UNAVAILABLE', issue.message);
      deps.onRejection?.({
        kind: 'remove',
        lineId,
        issue,
        error,
        retry: async () => {
          if (scheduleRemove(lineId, observed, options)) {
            await dispatchRemove(lineId);
          }
        },
      });
      return false;
    }

    // Cancel any queued quantity edit for this line so it doesn't collide with removal.
    const existingQty = quantities.get(lineId);
    if (existingQty) {
      clearTimer(existingQty.timer);
      existingQty.timer = null;
      existingQty.dirty = false;
      if (!existingQty.inFlight) quantities.delete(lineId);
    }

    const existingRemove = removals.get(lineId);
    if (existingRemove) {
      // Already hidden/pending delete.
      return true;
    }

    const seq = ++seqCounter;
    const entry: PendingRemoveEntry = {
      lineId,
      seq,
      observed,
      timer: setTimeout(() => {
        void dispatchRemove(lineId);
      }, removeUndoMs),
      inFlight: null,
      onForceCommit: options?.onForceCommit,
    };
    removals.set(lineId, entry);
    emit();
    return true;
  }

  /**
   * Undo an optimistically removed line during the Undo window.
   * Returns `true` if the deferred DELETE was canceled before reaching the server
   * (zero race conditions, exact original list position preserved!).
   * Returns `false` if the DELETE is already in flight or completed.
   */
  function undoRemove(lineId: string): boolean {
    const entry = removals.get(lineId);
    if (!entry) return false;
    if (entry.inFlight !== null) return false;
    clearTimer(entry.timer);
    removals.delete(lineId);
    emit();
    return true;
  }

  async function dispatchRemove(lineId: string, forced = false): Promise<OptimisticFlushResult> {
    const entry = removals.get(lineId);
    if (!entry) return { ok: true };
    clearTimer(entry.timer);
    entry.timer = null;
    if (forced && entry.onForceCommit) {
      const callback = entry.onForceCommit;
      entry.onForceCommit = undefined;
      callback();
    }

    if (entry.inFlight) {
      const priorFlight = entry.inFlight;
      await priorFlight.catch(() => undefined);
      return inFlightResults.get(priorFlight) ?? { ok: true };
    }

    // Wait for any already-dispatched quantity PATCH for this line so versions never collide.
    const qtyEntry = quantities.get(lineId);
    if (qtyEntry?.inFlight) {
      await qtyEntry.inFlight.catch(() => undefined);
      quantities.delete(lineId);
    }

    if (!checkOnline()) {
      const issue = offlineIssue();
      const error = new StorefrontClientApiError(0, 'NETWORK_UNAVAILABLE', issue.message);
      removals.delete(lineId);
      emit();
      deps.onRejection?.({
        kind: 'remove',
        lineId,
        issue,
        error,
        retry: async () => {
          if (scheduleRemove(lineId, entry.observed)) {
            await dispatchRemove(lineId);
          }
        },
      });
      return { ok: false, issue, lineId, error };
    }

    const latestConfirmed = deps.getConfirmed();
    // Use the latest confirmed version if available so a prior settled edit to another line
    // doesn't cause a spurious STALE_VERSION rejection when the Undo window expires.
    const commitObserved =
      latestConfirmed &&
      (!entry.observed || latestConfirmed.ownerContext === entry.observed.ownerContext)
        ? { ownerContext: latestConfirmed.ownerContext, version: latestConfirmed.version }
        : entry.observed;

    let result: OptimisticFlushResult = { ok: true };
    const task = async () => {
      try {
        await deps.commitRemove(lineId, commitObserved);
        removals.delete(lineId);
        emit();
      } catch (error) {
        const issue = cartIssue(error, now(), true);
        // Line may already be gone on server (404) — treat as converged cleanly.
        if (error instanceof StorefrontClientApiError && error.status === 404) {
          removals.delete(lineId);
          emit();
          return;
        }
        // Roll back hidden line so item reappears in its original position.
        removals.delete(lineId);
        emit();
        deps.onRejection?.({
          kind: 'remove',
          lineId,
          issue,
          error,
          retry: async () => {
            if (scheduleRemove(lineId)) {
              await dispatchRemove(lineId);
            }
          },
        });
        result = { ok: false, issue, lineId, error };
      }
    };
    const flight: Promise<void> = task().finally(() => {
      inFlightResults.set(flight, result);
      const current = removals.get(lineId);
      if (current?.inFlight === flight) {
        current.inFlight = null;
        emit();
      }
    });

    entry.inFlight = flight;
    emit();
    await flight;
    inFlightResults.delete(flight);
    return result;
  }

  /**
   * Optimistically bump the global bag badge count while an Add-to-Bag request is in flight.
   * Returns a release function that must be called when the request settles (success or error).
   */
  function trackOptimisticAdd(quantity: number): () => void {
    const delta = Math.max(1, Math.trunc(quantity));
    addCountDelta += delta;
    emit();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      addCountDelta = Math.max(0, addCountDelta - delta);
      emit();
    };
  }

  /**
   * Checkout Flush Barrier:
   * Immediately bypasses all debounce and Undo timers, dispatches every pending quantity PATCH
   * and deferred DELETE sequentially (avoiding cart version collisions), and returns the first
   * failure if any mutation failed so Checkout can halt cleanly.
   */
  async function flush(): Promise<OptimisticFlushResult> {
    const qtyIds = [...quantities.keys()];
    const removeIds = [...removals.keys()];

    // Cancel all timers immediately so nothing fires redundantly while flushing.
    for (const id of qtyIds) {
      const entry = quantities.get(id);
      if (entry) {
        clearTimer(entry.timer);
        entry.timer = null;
      }
    }
    for (const id of removeIds) {
      const entry = removals.get(id);
      if (entry) {
        clearTimer(entry.timer);
        entry.timer = null;
        if (entry.onForceCommit) {
          const callback = entry.onForceCommit;
          entry.onForceCommit = undefined;
          callback();
        }
      }
    }
    if (qtyIds.length || removeIds.length) emit();

    // Flush quantity edits first (skipping lines queued for removal).
    for (const id of qtyIds) {
      if (removals.has(id)) continue;
      const res = await dispatchQuantity(id);
      if (!res.ok) return res;
    }

    // Then commit deferred removals.
    for (const id of removeIds) {
      const res = await dispatchRemove(id, true);
      if (!res.ok) return res;
    }

    // Finally check if any quantity edit snuck in during flush.
    if (quantities.size > 0 || removals.size > 0) {
      const remainingQty = [...quantities.keys()].filter((id) => !removals.has(id));
      for (const id of remainingQty) {
        const res = await dispatchQuantity(id);
        if (!res.ok) return res;
      }
    }

    return { ok: true };
  }

  /** Clear all local optimistic overlays and timers (used on owner transition / reset / clear). */
  function reset() {
    for (const entry of quantities.values()) clearTimer(entry.timer);
    for (const entry of removals.values()) clearTimer(entry.timer);
    quantities.clear();
    removals.clear();
    addCountDelta = 0;
    if (
      overlay.addCountDelta !== 0 ||
      overlay.hiddenLineIds.length > 0 ||
      Object.keys(overlay.lineQuantities).length > 0 ||
      overlay.syncingLineIds.length > 0 ||
      overlay.queuedCount > 0
    ) {
      emit();
    }
  }

  /** Helper wrapping an offline error check for callers outside the queue. */
  function assertOnline(): void {
    if (!checkOnline()) {
      throw new CartCoordinationError(
        'REVIEW_REQUIRED',
        "You're offline. Reconnect to update your bag.",
      );
    }
  }

  return {
    getSnapshot: () => overlay,
    hasPending,
    hasPendingForLine,
    isLineHidden,
    queueQuantity,
    scheduleRemove,
    undoRemove,
    dispatchRemove,
    dispatchQuantity,
    trackOptimisticAdd,
    flush,
    reset,
    assertOnline,
  };
}

export type OptimisticCartQueue = ReturnType<typeof createOptimisticCartQueue>;
