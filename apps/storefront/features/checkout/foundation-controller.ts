import type { createQuoteWorkflow } from './quote-workflow';
import type { quoteApi } from './quote-api';
import type { QuoteScope } from './quote-types';
import type { createPlacementWorkflow } from './placement-workflow';
import type { placementApi } from './placement-api';
import type { createOrderPaymentWorkflow } from './order-payment-workflow';
import type { orderPaymentApi } from './order-payment-api';
import type { CheckoutPlacementMethod, SubmitCheckoutPaymentClaimDto } from '@maevelle/contracts';
import { EMPTY_PLACEMENT, placementLocked } from './placement-types';
import { EMPTY_ORDER_PAYMENT } from './order-payment-types';
import { usableTerms } from './placement-eligibility';
import { StorefrontClientApiError } from '@/lib/api/client/http';
import { invalidateShopperSessionCache } from '@/lib/auth/shopper-session';
import { createDeliveryWorkflow, type DeliveryScope } from './delivery-workflow';
import type { deliveryApi } from './delivery-api';
import type {
  CheckoutDraftDto,
  CheckoutSourceDto,
  UpdateCheckoutDraftDto,
} from '@maevelle/contracts';
import type { reviewApi } from './foundation-api';
import { reviewIssue } from './foundation-errors';
import {
  EMPTY_REVIEW,
  type CatalogReferences,
  type ReviewIntent,
  type ReviewOwner,
  type ReviewSnapshot,
} from './foundation-types';
import { ownerPartition, type ReviewJournal } from './foundation-journal';

interface Dependencies {
  api: Omit<typeof reviewApi, 'revokeAll'> & Partial<Pick<typeof reviewApi, 'revokeAll'>>;
  deliveryApi?: typeof deliveryApi;
  quoteApi?: typeof quoteApi;
  placementApi?: typeof placementApi;
  orderPaymentApi?: typeof orderPaymentApi;
  journal: ReviewJournal;
  resolveOwner(signal: AbortSignal): Promise<string | null>;
  observeInitiated?: (draft: CheckoutDraftDto) => void;
  uuid?: () => string;
  now?: () => number;
}
/** One server projection plus an immutable pending command. Identity hints invalidate both views. */
export function createReviewController(deps: Dependencies) {
  const now = deps.now ?? Date.now,
    uuid = deps.uuid ?? (() => crypto.randomUUID());
  let state: ReviewSnapshot = EMPTY_REVIEW,
    generation = 0,
    abort = new AbortController(),
    part: string | undefined,
    held = false;
  let running: Promise<unknown> | null = null;
  type TaskKind = 'source' | 'delivery' | 'quote' | 'placement';
  let runningKind: TaskKind = 'source';
  const listeners = new Set<() => void>();
  function publish(patch: Partial<ReviewSnapshot>) {
    state = { ...state, ...patch, persisted: deps.journal.healthy() };
    const terms = state.placement.terms;
    if (terms && !usableTerms(state, terms, now()))
      state = { ...state, placement: { ...state.placement, terms: null } };
    listeners.forEach((fn) => fn());
  }
  function invalidate(hold = false) {
    held = hold;
    generation++;
    abort.abort();
    abort = new AbortController();
    part = undefined;
    running = null;
    state = { ...EMPTY_REVIEW, phase: 'checking', persisted: deps.journal.healthy() };
    listeners.forEach((fn) => fn());
  }
  function assertCurrent(epoch: number) {
    if (epoch !== generation || held) throw new Error('Shopper changed');
  }
  async function identify(epoch: number) {
    if (held) throw new Error('Shopper transition in progress');
    const value = await deps.resolveOwner(abort.signal);
    assertCurrent(epoch);
    const next = value ?? 'guest';
    if (part !== undefined && part !== next) {
      invalidate();
      throw new Error('Shopper changed');
    }
    part = next;
    // Only surface a guest candidate when the signed-in shopper does NOT already
    // have an active account draft, so switching tabs, loading delivery, or starting
    // Buy Now never resurrects an unrelated guest checkout banner.
    const nextGuestCandidate =
      next !== 'guest' && !state.draft ? (deps.journal.reference('guest') ?? null) : null;
    publish({
      partition: next,
      guestCandidate: nextGuestCandidate,
    });
    return next;
  }
  function authority(current: string, context = deps.journal.context()): ReviewOwner {
    if (current !== 'guest') return { kind: 'ACCOUNT', partition: current };
    if (!context) throw new Error('Establish a guest review explicitly.');
    return { kind: 'GUEST', context };
  }
  async function accept(
    value: CheckoutDraftDto,
    epoch: number,
    current: string,
    owner: ReviewOwner,
    handles: CatalogReferences,
  ) {
    assertCurrent(epoch);
    const verified = await identify(epoch);
    assertCurrent(epoch);
    if (verified !== current || value.ownerKind !== owner.kind) throw new Error('Shopper changed');
    deps.journal.save({
      partition: current,
      ...(owner.kind === 'GUEST' ? { context: owner.context } : {}),
      id: value.id,
      revision: value.revision,
      sourceKind: value.source.kind,
      handles,
      savedAt: now(),
    });
    deps.journal.finish(current);
    const attempted = deps.journal
      .references(current)
      .find((ref) => ref.id === value.id)?.placementAttempted;
    publish({
      ...(state.draft?.id !== value.id
        ? {
            delivery: EMPTY_REVIEW.delivery,
            quote: EMPTY_REVIEW.quote,
            placement: attempted
              ? { ...EMPTY_PLACEMENT, committedConflict: true }
              : EMPTY_PLACEMENT,
            deliveryEditing: false,
          }
        : { quote: { ...state.quote, observedRevision: null } }),
      draft: value,
      handles,
      pending: null,
      issue: null,
      phase: 'ready',
      guestCandidate: owner.kind === 'ACCOUNT' ? null : state.guestCandidate,
    });
    return value;
  }
  async function execute(intent: ReviewIntent, epoch: number) {
    const current = ownerPartition(intent.owner);
    if ((await identify(epoch)) !== current) throw new Error('Shopper changed');
    deps.journal.put(intent);
    publish({ pending: intent, issue: null, phase: 'pending' });
    let value: CheckoutDraftDto;
    try {
      value = await deps.api.mutate(intent, abort.signal);
    } catch (error) {
      if (
        epoch === generation &&
        error instanceof StorefrontClientApiError &&
        error.code === 'OWNER_CHANGED'
      ) {
        invalidateShopperSessionCache();
      }
      if (
        epoch === generation &&
        error instanceof StorefrontClientApiError &&
        ([400, 401, 403, 404, 410, 413, 415].includes(error.status) ||
          (error.status === 409 &&
            [
              'SOURCE_CHANGED',
              'STALE_REVISION',
              'DRAFT_LIMIT',
              'GUEST_CONTEXT_LIMIT',
              'OWNER_CHANGED',
            ].includes(error.code)) ||
          (error.status === 422 &&
            (error.code === 'SOURCE_INELIGIBLE' ||
              error.code === 'VALIDATION_FAILED' ||
              error.code === 'VARIANT_UNAVAILABLE' ||
              error.code === 'INSUFFICIENT_STOCK'))) &&
        deps.journal.pending(current)?.key === intent.key
      ) {
        // The API definitively rejected this request; clear pending so the shopper is never trapped.
        deps.journal.finish(current);
        publish({ pending: null });
      }
      throw error;
    }
    const accepted = await accept(value, epoch, current, intent.owner, intent.handles);
    if (intent.kind === 'adopt') deps.journal.removeReference('guest', intent.id);
    return accepted;
  }
  function task<T>(
    run: (epoch: number) => Promise<T>,
    report = true,
    kind: TaskKind = 'source',
  ): Promise<T> {
    if (running)
      return runningKind === kind
        ? (running as Promise<T>)
        : Promise.reject(new Error('Another checkout request is running.'));
    runningKind = kind;
    const epoch = generation;
    const job = run(epoch)
      .catch((error) => {
        if (report && epoch === generation && !held)
          publish({ phase: 'error', issue: reviewIssue(error, now()) });
        throw error;
      })
      .finally(() => {
        if (running === job) running = null;
      });
    running = job;
    return job;
  }
  function suspend() {
    generation++;
    abort.abort();
    abort = new AbortController();
    running = null;
    held = true;
    // Soft-suspend preserves orderPayment.data (so ManualClaimForm never wipes typed
    // TrxID/mobile on app switch) and receipt/status until resume() confirms whether
    // authority actually changed.
    publish({
      suspended: true,
      phase: 'checking',
      placement: {
        ...state.placement,
        phase: state.placement.pending ? 'unknown' : state.placement.phase,
        terms: null,
      },
      quote: {
        ...state.quote,
        observedRevision: null,
        ...(state.quote.pending
          ? {
              phase: 'unknown' as const,
              issue: state.quote.issue ?? {
                code: 'UNKNOWN_OUTCOME',
                message: 'Check your session, then retry the same evaluation request.',
                retryable: true,
                retryAt: now(),
              },
            }
          : {}),
      },
      delivery: state.delivery.pending
        ? {
            ...state.delivery,
            phase: 'unknown',
            issue: state.delivery.issue ?? {
              code: 'UNKNOWN_OUTCOME',
              message:
                'The result is uncertain. Retry the same request after your session is checked.',
              retryable: true,
              retryAt: now(),
            },
          }
        : state.delivery,
      orderPayment: state.orderPayment.pendingClaim
        ? {
            ...state.orderPayment,
            phase: 'error',
            issue: state.orderPayment.issue ?? {
              code: 'UNKNOWN_OUTCOME',
              message: 'Check your session, then retry the same payment claim.',
              retryable: true,
              retryAt: now(),
            },
          }
        : state.orderPayment,
    });
  }
  function resume() {
    held = false;
    return task(async (epoch) => {
      try {
        const current = await identify(epoch);
        if (state.draft) {
          const ref = deps.journal.references(current).find((r) => r.id === state.draft?.id);
          const owner = authority(current, ref?.context);
          const fresh = await deps.api.read(state.draft.id, owner, abort.signal);
          if ((await identify(epoch)) !== current) throw new Error('Shopper changed');
          assertCurrent(epoch);
          saveDraft(fresh, owner, current);
        }
        publish({ suspended: false, phase: 'ready', issue: null });
      } catch (error) {
        if (epoch === generation) {
          if (error instanceof StorefrontClientApiError && [401, 403, 404].includes(error.status))
            invalidate();
          publish({ phase: 'error', issue: reviewIssue(error, now()) });
        }
        throw error;
      }
    }, false);
  }
  function pendingBlockerMessage() {
    if (state.placement.pending) return 'Check your pending order request first.';
    if (state.quote.pending) return 'Recover the pending order total request first.';
    if (state.delivery.pending) return 'Recover the pending delivery request first.';
    return 'Recover the pending checkout request first.';
  }
  async function restore(epoch: number, selectedId?: string) {
    if (state.delivery.pending || state.quote.pending || state.placement.pending)
      throw new Error(pendingBlockerMessage());
    publish({
      phase: 'checking',
      draft: null,
      delivery: EMPTY_REVIEW.delivery,
      quote: EMPTY_REVIEW.quote,
      placement: EMPTY_PLACEMENT,
      orderPayment: EMPTY_ORDER_PAYMENT,
      deliveryEditing: false,
      issue: null,
    });
    const current = await identify(epoch);
    if (state.delivery.pending || state.quote.pending)
      throw new Error(pendingBlockerMessage());
    const pending = deps.journal.pending(current);
    const ref = selectedId
      ? deps.journal.references(current).find((v) => v.id === selectedId)
      : deps.journal.reference(current);
    // Never silently resubmit on render, reload, focus or identity change.
    if (pending) {
      publish({ pending, phase: 'ready', handles: pending.handles });
      return null;
    }
    if (!ref?.id) {
      publish({ phase: 'ready', draft: null });
      return null;
    }
    const owner = authority(current, ref.context);
    let value: CheckoutDraftDto;
    try {
      value = await deps.api.read(ref.id, owner, abort.signal);
    } catch (error) {
      // Prune dead 404/410 references so shoppers aren't stranded on a deleted draft.
      if (
        epoch === generation &&
        error instanceof StorefrontClientApiError &&
        [404, 410].includes(error.status)
      ) {
        deps.journal.removeReference(current, ref.id);
      }
      throw error;
    }
    return accept(value, epoch, current, owner, ref.handles);
  }
  function saveDraft(value: CheckoutDraftDto, owner: ReviewOwner, current: string) {
    deps.journal.save({
      partition: current,
      ...(owner.kind === 'GUEST' ? { context: owner.context } : {}),
      id: value.id,
      revision: value.revision,
      handles: state.handles,
      savedAt: now(),
    });
    const changed =
      state.draft?.revision !== value.revision ||
      state.draft.status !== value.status ||
      state.draft.currency !== value.currency;
    publish({
      draft: value,
      ...(changed ? { quote: { ...state.quote, observedRevision: null } } : {}),
    });
  }
  function runPrivate<T>(
    section: Exclude<TaskKind, 'source'>,
    action: (scope: DeliveryScope & QuoteScope) => Promise<T>,
    wait = false,
  ): Promise<T> {
    if (running && wait) {
      const epoch = generation;
      return running
        .catch(() => undefined)
        .then(() => {
          assertCurrent(epoch);
          return runPrivate(section, action, true);
        });
    }
    if (running) return Promise.reject(new Error('A checkout request is already running.'));
    if (section !== 'placement' && placementLocked(state.placement))
      return Promise.reject(new Error('Check your order request first.'));
    if (
      (section !== 'delivery' && state.delivery.pending) ||
      (section !== 'quote' && state.quote.pending)
    )
      return Promise.reject(new Error('Recover the other pending private request first.'));
    return task(
      async (epoch) => {
        let current: string;
        try {
          current = await identify(epoch);
        } catch (error) {
          if (section === 'placement' && epoch === generation && !held) {
            const p = state.placement;
            const denied =
              error instanceof StorefrontClientApiError && [401, 403].includes(error.status);
            if (denied) invalidate();
            const message = denied
              ? 'Secure order access is unavailable to this session. If you placed an order, it may still exist.'
              : 'Your session could not be checked. Reconnect and check your order again.';
            publish({
              placement: {
                ...state.placement,
                terms: null,
                receipt: null,
                status: null,
                committedConflict: !denied && (p.committedConflict || !!p.receipt),
                phase: state.placement.pending ? 'unknown' : 'rejected',
                issue: {
                  code: denied ? 'SESSION_EXPIRED' : 'UNAVAILABLE',
                  message,
                  retryable: !denied,
                  retryAt: now(),
                },
              },
              ...(denied
                ? {
                    phase: 'error' as const,
                    issue: { code: 'SESSION_EXPIRED', message, retryable: false, retryAt: now() },
                  }
                : {}),
            });
          }
          throw error;
        }
        if (!state.draft || state.pending) throw new Error('Restore the current review first.');
        const draft = state.draft;
        const ref = deps.journal.references(current).find((r) => r.id === draft.id);
        const owner = authority(current, ref?.context);
        const verify = async () => {
          if ((await identify(epoch)) !== current) throw new Error('Shopper changed');
          assertCurrent(epoch);
          if (state.draft?.id !== draft.id) throw new Error('Checkout changed');
        };
        const scope: DeliveryScope & QuoteScope = {
          owner,
          draft,
          signal: abort.signal,
          current: () => epoch === generation && !held && state.draft?.id === draft.id,
          verify,
          revokeView: () => {
            invalidate();
            publish({
              phase: 'error',
              issue:
                section === 'placement'
                  ? {
                      code: 'SESSION_EXPIRED',
                      message:
                        'Secure order access is unavailable to this session. If you placed an order, it may still exist.',
                      retryable: false,
                      retryAt: now(),
                    }
                  : reviewIssue(new Error('Your session changed.'), now()),
            });
          },
          accept: (value) => {
            assertCurrent(epoch);
            if (value.draftId !== draft.id) throw new Error('Checkout changed');
            saveDraft(
              { ...state.draft!, revision: value.revision, status: value.draftStatus },
              owner,
              current,
            );
          },
          restoreDraft: async () => {
            const fresh = await deps.api.read(draft.id, owner, abort.signal);
            await verify();
            if (fresh.id !== draft.id || fresh.ownerKind !== owner.kind)
              throw new Error('Checkout changed');
            saveDraft(fresh, owner, current);
            return fresh;
          },
        };
        return action(scope);
      },
      false,
      section,
    );
  }
  const delivery = createDeliveryWorkflow({
    ...(deps.deliveryApi ? { api: deps.deliveryApi } : {}),
    get: () => state.delivery,
    publish: (patch) => {
      if (patch.confirmed?.delivery && part && state.draft) {
        deps.journal.markDeliverySaved(part, state.draft.id);
      }
      const changed =
        patch.phase === 'saving' ||
        (patch.confirmed !== undefined &&
          JSON.stringify({ ...patch.confirmed, revision: null }) !==
            JSON.stringify({ ...state.delivery.confirmed, revision: null }));
      publish({
        delivery: { ...state.delivery, ...patch },
        ...(changed ? { quote: { ...state.quote, observedRevision: null } } : {}),
      });
    },
    now,
    uuid,
    run: (action, wait) => runPrivate('delivery', action, wait),
  });
  let quoteWorkflow: ReturnType<typeof createQuoteWorkflow> | undefined;
  async function quoteAction<T>(
    action: (workflow: ReturnType<typeof createQuoteWorkflow>) => T,
  ): Promise<Awaited<T>> {
    const epoch = generation;
    const workflow = await loadQuote();
    assertCurrent(epoch);
    return await action(workflow);
  }
  async function loadQuote() {
    if (quoteWorkflow) return quoteWorkflow;
    const { createQuoteWorkflow } = await import('./quote-workflow');
    return (quoteWorkflow ??= createQuoteWorkflow({
      ...(deps.quoteApi ? { api: deps.quoteApi } : {}),
      get: () => state.quote,
      publish: (patch) => publish({ quote: { ...state.quote, ...patch } }),
      now,
      uuid,
      canCreate: () =>
        !state.deliveryEditing &&
        !state.draft?.sourceReviewRequired &&
        state.delivery.phase === 'ready' &&
        !state.delivery.confirmed?.reviewRequired &&
        !!state.delivery.confirmed?.delivery,
      run: (action, wait) => runPrivate('quote', action, wait),
    }));
  }
  const quote = {
    refresh: () => quoteAction((q) => q.refresh()),
    create: (codes: readonly string[] = []) => quoteAction((q) => q.create(codes)),
    acknowledge: () => quoteAction((q) => q.acknowledge()),
    retry: () => quoteAction((q) => q.retry()),
    reviewConflict: () => quoteAction((q) => q.reviewConflict()),
    previous: () => quoteAction((q) => q.previous()),
  };
  let placementWorkflow: ReturnType<typeof createPlacementWorkflow> | undefined;
  async function placementAction<T>(
    action: (workflow: ReturnType<typeof createPlacementWorkflow>) => Promise<T>,
  ) {
    const epoch = generation;
    const { createPlacementWorkflow } = await import('./placement-workflow');
    assertCurrent(epoch);
    placementWorkflow ??= createPlacementWorkflow({
      ...(deps.placementApi ? { api: deps.placementApi } : {}),
      get: () => state,
      publish: (patch) => {
        if (part && state.draft) {
          if (patch.phase === 'placing') deps.journal.markPlacement(part, state.draft.id, true);
          if (state.placement.pending && (patch.phase === 'review' || patch.phase === 'blocked'))
            deps.journal.markPlacement(part, state.draft.id, false);
        }
        publish({ placement: { ...state.placement, ...patch } });
      },
      now,
      uuid,
      run: (action) => runPrivate('placement', action),
    });
    return action(placementWorkflow);
  }
  const placement = {
    check: (method: CheckoutPlacementMethod) => placementAction((p) => p.check(method)),
    submit: (fingerprint: string) => placementAction((p) => p.submit(fingerprint)),
    retry: () => placementAction((p) => p.retry()),
    status: () => placementAction((p) => p.status()),
    clearTerms: () => {
      if (!placementLocked(state.placement))
        publish({ placement: { ...state.placement, terms: null } });
    },
  };
  let orderPaymentWorkflow: ReturnType<typeof createOrderPaymentWorkflow> | undefined;
  async function orderPaymentAction<T>(
    action: (workflow: ReturnType<typeof createOrderPaymentWorkflow>) => Promise<T>,
  ) {
    const epoch = generation;
    const { createOrderPaymentWorkflow } = await import('./order-payment-workflow');
    assertCurrent(epoch);
    orderPaymentWorkflow ??= createOrderPaymentWorkflow({
      ...(deps.orderPaymentApi ? { api: deps.orderPaymentApi } : {}),
      get: () => state,
      publish: (patch) => publish({ orderPayment: { ...state.orderPayment, ...patch } }),
      now,
      uuid,
      run: (action, wait) => runPrivate('placement', action, wait),
    });
    return action(orderPaymentWorkflow);
  }
  const orderPayment = {
    read: () => orderPaymentAction((p) => p.read()),
    submit: (input: SubmitCheckoutPaymentClaimDto) => orderPaymentAction((p) => p.submit(input)),
    retry: () => orderPaymentAction((p) => p.retry()),
    recover: (key: string) => orderPaymentAction((p) => p.recover(key)),
    clearIssue: () =>
      orderPaymentAction((p) => {
        p.clearIssue();
        return Promise.resolve();
      }),
  };
  return {
    getSnapshot: () => state,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    invalidate,
    delivery,
    quote,
    placement,
    orderPayment,
    deliveryEditing: (value: boolean) => publish({ deliveryEditing: value }),
    suspend,
    resume,
    checkOwner: () => {
      suspend();
      return resume();
    },
    refresh: (id?: string) => task((epoch) => restore(epoch, id)),
    async initiate(source: CheckoutSourceDto, handles: CatalogReferences = {}) {
      // Existing uncertain intent is never replaced by a fresh key/payload.
      return task(async (epoch) => {
        if (state.delivery.pending || state.quote.pending || placementLocked(state.placement))
          throw new Error(pendingBlockerMessage());
        const current = await identify(epoch),
          previous = deps.journal.pending(current);
        if (previous) {
          publish({ pending: previous, handles: previous.handles, phase: 'ready' });
          return null;
        }
        if (current === 'guest' && !deps.journal.context()) {
          const session = await deps.api.establish(abort.signal);
          assertCurrent(epoch);
          if ((await identify(epoch)) !== current) throw new Error('Shopper changed');
          deps.journal.setContext(session.id);
        }
        const draft = await execute(
          {
            kind: 'create',
            key: uuid(),
            owner: authority(current),
            source,
            handles,
            createdAt: now(),
          },
          epoch,
        );
        // When a signed-in shopper explicitly starts a new checkout (e.g., Buy now),
        // dismiss any stale guest draft reference so it never interrupts the new flow.
        if (current !== 'guest') {
          const staleGuest = deps.journal.reference('guest');
          if (staleGuest?.id) deps.journal.removeReference('guest', staleGuest.id);
        }
        try {
          deps.observeInitiated?.(draft);
        } catch {
          // Optional measurement cannot change an accepted review.
        }
        return draft;
      });
    },
    retry: () => {
      if (state.issue && now() < state.issue.retryAt)
        return Promise.reject(new Error('Wait before retrying.'));
      return task(async (epoch) => {
        const current = await identify(epoch),
          intent = deps.journal.pending(current);
        if (!intent) return restore(epoch);
        return execute(intent, epoch);
      });
    },
    update: (change: UpdateCheckoutDraftDto, handles = state.handles) =>
      task(async (epoch) => {
        const current = await identify(epoch);
        if (
          deps.journal.pending(current) ||
          state.delivery.pending ||
          state.quote.pending ||
          placementLocked(state.placement)
        )
          throw new Error('Recover the pending request first.');
        const value = state.draft;
        if (!value) throw new Error('Restore the review first.');
        return execute(
          {
            kind: 'update',
            id: value.id,
            change,
            key: uuid(),
            owner: authority(current),
            handles,
            createdAt: now(),
          },
          epoch,
        );
      }),
    adopt: () =>
      task(async (epoch) => {
        const current = await identify(epoch),
          guest = deps.journal.reference('guest');
        if (current === 'guest' || !guest?.id || !guest.context || !guest.revision)
          throw new Error('Sign in and restore the guest review first.');
        if (
          deps.journal.pending(current) ||
          state.delivery.pending ||
          state.quote.pending ||
          placementLocked(state.placement)
        )
          throw new Error('Recover the pending request first.');
        return execute(
          {
            kind: 'adopt',
            id: guest.id,
            revision: guest.revision,
            guestContext: guest.context,
            key: uuid(),
            owner: authority(current),
            handles: guest.handles,
            createdAt: now(),
          },
          epoch,
        );
      }),
    dismissGuestCandidate: () => {
      const candidate = state.guestCandidate ?? deps.journal.reference('guest');
      if (candidate?.id) deps.journal.removeReference('guest', candidate.id);
      publish({ guestCandidate: null });
    },
    stopRecovering: (options?: { clearPrivatePending?: boolean }) => {
      const target = part ?? state.partition;
      if (target) deps.journal.finish(target);
      publish({
        pending: null,
        issue: null,
        phase: 'ready',
        ...(options?.clearPrivatePending && !state.placement.pending
          ? {
              delivery: { ...state.delivery, pending: null, issue: null, phase: 'idle' as const },
              quote: { ...state.quote, pending: null, issue: null, phase: 'idle' as const },
            }
          : {}),
      });
    },
    revokeAllGuestSessions: () =>
      task(async (epoch) => {
        if (state.placement.pending) throw new Error('Check your order request first.');
        if (deps.api.revokeAll) {
          await deps.api.revokeAll(abort.signal);
        }
        assertCurrent(epoch);
        deps.journal.forgetGuest();
        publish({
          draft: null,
          delivery: EMPTY_REVIEW.delivery,
          quote: EMPTY_REVIEW.quote,
          placement: EMPTY_PLACEMENT,
          deliveryEditing: false,
          pending: null,
          issue: null,
          phase: 'ready',
        });
      }),
    forgetAccount: (partition?: string) => {
      deps.journal.forgetAccount(partition);
    },
    revoke: () =>
      task(async (epoch) => {
        if (state.placement.pending) throw new Error('Check your order request first.');
        const current = await identify(epoch),
          owner = authority(current);
        if (owner.kind !== 'GUEST') throw new Error('Only a guest session can be ended here.');
        const result = await deps.api.revoke(owner, abort.signal);
        assertCurrent(epoch);
        if (result.revoked !== true) throw new Error('Guest session was not revoked.');
        deps.journal.forgetGuest();
        publish({
          draft: null,
          delivery: EMPTY_REVIEW.delivery,
          quote: EMPTY_REVIEW.quote,
          placement: EMPTY_PLACEMENT,
          deliveryEditing: false,
          pending: null,
          phase: 'ready',
        });
      }),
    startNewGuest: () => {
      if (state.placement.pending) return;
      invalidate();
      deps.journal.forgetGuest();
      publish({ phase: 'ready' });
    },
  };
}
export type ReviewController = ReturnType<typeof createReviewController>;
