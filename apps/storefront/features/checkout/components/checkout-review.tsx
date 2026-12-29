'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  checkoutDeliveryAreas,
  type CheckoutDeliveryInput,
  type ShopperProfile,
} from '@maevelle/contracts';
import { Container } from '@/components/layout/container';
import { setCheckoutBackTarget } from '@/components/layout/checkout-back-link';
import { MotionChevron, MotionCollapse, RollingNumber } from '@/components/motion/storefront-motion';
import { TopProgressActivity } from '@/components/navigation/navigation-progress-store';
import { Button } from '@/components/ui/button';
import {
  ChatCheckIcon,
  ChevronDownIcon,
  ClockIcon,
  RotateCcwIcon,
  ShieldCheckIcon,
  VerifiedIcon,
} from '@/components/ui/icons';
import { Notice } from '@/components/ui/notice';
import { InlineTokenSkeleton, NumericValueSlot } from '@/components/ui/inline-token-skeleton';
import { accountReadCache } from '@/features/account/account-read-cache';
import { profileRequest } from '@/features/account/profile/profile-api';
import { openStorefrontChat } from '@/features/chat/page-context';
import { cartStore } from '@/features/cart/browser-runtime';
import {
  buildContactPrefillFromProfile,
  findUsableDefaultSavedAddress,
  hasCompleteContact,
  resolveSignedInLandingStep,
} from '../signed-in-checkout';
import { formatExactMoney } from '@/lib/format/exact-money';
import { formatMoney } from '@/lib/format/money';
import {
  checkoutDeliveryDraftKey,
  clearCheckoutDeliveryDraft,
  clearPartitionCheckoutDeliveryDrafts,
  createDebouncedDraftWriter,
  readCheckoutDeliveryDraft,
} from '../delivery-draft';
import { getCheckoutDeliveryRates } from '../delivery-api';
import { CheckoutEmptyState } from './checkout-empty-state';
import { CheckoutRecoveryCard } from './checkout-recovery-card';
import { CheckoutSkeleton } from './checkout-skeleton';
import { reviewActions, useReviewSnapshot } from '../foundation-runtime';
import { blankDelivery } from './delivery-fields';
import { DeliveryPanel } from './delivery-panel';
import { ReviewItems } from './review-items';
import { QuotePanel } from './quote-panel';
import { useReviewCatalog } from '../use-review-catalog';
import { PlacementPanel } from './placement-panel';
import { PlacementConfirmation } from './placement-confirmation';
import { placementBusy } from '../placement-types';
import { CheckoutStepper, type CheckoutStepId } from './checkout-stepper';
import { CheckoutStepAccount } from './checkout-step-account';
import { CheckoutStepSummaryChip } from './checkout-step-summary-chip';
import { useKeyboardOpen } from '@/components/ui/keyboard-viewport-observer';
import { isEditableTextElement } from '@/lib/forms/mobile-form-utils';
import { useCheckoutAvailability } from '../use-checkout-availability';

const stepOrder: Record<CheckoutStepId, number> = { account: 0, delivery: 1, payment: 2 };

function paymentAssuranceLabel(methods: readonly string[]): string {
  const hasCod = methods.includes('COD');
  const hasBkash = methods.includes('BKASH_MANUAL');
  const hasNagad = methods.includes('NAGAD_MANUAL');
  const names: string[] = [];
  if (hasCod) names.push('COD');
  if (hasBkash) names.push('bKash');
  if (hasNagad) names.push('Nagad');
  if (names.length === 0) return 'Secure payments';
  if (names.length === 1) return names[0] === 'COD' ? 'Cash on Delivery' : names[0]!;
  if (names.length === 2) return `${names[0]} & ${names[1]}`;
  return `${names[0]}, ${names[1]} & ${names[2]}`;
}

const noCatalogReferences = {};

function readInitialContact(
  partition: string | null,
  draftId: string | undefined,
): CheckoutDeliveryInput {
  return readCheckoutDeliveryDraft(checkoutDeliveryDraftKey(partition, draftId)) ?? blankDelivery;
}

function CheckoutTrustStrip({ methods }: { readonly methods: readonly string[] }) {
  return (
    <div className="space-y-3 pt-1">
      <ul
        aria-label="Shopping assurances"
        className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 px-2 text-caption text-on-surface-variant"
      >
        <li className="inline-flex items-center gap-1.5">
          <ShieldCheckIcon aria-hidden="true" size={14} className="text-primary" />
          <span>{paymentAssuranceLabel(methods)}</span>
        </li>
        <li className="inline-flex items-center gap-1.5">
          <RotateCcwIcon aria-hidden="true" size={13} className="text-primary" />
          <span>7-day exchange</span>
        </li>
        <li className="inline-flex items-center gap-1.5">
          <VerifiedIcon aria-hidden="true" size={14} className="text-primary" />
          <span>Quality checked</span>
        </li>
      </ul>

      <div className="hidden justify-center lg:flex">
        <button
          type="button"
          onClick={() => openStorefrontChat()}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-caption font-medium text-on-surface-variant transition-colors duration-150 hover:bg-surface-container-low hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <ChatCheckIcon aria-hidden="true" size={14} className="text-primary" />
          <span>Questions? Chat with us live</span>
        </button>
      </div>
    </div>
  );
}

export function CheckoutReview() {
  const state = useReviewSnapshot(),
    router = useRouter();
  const orderStage = Boolean(
    state.placement.pending ||
    state.placement.receipt ||
    state.placement.committedConflict ||
    state.draft?.status === 'COMMITTED',
  );
  const catalog = useReviewCatalog(orderStage ? noCatalogReferences : state.handles);
  const products = catalog.products;
  const availability = useCheckoutAvailability();
  const [clock, setClock] = useState(Date.now),
    [bootstrapped, setBootstrapped] = useState(false),
    [actionError, setActionError] = useState(''),
    [mobileSummaryOpen, setMobileSummaryOpen] = useState(false),
    [selectedAreaId, setSelectedAreaId] = useState(''),
    [isTypingInForm, setIsTypingInForm] = useState(false),
    keyboardOpen = useKeyboardOpen(),
    wasKeyboardOpenRef = useRef(false),
    [activeStep, setActiveStep] = useState<CheckoutStepId>('account'),
    [stepDirection, setStepDirection] = useState<'forward' | 'back'>('forward'),
    [stepInitializedFor, setStepInitializedFor] = useState(''),
    [formValue, setFormValue] = useState<CheckoutDeliveryInput>(blankDelivery),
    [bagChangedInOtherTab, setBagChangedInOtherTab] = useState(false),
    [profileEntry, setProfileEntry] = useState<{
      partition: string;
      profile: ShopperProfile;
    } | null>(null),
    [profileLoadedFor, setProfileLoadedFor] = useState(''),
    [autoSelectingDefault, setAutoSelectingDefault] = useState(false),
    [prefilledFromAccount, setPrefilledFromAccount] = useState(false);
  const profileSummary =
    state.partition && profileEntry?.partition === state.partition
      ? profileEntry.profile
      : null;
  const stepTransitionClass =
    stepDirection === 'back' ? 'checkout-step-back' : 'checkout-step-forward';

  const stepAnchorRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const draftWriterRef = useRef<ReturnType<typeof createDebouncedDraftWriter> | null>(null);
  if (!draftWriterRef.current) {
    draftWriterRef.current = createDebouncedDraftWriter();
  }
  const autoQuoteToken = useRef('');
  const autoAckToken = useRef('');
  const autoAdvanceArmed = useRef(false);
  const autoSelectAttemptedFor = useRef('');

  // Flush debounced draft writes when the shopper switches apps or closes/reloads the tab.
  useEffect(() => {
    const flush = () => draftWriterRef.current?.flush();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
      flush();
    };
  }, []);

  const deliveryRates = useQuery({
    queryKey: ['storefront', 'public', 'checkout-delivery-rates'],
    enabled: !orderStage && !state.suspended,
    queryFn: ({ signal }) => getCheckoutDeliveryRates(signal),
    staleTime: 30_000,
    gcTime: 60_000,
  });

  useEffect(() => {
    let active = true;
    void reviewActions
      .refresh()
      .catch(() => undefined)
      .finally(() => {
        if (active) setBootstrapped(true);
      });
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  // If Android Back-button dismisses the soft keyboard without blurring the input,
  // restore the sticky checkout bar immediately.
  useEffect(() => {
    if (wasKeyboardOpenRef.current && !keyboardOpen) {
      setIsTypingInForm(false);
    }
    wasKeyboardOpenRef.current = keyboardOpen;
  }, [keyboardOpen]);

  const hideStickyForKeyboard = keyboardOpen || isTypingInForm;

  const pendingPlacement = Boolean(state.placement.pending);
  useEffect(() => {
    if (!pendingPlacement) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [pendingPlacement]);

  // Track partition switches inside the same mounted tab so User A's form PII
  // or stale step tokens never bleed into User B's checkout session.
  const previousPartitionRef = useRef<string | null>(state.partition);
  useEffect(() => {
    if (previousPartitionRef.current === state.partition) return;
    const prev = previousPartitionRef.current;
    previousPartitionRef.current = state.partition;
    if (prev !== null) {
      draftWriterRef.current?.cancel();
      setFormValue(blankDelivery);
      setSelectedAreaId('');
      setActionError('');
      setActiveStep('account');
      setStepInitializedFor('');
      setProfileEntry(null);
      setProfileLoadedFor('');
      setAutoSelectingDefault(false);
      setPrefilledFromAccount(false);
      deliveryInitLoaded.current = '';
      autoQuoteToken.current = '';
      autoAckToken.current = '';
      autoSelectAttemptedFor.current = '';
    }
  }, [state.partition]);

  // Multi-tab checkout safety: detect if the shopper modified, cleared, or placed
  // their bag in another tab and prompt a calm reconciliation before placing the order.
  const cartSourceId = state.draft?.source.kind === 'CART' ? state.draft.source.cartId : null;
  const cartSourceRevision =
    state.draft?.source.kind === 'CART' ? state.draft.source.cartRevision : null;
  const sawMatchingCartRef = useRef(false);
  useEffect(() => {
    sawMatchingCartRef.current = false;
    if (!cartSourceId || cartSourceRevision === null || orderStage) {
      setBagChangedInOtherTab(false);
      return;
    }
    const evaluateDrift = () => {
      const snapshot = cartStore.getSnapshot();
      const confirmedCart = snapshot.confirmed;
      if (confirmedCart && confirmedCart.id === cartSourceId) {
        sawMatchingCartRef.current = true;
        setBagChangedInOtherTab(confirmedCart.intentRevision !== cartSourceRevision);
      } else if (sawMatchingCartRef.current && snapshot.mode === 'ready' && !confirmedCart) {
        setBagChangedInOtherTab(true);
      }
    };
    evaluateDrift();
    const unsubscribeCart = cartStore.subscribe(evaluateDrift);
    return () => {
      unsubscribeCart();
    };
  }, [cartSourceId, cartSourceRevision, orderStage]);

  const draft = state.draft,
    busy =
      ['checking', 'pending'].includes(state.phase) ||
      placementBusy(state.placement) ||
      ['loading', 'saving'].includes(state.delivery.phase) ||
      ['loading', 'saving'].includes(state.quote.phase),
    pending = Boolean(state.pending);
  const privatePending = Boolean(state.delivery.pending || state.quote.pending);
  const references = state.partition ? reviewActions.references().filter((ref) => ref.id) : [];
  const expired =
    draft?.status === 'EXPIRED' || Boolean(draft && Date.parse(draft.expiresAt) <= clock);
  const deliveryDone = Boolean(
    state.delivery.confirmed?.delivery &&
      state.delivery.confirmed.eligibility?.status === 'ELIGIBLE' &&
      !state.delivery.confirmed.reviewRequired &&
      !state.delivery.confirmed.configurationChanged &&
      !state.deliveryEditing &&
      state.delivery.phase === 'ready',
  );
  const isSignedIn = Boolean(state.partition && state.partition !== 'guest');
  const quoteCurrent = state.quote.current;
  const hasActiveQuote = Boolean(quoteCurrent);
  const totalItems = draft
    ? draft.lines.reduce((sum, line) => sum + (Number(line.quantity) || 0), 0)
    : 0;

  // Load signed-in shopper profile (cache-first) for contact prefill and receipt email reassurance.
  useEffect(() => {
    if (!isSignedIn || !state.partition || !draft?.id || orderStage) return;
    const partition = state.partition;
    const token = `${partition}:${draft.id}`;
    accountReadCache().authorize(partition);
    const cached = accountReadCache().read<ShopperProfile>(partition, 'profile');
    if (cached) {
      setProfileEntry({ partition, profile: cached });
      setProfileLoadedFor(token);
      return;
    }
    const abort = new AbortController();
    const ticket = accountReadCache().ticket();
    void profileRequest<ShopperProfile>(partition, '', { signal: abort.signal })
      .then((profile) => {
        if (abort.signal.aborted) return;
        accountReadCache().write(partition, 'profile', profile, ticket);
        setProfileEntry({ partition, profile });
        setProfileLoadedFor(token);
      })
      .catch(() => {
        if (!abort.signal.aborted) setProfileLoadedFor(token);
      });
    return () => abort.abort();
  }, [isSignedIn, state.partition, draft?.id, orderStage]);

  // Hydrate initial contact/address values, auto-select default saved address once, or prefill from profile.
  useEffect(() => {
    if (!draft?.id) return;
    const token = `${state.partition ?? 'guest'}:${draft.id}`;
    if (stepInitializedFor === token || autoSelectingDefault) return;
    const confirmed = state.delivery.confirmed?.delivery;
    const cached = readInitialContact(state.partition, draft.id);
    const hasLocalDraft = Boolean(
      cached.recipientName || cached.mobile || cached.addressLine1 || cached.geographyNodeId,
    );

    if (confirmed) {
      setFormValue(confirmed);
      setSelectedAreaId(confirmed.geographyNodeId);
    } else if (hasLocalDraft) {
      setFormValue(cached);
      setSelectedAreaId(cached.geographyNodeId);
    } else {
      // Clear stale fields from any previously viewed draft.
      setFormValue(blankDelivery);
      setSelectedAreaId('');
    }

    if (deliveryDone) {
      setActiveStep('payment');
      setStepInitializedFor(token);
      return;
    }

    if (state.delivery.phase !== 'ready' && state.delivery.phase !== 'error') {
      return;
    }

    if (!isSignedIn) {
      setActiveStep('account');
      setStepInitializedFor(token);
      return;
    }

    // Wait for saved addresses when delivery refresh succeeded.
    if (state.delivery.phase === 'ready' && !state.delivery.addressesLoaded) {
      return;
    }

    const usableDefault =
      state.delivery.phase === 'ready' && !expired && draft.status === 'ACTIVE'
        ? findUsableDefaultSavedAddress(state.delivery.addresses)
        : null;
    const baseContact = confirmed ?? (hasLocalDraft ? cached : blankDelivery);
    const prefilled =
      !confirmed && !hasLocalDraft && profileSummary
        ? buildContactPrefillFromProfile(baseContact, profileSummary)
        : baseContact;

    const decision = resolveSignedInLandingStep({
      isSignedIn,
      deliveryDone,
      hasConfirmedDelivery: Boolean(confirmed),
      hasLocalDraft,
      hasAttemptedAutoSelect: autoSelectAttemptedFor.current === token,
      usableDefaultAddress: usableDefault,
      contact: prefilled,
    });

    if (decision === 'auto-select-default' && usableDefault) {
      autoSelectAttemptedFor.current = token;
      setAutoSelectingDefault(true);
      const runToken = token;
      void reviewActions
        .delivery()
        .select(usableDefault.id, usableDefault.revision)
        .then(() => {
          if (previousPartitionRef.current !== state.partition) return;
          autoAdvanceArmed.current = true;
          autoQuoteToken.current = '';
          autoAckToken.current = '';
          setStepInitializedFor('');
        })
        .catch(() => {
          if (previousPartitionRef.current !== state.partition) return;
          const fallback = profileSummary
            ? buildContactPrefillFromProfile(blankDelivery, profileSummary)
            : blankDelivery;
          if (fallback !== blankDelivery) {
            setFormValue(fallback);
            setPrefilledFromAccount(true);
          }
          setActiveStep(hasCompleteContact(fallback) ? 'delivery' : 'account');
          setStepInitializedFor(runToken);
        })
        .finally(() => {
          if (mountedRef.current && previousPartitionRef.current === state.partition) {
            setAutoSelectingDefault(false);
          }
        });
      return;
    }

    // When no usable default address exists, wait briefly for profile load so we can prefill cleanly.
    if (
      !confirmed &&
      !hasLocalDraft &&
      state.delivery.phase === 'ready' &&
      profileLoadedFor !== token
    ) {
      return;
    }

    if (prefilled !== baseContact) {
      setFormValue(prefilled);
      setPrefilledFromAccount(true);
    }
    setActiveStep(decision === 'auto-select-default' ? 'delivery' : decision);
    setStepInitializedFor(token);
  }, [
    draft?.id,
    draft?.status,
    expired,
    state.partition,
    state.delivery.confirmed?.delivery,
    state.delivery.phase,
    state.delivery.addressesLoaded,
    state.delivery.addresses,
    deliveryDone,
    stepInitializedFor,
    autoSelectingDefault,
    isSignedIn,
    profileSummary,
    profileLoadedFor,
  ]);

  // Also ensure server-loaded delivery populates formValue if still blank.
  useEffect(() => {
    const confirmed = state.delivery.confirmed?.delivery;
    if (!confirmed) return;
    setFormValue((prev) =>
      prev.recipientName || prev.mobile || prev.addressLine1 ? prev : confirmed,
    );
  }, [state.delivery.confirmed?.delivery]);

  // Load delivery context silently when Checkout opens so saved addresses & step state are ready.
  const deliveryInitLoaded = useRef('');
  useEffect(() => {
    if (!draft?.id || orderStage || busy || pending || state.delivery.pending) return;
    const token = `${draft.id}:${draft.revision}`;
    if (deliveryInitLoaded.current === token) return;
    if (state.delivery.phase !== 'idle') {
      deliveryInitLoaded.current = token;
      return;
    }
    deliveryInitLoaded.current = token;
    void reviewActions
      .delivery()
      .refresh()
      .catch(() => undefined);
  }, [draft?.id, draft?.revision, orderStage, busy, pending, state.delivery.pending, state.delivery.phase]);

  function goToStep(next: CheckoutStepId) {
    setStepDirection(stepOrder[next] < stepOrder[activeStep] ? 'back' : 'forward');
    setActiveStep(next);
    if (
      next === 'payment' &&
      state.delivery.confirmed?.delivery &&
      state.delivery.confirmed.eligibility?.status === 'ELIGIBLE' &&
      !state.delivery.confirmed.configurationChanged &&
      !state.delivery.confirmed.reviewRequired
    ) {
      reviewActions.deliveryEditing(false);
    }
    requestAnimationFrame(() => {
      stepAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  const remainingMs = draft && !orderStage ? Date.parse(draft.expiresAt) - clock : Infinity;
  const showExpiryCountdown = remainingMs > 0 && remainingMs <= 5 * 60 * 1000;
  const expiryCountdownLabel = showExpiryCountdown
    ? `${Math.floor(remainingMs / 60000)}:${String(Math.floor((remainingMs % 60000) / 1000)).padStart(2, '0')}`
    : '';

  // Update the Checkout header back link when buying a single product directly.
  const buyNowHandle =
    draft?.source.kind === 'BUY_NOW' && draft.lines[0]
      ? state.handles[draft.lines[0].variantId]
      : undefined;
  useEffect(() => {
    if (orderStage) {
      setCheckoutBackTarget({ href: '/shop', label: 'Back to shop', mobileLabel: 'Shop' });
    } else if (buyNowHandle) {
      setCheckoutBackTarget({
        href: `/products/${encodeURIComponent(buyNowHandle)}`,
        label: 'Back to piece',
        mobileLabel: 'Back',
      });
    } else {
      setCheckoutBackTarget(null);
    }
    return () => setCheckoutBackTarget(null);
  }, [orderStage, buyNowHandle]);

  useEffect(() => {
    if (!orderStage || !draft?.id) return;
    draftWriterRef.current?.cancel();
    clearCheckoutDeliveryDraft(checkoutDeliveryDraftKey(state.partition, draft.id));
    if (
      draft.source.kind === 'CART' &&
      (state.placement.receipt || draft.status === 'COMMITTED')
    ) {
      if (state.partition === 'guest') {
        cartStore.forgetConvertedGuestCart(draft.source.cartId);
      } else {
        void cartStore.refresh().catch(() => undefined);
      }
    }
  }, [orderStage, draft?.id, draft?.source, draft?.status, state.partition, state.placement.receipt]);

  const cooldownSeconds = Math.max(0, Math.ceil(((state.issue?.retryAt ?? 0) - clock) / 1000));
  const showRecoveryScreen =
    !draft &&
    !orderStage &&
    Boolean(state.suspended || pending || state.issue);
  const showRecoveryBar =
    !showRecoveryScreen &&
    Boolean(state.suspended || pending || state.issue || expired || draft?.status === 'ABANDONED');

  async function handleStartFresh() {
    setActionError('');
    draftWriterRef.current?.cancel();
    if (state.partition) {
      clearPartitionCheckoutDeliveryDrafts(state.partition);
    }
    if (
      state.partition === 'guest' &&
      state.issue?.code === 'GUEST_CONTEXT_LIMIT' &&
      !state.placement.pending
    ) {
      await reviewActions.revokeAllGuestSessions().catch(() => undefined);
    } else if (
      state.partition === 'guest' &&
      !state.placement.pending &&
      !privatePending
    ) {
      reviewActions.freshGuest();
    } else {
      reviewActions.stopRecovering({ clearPrivatePending: !state.placement.pending });
    }
    router.push('/cart');
  }

  // Live catalog + selected area estimate displayed before the authoritative server quote arrives.
  const estimate = useMemo(() => {
    if (!draft) return null;
    let subtotal = 0;
    let currency = 'BDT';
    let complete = true;
    for (const line of draft.lines) {
      const handle = state.handles[line.variantId];
      const product = handle ? products[handle] : undefined;
      const variant = product?.variants.find((v) => v.id === line.variantId);
      const qty = Number(line.quantity) || 0;
      const amount = variant?.price ? Number(variant.price.amount) : NaN;
      if (!variant?.price || !Number.isFinite(amount) || qty <= 0) {
        complete = false;
        continue;
      }
      currency = variant.price.currency;
      subtotal += amount * qty;
    }
    const areaKey =
      selectedAreaId === checkoutDeliveryAreas.dhaka.id
        ? 'dhaka'
        : selectedAreaId === checkoutDeliveryAreas.nationwide.id
          ? 'nationwide'
          : null;
    const rate = areaKey ? deliveryRates.data?.[areaKey] : undefined;
    const shipping = rate ? Number(rate.amount) : null;
    return {
      complete,
      currency,
      subtotal,
      shipping,
      total: complete ? subtotal + (shipping ?? 0) : null,
    };
  }, [draft, state.handles, products, selectedAreaId, deliveryRates.data]);

  const stickyTotalLabel = state.placement.terms
    ? state.placement.terms.payableUnit === 'BDT_1'
      ? formatMoney(Math.round(Number(state.placement.terms.payable)), state.placement.terms.currency)
      : formatMoney(state.placement.terms.payable, state.placement.terms.currency)
    : quoteCurrent
      ? formatExactMoney(quoteCurrent.facts.evaluatedTotal, quoteCurrent.facts.currency)
      : estimate?.total !== null && estimate?.total !== undefined
        ? formatMoney(estimate.total, estimate.currency)
        : null;
  const stickyIsEstimate = !state.placement.terms && !quoteCurrent;
  const canPlaceFromBar = Boolean(
    activeStep === 'payment' && state.placement.terms && !busy && !expired && !bagChangedInOtherTab,
  );

  // After delivery is saved (or already eligible), automatically keep the server quote synced
  // in one single place (preventing duplicate refresh races between mobile and desktop panels)
  // and auto-acknowledge when amounts and items did not change.
  useEffect(() => {
    if (
      !draft ||
      orderStage ||
      expired ||
      !deliveryDone ||
      busy ||
      pending ||
      privatePending ||
      state.suspended ||
      draft.sourceReviewRequired ||
      state.quote.phase === 'error' ||
      state.quote.phase === 'conflict' ||
      state.quote.phase === 'unknown' ||
      clock < (state.quote.issue?.retryAt ?? 0)
    ) {
      return;
    }
    const revisionToken = `${draft.id}:${draft.revision}`;
    const qMatchesDraft =
      quoteCurrent &&
      quoteCurrent.draftRevision === draft.revision &&
      state.quote.observedRevision === draft.revision &&
      quoteCurrent.status === 'CURRENT' &&
      Date.parse(quoteCurrent.expiresAt) > clock;

    if (!qMatchesDraft) {
      const needsRefresh =
        state.quote.phase === 'idle' || state.quote.observedRevision !== draft.revision;
      if (needsRefresh && !autoAdvanceArmed.current) {
        const refreshToken = `refresh:${revisionToken}`;
        if (autoQuoteToken.current === refreshToken) return;
        autoQuoteToken.current = refreshToken;
        void reviewActions
          .quote()
          .refresh()
          .catch((error: unknown) => {
            if (
              error instanceof Error &&
              /already running|another checkout request/i.test(error.message)
            ) {
              autoQuoteToken.current = '';
            }
          });
        return;
      }
      if (autoQuoteToken.current === revisionToken) return;
      if (!autoAdvanceArmed.current && quoteCurrent && activeStep !== 'payment') return;
      autoQuoteToken.current = revisionToken;
      autoAdvanceArmed.current = false;
      const existingCodes =
        draft.source.kind === 'BUY_NOW'
          ? (quoteCurrent?.facts.coupons.map((c) => c.code) ?? [])
          : [];
      void reviewActions
        .quote()
        .create(existingCodes)
        .catch((error: unknown) => {
          if (
            error instanceof Error &&
            /already running|another checkout request/i.test(error.message)
          ) {
            autoQuoteToken.current = '';
          }
        });
      return;
    }

    const amountsUnchanged =
      !quoteCurrent.changes.length ||
      quoteCurrent.changes.every((change) => change === 'DELIVERY');
    if (
      quoteCurrent.reviewRequired &&
      quoteCurrent.issues.length === 0 &&
      amountsUnchanged &&
      autoAckToken.current !== quoteCurrent.id
    ) {
      autoAckToken.current = quoteCurrent.id;
      void reviewActions
        .quote()
        .acknowledge()
        .catch((error: unknown) => {
          if (
            error instanceof Error &&
            /already running|another checkout request/i.test(error.message)
          ) {
            autoAckToken.current = '';
          }
        });
    }
  }, [
    draft,
    orderStage,
    expired,
    deliveryDone,
    activeStep,
    busy,
    pending,
    privatePending,
    state.suspended,
    state.quote.phase,
    state.quote.observedRevision,
    state.quote.issue?.retryAt,
    quoteCurrent,
    clock,
  ]);

  const completedSteps = useMemo(() => {
    const done = new Set<CheckoutStepId>();
    if (formValue.recipientName.trim() && formValue.mobile.trim()) {
      done.add('account');
    }
    if (deliveryDone) {
      done.add('account');
      done.add('delivery');
    }
    return done;
  }, [formValue.recipientName, formValue.mobile, deliveryDone]);

  async function action(run: () => unknown) {
    setActionError('');
    try {
      await run();
    } catch (error) {
      setActionError(
        error instanceof Error && error.message && error.message.length < 180
          ? error.message
          : 'The action could not be confirmed. Please try again.',
      );
    }
  }

  const actionableGuestCandidate =
    state.partition !== 'guest' &&
    !draft &&
    state.guestCandidate &&
    state.guestCandidate.hasDelivery === true
      ? state.guestCandidate
      : null;

  const resolvingSignedInCheckout = Boolean(
    draft &&
      !orderStage &&
      isSignedIn &&
      !state.issue &&
      !pending &&
      !expired &&
      (autoSelectingDefault ||
        (stepInitializedFor !== `${state.partition}:${draft.id}` &&
          state.delivery.phase !== 'error')),
  );

  const isHydrating =
    (!draft &&
      !orderStage &&
      !state.issue &&
      !state.pending &&
      (!bootstrapped || busy)) ||
    resolvingSignedInCheckout;

  const selectedSavedAddress = state.delivery.confirmed?.savedAddress?.id
    ? state.delivery.addresses.find(
        (address) => address.id === state.delivery.confirmed?.savedAddress?.id,
      )
    : undefined;
  const selectedAddressLabel = selectedSavedAddress
    ? selectedSavedAddress.label || (selectedSavedAddress.isDefault ? 'Default' : null)
    : null;
  const hasSavedAddresses = isSignedIn && state.delivery.addresses.length > 0;
  const accountEmail = isSignedIn ? (profileSummary?.email ?? formValue.email ?? null) : null;

  const isEmpty =
    bootstrapped &&
    !draft &&
    !orderStage &&
    !busy &&
    !pending &&
    !actionableGuestCandidate &&
    !state.issue;

  if (isHydrating) {
    return <CheckoutSkeleton />;
  }

  if (isEmpty) {
    return (
      <main id="main-content" tabIndex={-1} className="min-h-[60svh] bg-background">
        <Container className="py-8 sm:py-12">
          <CheckoutEmptyState />
        </Container>
      </main>
    );
  }

  const renderSummaryContent = (headingId: string) =>
    draft ? (
      <div className="space-y-4">
        {!hasActiveQuote ? (
          <section
            aria-label="Order summary"
            className="space-y-4 rounded-2xl border border-border-subtle bg-surface-container-low/80 p-5 sm:p-6"
          >
            <header className="flex items-baseline justify-between gap-3">
              <div className="flex items-baseline gap-2">
                <h2 className="font-serif text-headline-md font-semibold text-on-surface">
                  Order summary
                </h2>
                <span className="text-caption tabular-nums text-on-surface-variant">
                  ({totalItems})
                </span>
              </div>
              {draft.source.kind === 'CART' && (
                <Link
                  href="/cart"
                  className="text-caption font-semibold text-primary underline-offset-4 hover:underline"
                >
                  Edit bag
                </Link>
              )}
            </header>
            <ReviewItems
              draft={draft}
              handles={state.handles}
              products={products}
              loadingDetails={catalog.loading}
            />
            {catalog.unavailable && (
              <Button className="rounded-full" size="sm" variant="ghost" onClick={catalog.retry}>
                Retry product details
              </Button>
            )}
            {estimate && estimate.complete && (
              <div className="space-y-3 border-t border-border-subtle pt-4">
                <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 text-body-sm">
                  <dt className="text-on-surface-variant">Subtotal</dt>
                  <dd className="text-right font-medium tabular-nums text-on-surface">
                    {formatMoney(estimate.subtotal, estimate.currency)}
                  </dd>
                  <dt className="text-on-surface-variant">Delivery</dt>
                  <dd className="text-right font-medium tabular-nums text-on-surface">
                    {estimate.shipping !== null
                      ? formatMoney(estimate.shipping, estimate.currency)
                      : 'Next step'}
                  </dd>
                </dl>
                {estimate.total !== null && (
                  <div className="flex items-baseline justify-between gap-3 border-t border-border-subtle pt-3">
                    <div>
                      <p className="text-body-md font-semibold text-on-surface">Estimated total</p>
                      <p className="text-caption text-on-surface-variant">
                        {estimate.shipping !== null
                          ? 'Confirmed before you place order'
                          : 'Delivery fee added in next step'}
                      </p>
                    </div>
                    <p className="text-price-lg font-semibold tabular-nums text-on-surface">
                      {formatMoney(estimate.total, estimate.currency)}
                    </p>
                  </div>
                )}
              </div>
            )}
            {(!estimate || !estimate.complete) &&
              (catalog.loading ? (
                <div className="space-y-3 border-t border-border-subtle pt-4">
                  <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 text-body-sm">
                    <dt className="text-on-surface-variant">Subtotal</dt>
                    <dd className="text-right font-medium tabular-nums text-on-surface">
                      <NumericValueSlot
                        loading
                        minWidthClassName="min-w-[8ch]"
                        preset="price"
                        srLabel="Calculating subtotal"
                      />
                    </dd>
                    <dt className="text-on-surface-variant">Delivery</dt>
                    <dd className="text-right font-medium tabular-nums text-on-surface">
                      <NumericValueSlot
                        loading
                        minWidthClassName="min-w-[8ch]"
                        preset="price-sm"
                        srLabel="Calculating delivery"
                      />
                    </dd>
                  </dl>
                  <div className="flex items-baseline justify-between gap-3 border-t border-border-subtle pt-3">
                    <div>
                      <p className="text-body-md font-semibold text-on-surface">Estimated total</p>
                      <p className="text-caption text-on-surface-variant">
                        Confirmed before you place order
                      </p>
                    </div>
                    <p className="text-price-lg font-semibold tabular-nums text-on-surface">
                      <NumericValueSlot
                        loading
                        minWidthClassName="min-w-[8ch]"
                        preset="price"
                        srLabel="Calculating total"
                      />
                    </p>
                  </div>
                </div>
              ) : (
                <p className="border-t border-border-subtle pt-3.5 text-caption text-on-surface-variant">
                  Delivery charge and final total appear once your address is saved.
                </p>
              ))}
            {draft.sourceReviewRequired && (
              <Notice variant="warning" title="Bag updated">
                Your selection came from a guest bag. Confirm which bag to use before placing your
                order.
                {draft.source.kind === 'CART' && (
                  <div className="mt-2.5">
                    <Button
                      className="rounded-full"
                      size="sm"
                      variant="outline"
                      disabled={
                        busy || pending || privatePending || expired || draft.status !== 'ACTIVE'
                      }
                      onClick={() => void action(reviewActions.refreshCart)}
                    >
                      Use my account bag
                    </Button>
                  </div>
                )}
              </Notice>
            )}
          </section>
        ) : (
          <QuotePanel
            key={`${state.partition}:${draft.id}`}
            headingId={headingId}
            review={state}
            clock={clock}
            products={products}
            autoSync={false}
          />
        )}
        <CheckoutTrustStrip methods={availability.methods} />
      </div>
    ) : null;

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className={`min-h-[60svh] bg-background outline-none ${draft && !orderStage ? 'pb-[calc(6.5rem+env(safe-area-inset-bottom))] lg:pb-0' : ''}`}
    >
      <Container className="space-y-5 py-5 sm:py-8 md:py-10">
        <header className="relative flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <h1 className="font-serif text-[1.375rem] leading-tight font-semibold tracking-[-0.015em] text-on-surface sm:text-[1.5rem]">
              {orderStage ? 'Order confirmation' : 'Checkout'}
            </h1>
            {showExpiryCountdown && (
              <span
                role="status"
                className="inline-flex items-center gap-1 rounded-full bg-warning-subtle px-2.5 py-0.5 text-caption font-medium text-warning-foreground"
              >
                <ClockIcon aria-hidden="true" size={12} className="text-warning" />
                <span className="tabular-nums">{expiryCountdownLabel}</span>
              </span>
            )}
          </div>

          {showRecoveryBar && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                className="rounded-full"
                size="sm"
                variant="outline"
                disabled={
                  busy ||
                  Boolean(state.placement.pending && !state.suspended) ||
                  (privatePending && !state.suspended) ||
                  cooldownSeconds > 0 ||
                  Boolean(pending && state.issue && !state.issue.retryable)
                }
                onClick={() =>
                  void action(
                    state.suspended
                      ? reviewActions.resume
                      : pending
                        ? reviewActions.retry
                        : () => reviewActions.refresh(),
                  )
                }
              >
                {cooldownSeconds > 0
                  ? `Wait ${cooldownSeconds}s`
                  : state.suspended
                    ? 'Check session'
                    : pending
                      ? 'Retry request'
                      : 'Refresh'}
              </Button>
              {(pending || expired || draft?.status === 'ABANDONED') && !state.placement.pending && (
                <Button
                  className="rounded-full"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void handleStartFresh()}
                >
                  Start fresh
                </Button>
              )}
            </div>
          )}

          <TopProgressActivity
            active={busy}
            activeLabel={
              state.phase === 'checking'
                ? 'Checking your session…'
                : 'Updating checkout…'
            }
            doneLabel="Checkout updated."
          />
        </header>

        {!state.persisted && (
          <Notice variant="warning">
            Browser storage is unavailable. Keep this tab open until your order is confirmed.
          </Notice>
        )}
        {!showRecoveryScreen && state.issue && (
          <Notice variant="warning" title="Please check your checkout">
            {state.issue.message}
          </Notice>
        )}
        {!showRecoveryScreen && !orderStage && bagChangedInOtherTab && draft?.source.kind === 'CART' && (
          <Notice variant="warning" title="Your bag changed in another tab">
            <p>Review and update your order total so it reflects your latest bag before confirming.</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <Button
                className="rounded-full"
                size="sm"
                variant="outline"
                disabled={busy || pending || privatePending || expired}
                onClick={() =>
                  void action(async () => {
                    await reviewActions.refreshCart();
                    setBagChangedInOtherTab(false);
                    autoQuoteToken.current = '';
                    autoAckToken.current = '';
                  })
                }
              >
                Update from bag
              </Button>
              <Link
                href="/cart"
                className="inline-flex min-h-8 items-center rounded-full px-3 text-caption font-semibold text-primary underline-offset-4 hover:underline"
              >
                Review bag
              </Link>
            </div>
          </Notice>
        )}
        {actionError && (
          <p role="alert" className="text-body-sm font-medium text-error">
            {actionError}
          </p>
        )}
        {!showRecoveryScreen && pending && (
          <Notice variant="info" title="Request awaiting confirmation">
            Retry the same request to confirm whether your change was saved. No order was placed.
          </Notice>
        )}
        {showRecoveryScreen && (
          <CheckoutRecoveryCard
            pending={pending}
            suspended={state.suspended}
            issue={state.issue}
            busy={busy}
            cooldownSeconds={cooldownSeconds}
            canDiscard={pending && !state.placement.pending && !privatePending}
            onRetry={() =>
              void action(
                state.suspended
                  ? reviewActions.resume
                  : pending
                    ? reviewActions.retry
                    : () => reviewActions.refresh(),
              )
            }
            onStartFresh={() => void handleStartFresh()}
          />
        )}
        {references.length > 1 && !pending && !privatePending && !state.placement.pending && state.issue && (
          <nav aria-label="Saved checkouts" className="flex flex-wrap gap-2">
            {references.map((ref, index) => (
              <Button
                key={ref.id}
                className="rounded-full"
                size="sm"
                variant={ref.id === draft?.id ? 'primary' : 'outline'}
                disabled={busy || ref.id === draft?.id}
                aria-current={ref.id === draft?.id ? 'true' : undefined}
                onClick={() => void action(() => reviewActions.refresh(ref.id))}
              >
                Session {references.length - index}
              </Button>
            ))}
          </nav>
        )}
        {actionableGuestCandidate &&
          !pending &&
          !privatePending &&
          !orderStage && (
            <Notice variant="neutral" title="Continue your previous guest checkout?">
              <p>You have saved delivery details from an earlier guest checkout in this tab.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  className="rounded-full"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void action(reviewActions.adopt)}
                >
                  Use guest checkout
                </Button>
                <Button
                  className="rounded-full"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => reviewActions.dismissGuestCandidate()}
                >
                  Not now
                </Button>
              </div>
            </Notice>
          )}
        {!orderStage &&
          draft &&
          (state.quote.phase === 'unknown' || state.quote.phase === 'conflict') && (
            <div className="lg:hidden">
              <Notice
                variant="warning"
                title={
                  state.quote.phase === 'unknown'
                    ? 'Order total awaiting confirmation'
                    : 'Order total changed'
                }
              >
                <p>
                  {state.quote.issue?.message ??
                    'Confirm the latest order total before placing your order.'}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <Button
                    className="rounded-full"
                    size="sm"
                    variant="outline"
                    disabled={
                      busy ||
                      (state.quote.phase === 'unknown' &&
                        clock < (state.quote.issue?.retryAt ?? 0))
                    }
                    onClick={() =>
                      void action(() =>
                        state.quote.phase === 'unknown'
                          ? reviewActions.quote().retry()
                          : state.quote.conflictReady
                            ? reviewActions.quote().reviewConflict()
                            : reviewActions.quote().refresh(),
                      )
                    }
                  >
                    {state.quote.phase === 'unknown'
                      ? clock < (state.quote.issue?.retryAt ?? 0)
                        ? `Wait ${Math.max(1, Math.ceil(((state.quote.issue?.retryAt ?? 0) - clock) / 1000))}s`
                        : 'Retry update'
                      : state.quote.conflictReady
                        ? 'Continue with latest total'
                        : 'Reload latest total'}
                  </Button>
                </div>
              </Notice>
            </div>
          )}

        {draft && !state.suspended && orderStage && (
          <PlacementConfirmation
            key={`${state.partition}:${draft.id}`}
            review={state}
            clock={clock}
          />
        )}

        {draft && !orderStage && (
          <div
            hidden={state.suspended}
            className={
              state.suspended
                ? 'hidden'
                : 'grid min-w-0 items-start gap-5 lg:grid-cols-12 lg:gap-8'
            }
          >
            {/* Mobile collapsible order summary toggle */}
            <div className="lg:hidden">
              <button
                type="button"
                aria-expanded={mobileSummaryOpen}
                aria-controls="mobile-order-summary-panel"
                onClick={() => setMobileSummaryOpen((open) => !open)}
                className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-surface-container-low/90 px-4 py-3 text-left transition-colors hover:bg-surface-container-low"
              >
                <span className="inline-flex items-center gap-2 text-body-sm font-semibold text-primary">
                  <span>
                    {mobileSummaryOpen ? 'Hide order summary' : 'Show order summary'} ({totalItems})
                  </span>
                  <MotionChevron open={mobileSummaryOpen}>
                    <ChevronDownIcon size={16} />
                  </MotionChevron>
                </span>
                {stickyTotalLabel ? (
                  <span className="min-w-[8ch] text-right text-body-md font-semibold tabular-nums text-on-surface">
                    <RollingNumber
                      align="right"
                      minWidthClassName="min-w-[8ch]"
                      value={stickyTotalLabel}
                    />
                  </span>
                ) : (catalog.loading || busy) ? (
                  <span className="text-body-md font-semibold tabular-nums text-on-surface">
                    <NumericValueSlot
                      loading
                      minWidthClassName="min-w-[8ch]"
                      preset="price"
                      srLabel="Calculating total"
                    />
                  </span>
                ) : null}
              </button>
              <MotionCollapse
                id="mobile-order-summary-panel"
                innerClassName="pt-3"
                open={mobileSummaryOpen}
              >
                {renderSummaryContent('mobile-quote-heading')}
              </MotionCollapse>
            </div>

            <div
              ref={stepAnchorRef}
              className="min-w-0 scroll-mt-24 space-y-5 lg:col-span-7"
              onFocusCapture={(event) => {
                if (isEditableTextElement(event.target)) {
                  setIsTypingInForm(true);
                }
              }}
              onBlurCapture={() => {
                requestAnimationFrame(() => {
                  if (!isEditableTextElement(document.activeElement)) {
                    setIsTypingInForm(false);
                  }
                });
              }}
            >
              <CheckoutStepper
                activeStep={activeStep}
                completedSteps={completedSteps}
                disabled={busy || pending || privatePending}
                onSelectStep={goToStep}
              />

              {activeStep === 'account' && (
                <div className="space-y-4">
                  {(expired || draft.status === 'ABANDONED') && (
                    <Notice variant="warning" title="Checkout session expired">
                      <p>Start a fresh checkout from your bag to continue placing your order.</p>
                      <Button
                        className="mt-2.5 rounded-full"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void handleStartFresh()}
                      >
                        Start fresh from bag
                      </Button>
                    </Notice>
                  )}
                  <CheckoutStepAccount
                    isSignedIn={isSignedIn}
                    accountEmail={accountEmail}
                    prefilledFromAccount={prefilledFromAccount}
                    value={formValue}
                    email={formValue.email ?? ''}
                    disabled={busy || pending || expired}
                    hidePrimaryOnMobile={!hideStickyForKeyboard && !expired && !state.suspended}
                    transitionClass={stepTransitionClass}
                    onChange={(next) => {
                      setFormValue(next);
                      draftWriterRef.current?.schedule(
                        checkoutDeliveryDraftKey(state.partition, draft.id),
                        next,
                      );
                    }}
                    onEmailChange={(email) => {
                      setFormValue((prev) => {
                        const next = { ...prev, email: email.trim() ? email : null };
                        draftWriterRef.current?.schedule(
                          checkoutDeliveryDraftKey(state.partition, draft.id),
                          next,
                        );
                        return next;
                      });
                    }}
                    onContinue={() => {
                      draftWriterRef.current?.flush();
                      goToStep('delivery');
                    }}
                  />
                </div>
              )}

              {activeStep === 'delivery' && (
                <DeliveryPanel
                  key={`${state.partition}:${draft.id}`}
                  review={state}
                  clock={clock}
                  stepMode
                  hidePrimaryOnMobile={!hideStickyForKeyboard && !expired && !state.suspended}
                  transitionClass={stepTransitionClass}
                  controlledValue={formValue}
                  onValueChange={setFormValue}
                  onAreaChange={setSelectedAreaId}
                  onBack={() => goToStep('account')}
                  onRequireAccountStep={() => goToStep('account')}
                  onSaved={() => {
                    autoAdvanceArmed.current = true;
                    autoQuoteToken.current = '';
                    autoAckToken.current = '';
                    goToStep('payment');
                  }}
                />
              )}

              {activeStep === 'payment' && (
                <div className={`${stepTransitionClass} space-y-4`}>
                  <CheckoutStepSummaryChip
                    delivery={state.delivery.confirmed?.delivery ?? formValue}
                    accountEmail={accountEmail}
                    addressLabel={selectedAddressLabel}
                    hasSavedAddresses={hasSavedAddresses}
                    disabled={busy || pending}
                    onEditAccount={() => goToStep('account')}
                    onEditDelivery={() => goToStep('delivery')}
                  />
                  <PlacementPanel
                    key={`payment:${state.partition}:${draft.id}`}
                    review={state}
                    clock={clock}
                    stepMode
                    hidePrimaryOnMobile={
                      canPlaceFromBar && !hideStickyForKeyboard && !expired && !state.suspended
                    }
                    deliverySaved={deliveryDone}
                    onUpdateQuote={() => {
                      autoQuoteToken.current = '';
                      autoAckToken.current = '';
                      const existingCodes =
                        draft.source.kind === 'BUY_NOW'
                          ? (quoteCurrent?.facts.coupons.map((c) => c.code) ?? [])
                          : [];
                      void reviewActions
                        .quote()
                        .create(existingCodes)
                        .catch(() => undefined);
                    }}
                    transitionClass=""
                    onBack={() => goToStep('delivery')}
                  />
                </div>
              )}
            </div>

            <aside className="hidden min-w-0 lg:col-span-5 lg:block [@media(min-width:64rem)_and_(min-height:44rem)]:sticky [@media(min-width:64rem)_and_(min-height:44rem)]:top-24">
              {renderSummaryContent('quote-heading')}
            </aside>
          </div>
        )}

        {draft && !orderStage && !state.suspended && !expired && !hideStickyForKeyboard && (
          <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border-subtle bg-surface/95 pt-3 pr-[max(1rem,env(safe-area-inset-right,0px))] pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] pl-[max(1rem,env(safe-area-inset-left,0px))] backdrop-blur-md lg:hidden">
            <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-caption text-on-surface-variant">
                  {stickyIsEstimate ? 'Est. total' : 'Total'}
                </p>
                {stickyTotalLabel ? (
                  <p className="truncate text-body-md font-semibold tabular-nums text-on-surface">
                    {stickyTotalLabel}
                  </p>
                ) : (catalog.loading || busy) ? (
                  <p className="text-body-md font-semibold tabular-nums text-on-surface">
                    <InlineTokenSkeleton preset="price" srLabel="Calculating total" />
                  </p>
                ) : (
                  <p className="truncate text-body-md font-semibold tabular-nums text-on-surface">
                    —
                  </p>
                )}
              </div>
              {activeStep === 'account' ? (
                <Button
                  type="submit"
                  form="checkout-account-form"
                  size="lg"
                  className="min-h-11 shrink-0 rounded-full px-6"
                  disabled={busy || pending}
                >
                  Continue
                </Button>
              ) : activeStep === 'delivery' ? (
                <Button
                  type="submit"
                  form="checkout-delivery-form"
                  size="lg"
                  className="min-h-11 shrink-0 rounded-full px-6"
                  disabled={busy || pending || privatePending}
                  loading={state.delivery.phase === 'saving'}
                  loadingLabel="Saving…"
                >
                  Continue
                </Button>
              ) : canPlaceFromBar ? (
                <Button
                  type="submit"
                  form="checkout-place-order-form"
                  size="lg"
                  className="min-h-11 shrink-0 rounded-full px-6"
                  disabled={busy}
                  loading={placementBusy(state.placement)}
                  loadingLabel="Placing…"
                >
                  Place order
                </Button>
              ) : (
                <Button
                  type="button"
                  size="lg"
                  variant="outline"
                  className="min-h-11 shrink-0 rounded-full px-6"
                  disabled={busy}
                  onClick={() => {
                    document
                      .getElementById('checkout-final-payment')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                >
                  {busy ? 'Updating…' : 'Payment'}
                </Button>
              )}
            </div>
          </div>
        )}

        {showRecoveryBar && !orderStage && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-4">
            <Button
              className="rounded-full text-on-surface-variant"
              size="sm"
              variant="ghost"
              disabled={busy || pending || privatePending}
              onClick={() => void handleStartFresh()}
            >
              Start fresh from bag
            </Button>
          </div>
        )}
      </Container>
    </main>
  );
}
