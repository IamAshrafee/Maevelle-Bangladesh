'use client';
import { useQuery } from '@tanstack/react-query';
import {
  checkoutDeliveryAreas,
  type CheckoutBillingInput,
  type CheckoutDeliveryInput,
} from '@maevelle/contracts';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  checkoutDeliveryDraftKey,
  clearCheckoutDeliveryDraft,
  createDebouncedDraftWriter,
  readCheckoutDeliveryDraft,
} from '../delivery-draft';
import { getCheckoutDeliveryRates } from '../delivery-api';
import { TopProgressActivity } from '@/components/navigation/navigation-progress-store';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { CheckIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Notice } from '@/components/ui/notice';
import { Checkbox } from '@/components/ui/selection-control';
import { PhoneInput } from '@/components/ui/phone-input';
import { Textarea } from '@/components/ui/textarea';
import { showStorefrontToast } from '@/components/ui/storefront-toast';
import { accountReadCache } from '@/features/account/account-read-cache';
import { SavedAddresses } from '@/features/account/addresses/saved-addresses';
import { reviewActions } from '../foundation-runtime';
import type { ReviewSnapshot } from '../foundation-types';
import { placementLocked } from '../placement-types';
import {
  blankDelivery,
  clearChangedDeliveryErrors,
  DeliveryFields,
  focusFirstDeliveryError,
  validateDelivery,
  validateDeliveryField,
  type DeliveryErrors,
} from './delivery-fields';
import { CheckoutStepFooter } from './checkout-step-footer';
import {
  canonicalizeBdMobileE164,
  canonicalizeBdMobileForDisplay,
  isValidBdMobile,
  scrollToFirstInvalidField,
} from '@/lib/forms/mobile-form-utils';
import { StorefrontClientApiError } from '@/lib/api/client/http';

const blankBilling: CheckoutBillingInput = {
  recipientName: '',
  mobile: '',
  geographyNodeId: null,
  addressLine1: '',
  addressLine2: null,
};

function sameBillingAddress(
  a: CheckoutBillingInput | null | undefined,
  b: CheckoutBillingInput | null | undefined,
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    a.recipientName.trim() === b.recipientName.trim() &&
    canonicalizeBdMobileE164(a.mobile) === canonicalizeBdMobileE164(b.mobile) &&
    (a.geographyNodeId ?? null) === (b.geographyNodeId ?? null) &&
    a.addressLine1.trim() === b.addressLine1.trim() &&
    (a.addressLine2 ?? '').trim() === (b.addressLine2 ?? '').trim()
  );
}

function sameDeliveryDetails(
  a: CheckoutDeliveryInput,
  b: CheckoutDeliveryInput,
): boolean {
  return (
    a.recipientName.trim() === b.recipientName.trim() &&
    canonicalizeBdMobileE164(a.mobile) === canonicalizeBdMobileE164(b.mobile) &&
    (a.email ?? '').trim().toLowerCase() === (b.email ?? '').trim().toLowerCase() &&
    a.geographyNodeId === b.geographyNodeId &&
    a.addressLine1.trim() === b.addressLine1.trim() &&
    (a.addressLine2 ?? '').trim() === (b.addressLine2 ?? '').trim() &&
    (a.instructions ?? '').trim() === (b.instructions ?? '').trim() &&
    Boolean(a.isGift) === Boolean(b.isGift) &&
    (a.giftMessage ?? '').trim() === (b.giftMessage ?? '').trim() &&
    Boolean(a.hidePricesOnParcel) === Boolean(b.hidePricesOnParcel) &&
    (a.billingSameAsDelivery !== false) === (b.billingSameAsDelivery !== false) &&
    sameBillingAddress(a.billingAddress, b.billingAddress)
  );
}

function deliveryAreaLabel(geographyNodeId: string): string {
  if (geographyNodeId === checkoutDeliveryAreas.dhaka.id) return 'Inside Dhaka City';
  if (geographyNodeId === checkoutDeliveryAreas.nationwide.id) return 'Outside Dhaka';
  return 'Delivery area saved';
}

export function DeliveryPanel({
  review,
  clock,
  onSaved,
  onAreaChange,
  onEditingChange,
  onBack,
  onRequireAccountStep,
  onValueChange,
  controlledValue,
  transitionClass = 'checkout-step-enter',
  stepMode = false,
  hidePrimaryOnMobile = false,
}: {
  review: ReviewSnapshot;
  clock: number;
  onSaved?: () => void;
  onAreaChange?: (areaId: string) => void;
  onEditingChange?: (editing: boolean) => void;
  onBack?: () => void;
  onRequireAccountStep?: () => void;
  onValueChange?: (next: CheckoutDeliveryInput) => void;
  controlledValue?: CheckoutDeliveryInput;
  transitionClass?: string;
  stepMode?: boolean;
  hidePrimaryOnMobile?: boolean;
}) {
  const projection = review.delivery,
    confirmed = projection.confirmed,
    actions = reviewActions.delivery();
  const cacheKey = checkoutDeliveryDraftKey(review.partition, review.draft?.id);
  const draftWriterRef = useRef<ReturnType<typeof createDebouncedDraftWriter> | null>(null);
  if (!draftWriterRef.current) {
    draftWriterRef.current = createDebouncedDraftWriter();
  }
  const [internalValue, setInternalValue] = useState<CheckoutDeliveryInput>(() => {
    const cached = readCheckoutDeliveryDraft(cacheKey);
    return cached ?? blankDelivery;
  }),
    [dirty, setDirty] = useState(() => Boolean(readCheckoutDeliveryDraft(cacheKey))),
    [expanded, setExpanded] = useState(stepMode),
    [errors, setErrors] = useState<DeliveryErrors>({}),
    [billingErrors, setBillingErrors] = useState<{
      recipientName?: string;
      mobile?: string;
      addressLine1?: string;
    }>({}),
    [localMessage, setLocalMessage] = useState(''),
    [saveToAccount, setSaveToAccount] = useState(false),
    [addressLabel, setAddressLabel] = useState(''),
    [makeDefault, setMakeDefault] = useState(false);

  const clearDraft = () => {
    draftWriterRef.current?.cancel();
    clearCheckoutDeliveryDraft(cacheKey);
  };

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
  const value = controlledValue ?? internalValue;
  const setValue = (next: CheckoutDeliveryInput) => {
    setInternalValue(next);
    onValueChange?.(next);
  };
  const summary = useRef<HTMLDivElement>(null),
    formHeading = useRef<HTMLHeadingElement>(null),
    loaded = useRef('');
  const busy =
      review.suspended ||
      placementLocked(review.placement) ||
      ['loading', 'saving'].includes(projection.phase) ||
      ['loading', 'saving'].includes(review.quote.phase) ||
      Boolean(review.quote.pending) ||
      ['checking', 'pending'].includes(review.phase),
    pending = Boolean(projection.pending),
    conflict = projection.phase === 'conflict';
  const expired = review.draft?.status !== 'ACTIVE' || Date.parse(review.draft.expiresAt) <= clock;
  const locked = busy || pending || conflict || expired;
  const isSavedAndEligible = Boolean(
    confirmed?.delivery &&
      confirmed.eligibility?.status === 'ELIGIBLE' &&
      !confirmed.reviewRequired &&
      !confirmed.configurationChanged &&
      confirmed.savedAddress?.status !== 'CHANGED' &&
      confirmed.savedAddress?.status !== 'REMOVED',
  );
  const showCollapsed =
    !stepMode &&
    isSavedAndEligible &&
    !expanded &&
    !dirty &&
    !conflict &&
    !pending &&
    !projection.issue;

  useEffect(() => {
    onEditingChange?.(!showCollapsed);
  }, [showCollapsed, onEditingChange]);

  useEffect(() => {
    onAreaChange?.(value.geographyNodeId);
  }, [value.geographyNodeId, onAreaChange]);

  useEffect(
    () => () => {
      loaded.current = '';
    },
    [],
  );
  useEffect(() => {
    const id = review.draft?.id;
    if (!id || busy || pending) return;
    const token = `${id}:${review.draft?.revision}`;
    if (loaded.current === token) return;
    if (loaded.current && confirmed?.revision === review.draft?.revision) {
      loaded.current = token;
      return;
    }
    loaded.current = token;
    void actions.refresh().catch(() => undefined);
  }, [actions, review.draft?.id, review.draft?.revision, busy, pending, confirmed?.revision]);
  useEffect(() => {
    if (stepMode) return;
    if (!dirty && confirmed) setValue(confirmed.delivery ?? blankDelivery);
  }, [stepMode, confirmed, dirty]);
  function resetFromServer() {
    clearDraft();
    setDirty(false);
    setExpanded(false);
    reviewActions.deliveryEditing(false);
    setValue(confirmed?.delivery ?? blankDelivery);
    setErrors({});
    setLocalMessage('');
    actions.acknowledge();
    formHeading.current?.focus();
  }
  async function action(run: () => Promise<unknown>) {
    setLocalMessage('');
    try {
      await run();
    } catch {
      requestAnimationFrame(() => summary.current?.focus());
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (locked) return;
    const isGift = value.isGift === true;
    const billingSame = value.billingSameAsDelivery !== false;
    const normalizedBilling =
      !billingSame && value.billingAddress
        ? {
            recipientName: value.billingAddress.recipientName.trim(),
            mobile: canonicalizeBdMobileForDisplay(value.billingAddress.mobile),
            geographyNodeId: value.billingAddress.geographyNodeId || null,
            addressLine1: value.billingAddress.addressLine1.trim(),
            addressLine2: value.billingAddress.addressLine2?.trim() || null,
          }
        : null;
    const normalizedValue: CheckoutDeliveryInput = {
      ...value,
      recipientName: value.recipientName.trim(),
      mobile: canonicalizeBdMobileForDisplay(value.mobile),
      addressLine1: value.addressLine1.trim(),
      addressLine2: value.addressLine2?.trim() || null,
      instructions: value.instructions?.trim() || null,
      isGift,
      giftMessage: isGift ? value.giftMessage?.trim() || null : null,
      hidePricesOnParcel: isGift && value.hidePricesOnParcel === true,
      billingSameAsDelivery: billingSame,
      billingAddress: normalizedBilling,
    };
    const next = validateDelivery(normalizedValue);
    const nextBillingErrors: {
      recipientName?: string;
      mobile?: string;
      addressLine1?: string;
    } = {};
    if (!billingSame) {
      if (!normalizedBilling?.recipientName) {
        nextBillingErrors.recipientName = 'Enter the billing full name.';
      }
      if (!normalizedBilling?.mobile || !isValidBdMobile(normalizedBilling.mobile)) {
        nextBillingErrors.mobile = 'Enter a valid Bangladesh billing mobile number.';
      }
      if (!normalizedBilling?.addressLine1 || normalizedBilling.addressLine1.length < 3) {
        nextBillingErrors.addressLine1 = 'Enter a complete billing address.';
      }
    }
    setValue(normalizedValue);
    setErrors(next);
    setBillingErrors(nextBillingErrors);
    const count = Object.keys(next).length;
    const billingCount = Object.keys(nextBillingErrors).length;
    if (count || billingCount) {
      if (stepMode && (next.recipientName || next.mobile) && onRequireAccountStep) {
        onRequireAccountStep();
        return;
      }
      const totalErrors = count + billingCount;
      setLocalMessage(
        totalErrors === 1
          ? 'Please fix the highlighted field below.'
          : `Please fix the ${totalErrors} highlighted fields below.`,
      );
      if (count) {
        requestAnimationFrame(() => focusFirstDeliveryError('checkout-delivery', next));
      } else {
        requestAnimationFrame(() =>
          scrollToFirstInvalidField([
            nextBillingErrors.recipientName ? 'checkout-billing-name' : null,
            nextBillingErrors.mobile ? 'checkout-billing-mobile' : null,
            nextBillingErrors.addressLine1 ? 'checkout-billing-line1' : null,
          ]),
        );
      }
      return;
    }
    if (
      stepMode &&
      isSavedAndEligible &&
      confirmed?.delivery &&
      sameDeliveryDetails(normalizedValue, confirmed.delivery)
    ) {
      clearDraft();
      setDirty(false);
      setExpanded(false);
      reviewActions.deliveryEditing(false);
      onSaved?.();
      return;
    }
    await action(async () => {
      await actions.save(normalizedValue);
      clearDraft();
      setDirty(false);
      setExpanded(false);
      reviewActions.deliveryEditing(false);
      if (saveToAccount && review.partition !== 'guest') {
        try {
          const recipientKind = normalizedValue.isGift ? 'RECIPIENT' : 'PERSONAL';
          await actions.address({
            ...normalizedValue,
            label: addressLabel.trim().slice(0, 60) || null,
            recipientKind,
            isDefault: recipientKind === 'RECIPIENT' ? false : makeDefault,
          });
          accountReadCache().invalidateKey('addresses');
          accountReadCache().invalidateKey('overview');
          showStorefrontToast({ message: 'Address saved to your account.', icon: 'check' });
        } catch (saveError) {
          // Never mask revoked/changed shopper sessions; stop progression so Checkout re-authenticates.
          if (
            saveError instanceof StorefrontClientApiError &&
            (saveError.status === 401 ||
              saveError.status === 403 ||
              ['OWNER_CHANGED', 'SHOPPER_SCOPE_CHANGED'].includes(saveError.code))
          ) {
            throw saveError;
          }
          const detailMessage =
            saveError instanceof StorefrontClientApiError && saveError.message
              ? saveError.message
              : "Delivery saved for this order, but we couldn't save it to your address book.";
          showStorefrontToast({
            message: detailMessage,
            icon: 'alert',
            tone: 'danger',
          });
        }
        setSaveToAccount(false);
        setAddressLabel('');
        setMakeDefault(false);
      }
      onSaved?.();
    });
  }
  const deliveryRates = useQuery({
    queryKey: ['storefront', 'public', 'checkout-delivery-rates'],
    enabled: !expired && !review.suspended,
    queryFn: ({ signal }) => getCheckoutDeliveryRates(signal),
    staleTime: 30_000,
    gcTime: 60_000,
  });

  if (showCollapsed && confirmed?.delivery) {
    return (
      <section
        aria-labelledby="delivery-heading"
        className="min-w-0 rounded-2xl border border-border-subtle bg-surface-container-lowest p-5 sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <span
              aria-hidden="true"
              className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-primary-fixed/45 text-primary"
            >
              <CheckIcon size={13} strokeWidth="2.75" />
            </span>
            <div className="min-w-0 space-y-1">
              <h2
                id="delivery-heading"
                className="font-serif text-headline-md font-semibold text-on-surface"
              >
                Delivery address
              </h2>
              <p className="text-body-sm font-medium text-on-surface">
                {confirmed.delivery.recipientName} ·{' '}
                <span className="tabular-nums text-on-surface-variant">
                  {confirmed.delivery.mobile}
                </span>
              </p>
              <p className="break-words text-body-sm text-on-surface-variant">
                {confirmed.delivery.addressLine1}
                {confirmed.delivery.addressLine2 ? `, ${confirmed.delivery.addressLine2}` : ''} ·{' '}
                {deliveryAreaLabel(confirmed.delivery.geographyNodeId)}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="shrink-0 rounded-full text-primary"
            disabled={expired || busy}
            onClick={() => {
              setExpanded(true);
              reviewActions.deliveryEditing(true);
            }}
          >
            Edit
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="delivery-heading"
      className={`relative min-w-0 space-y-5 overflow-hidden rounded-2xl border border-border-subtle bg-surface-container-lowest p-4 sm:p-7 ${
        stepMode ? transitionClass : ''
      }`}
    >
      <TopProgressActivity
        active={projection.phase === 'loading' || projection.phase === 'saving'}
        activeLabel={
          projection.phase === 'saving'
            ? 'Saving your delivery details…'
            : 'Loading your delivery details…'
        }
        doneLabel="Delivery details updated."
      />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <h2
            id="delivery-heading"
            className={
              stepMode
                ? 'font-serif text-[1.625rem] leading-[1.18] font-semibold tracking-[-0.015em] text-on-surface sm:text-[1.875rem]'
                : 'font-serif text-headline-lg-mobile font-semibold text-on-surface sm:text-headline-lg'
            }
          >
            {stepMode ? 'Delivery address' : '1. Contact & delivery'}
          </h2>
          <p className="text-body-sm text-on-surface-variant">
            {stepMode
              ? 'Choose your area and tell us where to bring your parcel.'
              : 'Where should we deliver your order? Guest checkout is welcome.'}
          </p>
        </div>
        {!stepMode && isSavedAndEligible && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="rounded-full"
            disabled={busy || pending}
            onClick={resetFromServer}
          >
            Cancel
          </Button>
        )}
      </header>
      {(projection.issue || localMessage) && (
        <div ref={summary} tabIndex={-1} className="outline-none">
          <Notice variant="danger" role="alert">
            {localMessage || projection.issue?.message}
          </Notice>
        </div>
      )}
      {pending && projection.phase === 'unknown' && (
        <Notice variant="warning" title="Save awaiting confirmation">
          <p>
            The result is uncertain. Retry the same request before making another change.
          </p>
          <Button
            className="mt-3 rounded-full"
            size="sm"
            variant="outline"
            disabled={busy || clock < (projection.issue?.retryAt ?? 0)}
            onClick={() =>
              void action(async () => {
                const kind = projection.pending?.kind;
                await actions.retry();
                if (kind === 'delivery') {
                  clearDraft();
                  setDirty(false);
                  setExpanded(false);
                  reviewActions.deliveryEditing(false);
                  onSaved?.();
                }
              })
            }
          >
            {clock < (projection.issue?.retryAt ?? 0)
              ? `Wait ${Math.max(1, Math.ceil(((projection.issue?.retryAt ?? 0) - clock) / 1000))}s`
              : 'Retry save'}
          </Button>
        </Notice>
      )}
      {conflict && (
        <Notice variant="warning" title="Your delivery details changed">
          {!projection.conflictReady && (
            <p>
              The latest details could not be loaded yet. Check them before choosing how to
              continue.
            </p>
          )}
          {confirmed?.delivery ? (
            <div className="break-words">
              <p>
                {confirmed.delivery.recipientName} · {confirmed.delivery.mobile}
              </p>
              <p>{confirmed.delivery.addressLine1}</p>
            </div>
          ) : (
            <p>No address is currently saved.</p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              className="rounded-full"
              variant="outline"
              disabled={!projection.conflictReady}
              onClick={resetFromServer}
            >
              Use latest saved
            </Button>
            <Button
              size="sm"
              className="rounded-full"
              variant="outline"
              disabled={!projection.conflictReady}
              onClick={() => {
                actions.acknowledge();
                formHeading.current?.focus();
              }}
            >
              Keep my edits
            </Button>
          </div>
          {!projection.conflictReady && (
            <Button
              size="sm"
              className="mt-2 rounded-full"
              variant="outline"
              onClick={() => void action(actions.refresh)}
            >
              Reload latest
            </Button>
          )}
        </Notice>
      )}
      {expired && (
        <Notice variant="warning" title="Checkout session expired">
          Return to your bag to start a fresh checkout.
        </Notice>
      )}
      {!pending && projection.phase === 'error' && (
        <Button
          className="rounded-full"
          size="sm"
          variant="outline"
          disabled={busy || clock < (projection.issue?.retryAt ?? 0)}
          onClick={() => void action(actions.refresh)}
        >
          {clock < (projection.issue?.retryAt ?? 0)
            ? `Wait ${Math.max(1, Math.ceil(((projection.issue?.retryAt ?? 0) - clock) / 1000))}s`
            : 'Retry loading address'}
        </Button>
      )}
      {confirmed?.savedAddress && confirmed.savedAddress.status !== 'CURRENT' && (
        <Notice
          variant="warning"
          title={
            confirmed.savedAddress.status === 'REMOVED'
              ? 'Selected saved address was removed'
              : 'Selected saved address changed'
          }
        >
          Your entered details are still preserved below. Confirm or update them to continue.
        </Notice>
      )}
      {confirmed?.eligibility && confirmed.eligibility.status !== 'ELIGIBLE' && !dirty && (
        <Notice
          variant="warning"
          title={
            confirmed.eligibility.status === 'UNSUPPORTED_AREA'
              ? 'Delivery not available in this area'
              : 'Delivery is currently unavailable'
          }
        >
          Please choose another delivery area or contact our support team.
        </Notice>
      )}
      {confirmed?.configurationChanged &&
        confirmed.eligibility?.status === 'ELIGIBLE' &&
        !dirty && (
          <Notice variant="warning" title="Delivery rates updated">
            <p>Please recheck your delivery address to continue with the latest rate.</p>
            {confirmed.savedAddress?.status !== 'CHANGED' &&
              confirmed.savedAddress?.status !== 'REMOVED' && (
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-3 rounded-full"
                  disabled={locked || dirty}
                  onClick={() =>
                    void action(async () => {
                      await actions.revalidate();
                      onSaved?.();
                    })
                  }
                >
                  Recheck address
                </Button>
              )}
          </Notice>
        )}
      {review.partition !== 'guest' && projection.addressesLoaded && projection.addresses.length > 0 && (() => {
        const isGift = value.isGift === true;
        const recipientAddresses = projection.addresses.filter(
          (address) => address.recipientKind === 'RECIPIENT',
        );
        const visibleAddresses = isGift ? recipientAddresses : projection.addresses;
        if (isGift && recipientAddresses.length === 0) {
          return (
            <Notice variant="info">
              No saved gift recipient addresses yet. Enter the recipient&rsquo;s address below (your
              personal home address is kept separate).
            </Notice>
          );
        }
        return (
          <SavedAddresses
            successKey={projection.addressOutcomeKey}
            selectedId={confirmed?.savedAddress?.id ?? null}
            items={visibleAddresses}
            nextOffset={isGift ? null : projection.nextOffset}
            busy={locked}
            actions={actions}
            onSelected={() => {
              clearDraft();
              setDirty(false);
              setExpanded(false);
              reviewActions.deliveryEditing(false);
              setErrors({});
              setLocalMessage('');
              onSaved?.();
            }}
          />
        );
      })()}
      <div className={review.partition !== 'guest' && projection.addressesLoaded && projection.addresses.length > 0 ? 'border-t border-border-subtle pt-5' : ''}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          {review.partition !== 'guest' && projection.addressesLoaded && projection.addresses.length > 0 ? (
            <h3
              ref={formHeading}
              tabIndex={-1}
              className="font-serif text-headline-md font-semibold text-on-surface outline-none"
            >
              Or enter a new address
            </h3>
          ) : (
            <h3 ref={formHeading} tabIndex={-1} className="sr-only">
              Delivery address
            </h3>
          )}
          {dirty && (
            <p role="status" className="text-caption font-medium text-warning-foreground">
              Unsaved changes
            </p>
          )}
        </div>
        <form id="checkout-delivery-form" onSubmit={submit} noValidate className="space-y-5">
          <DeliveryFields
            prefix="checkout-delivery"
            value={value}
            errors={errors}
            showDeliveryEstimate
            isGift={value.isGift === true}
            mode={stepMode ? 'delivery-only' : 'full'}
            deliveryRates={deliveryRates.data}
            disabled={busy || pending || expired}
            onChange={(next) => {
              const remaining = clearChangedDeliveryErrors(value, next, errors);
              draftWriterRef.current?.schedule(cacheKey, next);
              setValue(next);
              setDirty(true);
              reviewActions.deliveryEditing(true);
              setErrors(remaining);
              if (!Object.keys(remaining).length && localMessage) setLocalMessage('');
            }}
            onFieldBlur={(field, nextValue) => {
              const raw = nextValue[field];
              if (typeof raw === 'string' && !raw.trim() && !errors[field]) return;
              const error = validateDeliveryField(field, nextValue);
              setErrors((prev) => {
                if (!error && !prev[field]) return prev;
                const updated = { ...prev };
                if (error) updated[field] = error;
                else delete updated[field];
                return updated;
              });
            }}
          />
          {value.isGift && (
            <div className="space-y-3 rounded-2xl border border-primary/25 bg-primary-subtle/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-body-sm font-semibold text-on-surface">Gift options</p>
                <span className="text-caption tabular-nums text-on-surface-variant">
                  {[...(value.giftMessage ?? '')].length}/300
                </span>
              </div>
              <Field
                id="checkout-gift-message"
                label="Gift message"
                optional
                description="Printed on a card inside the parcel."
              >
                <Textarea
                  disabled={locked}
                  id="checkout-gift-message"
                  maxLength={300}
                  placeholder="Write a warm note for the recipient…"
                  rows={3}
                  sizeVariant="compact"
                  value={value.giftMessage ?? ''}
                  onChange={(event) => {
                    const next = { ...value, giftMessage: event.target.value };
                    draftWriterRef.current?.schedule(cacheKey, next);
                    setValue(next);
                    setDirty(true);
                  }}
                />
              </Field>
              <Checkbox
                checked={value.hidePricesOnParcel !== false}
                disabled={locked}
                id="checkout-hide-prices-parcel"
                label="Hide prices on the parcel"
                description="We'll include a price-free gift packing slip and email the receipt only to you."
                onChange={(event) => {
                  const next = { ...value, hidePricesOnParcel: event.target.checked };
                  draftWriterRef.current?.schedule(cacheKey, next);
                  setValue(next);
                  setDirty(true);
                }}
              />
            </div>
          )}
          <div className="space-y-3 rounded-2xl border border-border-subtle bg-surface-container-low/55 px-4 py-3">
              <Checkbox
                checked={value.billingSameAsDelivery !== false}
                disabled={locked}
                id="checkout-billing-same"
                label="Billing address same as delivery address"
                onChange={(event) => {
                  const same = event.target.checked;
                  const next: CheckoutDeliveryInput = {
                    ...value,
                    billingSameAsDelivery: same,
                    billingAddress: same ? null : (value.billingAddress ?? blankBilling),
                  };
                  draftWriterRef.current?.schedule(cacheKey, next);
                  setValue(next);
                  setBillingErrors({});
                  if (same) setLocalMessage('');
                  setDirty(true);
                }}
              />
              {value.billingSameAsDelivery === false && (
                <div className="space-y-3 border-t border-border-subtle pt-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field
                      error={billingErrors.recipientName}
                      id="checkout-billing-name"
                      label="Billing full name"
                      required
                    >
                      <Input
                        aria-required="true"
                        disabled={locked}
                        id="checkout-billing-name"
                        maxLength={120}
                        placeholder="Buyer or company name"
                        sizeVariant="md"
                        value={value.billingAddress?.recipientName ?? ''}
                        onChange={(event) => {
                          const next = {
                            ...value,
                            billingAddress: {
                              ...(value.billingAddress ?? blankBilling),
                              recipientName: event.target.value,
                            },
                          };
                          draftWriterRef.current?.schedule(cacheKey, next);
                          setValue(next);
                          if (billingErrors.recipientName) {
                            setBillingErrors((prev) => {
                              const updated = { ...prev };
                              delete updated.recipientName;
                              return updated;
                            });
                          }
                          setDirty(true);
                        }}
                      />
                    </Field>
                    <Field
                      error={billingErrors.mobile}
                      id="checkout-billing-mobile"
                      label="Billing mobile"
                      required
                    >
                      <PhoneInput
                        aria-required="true"
                        disabled={locked}
                        id="checkout-billing-mobile"
                        name="billingMobile"
                        sizeVariant="md"
                        value={value.billingAddress?.mobile ?? ''}
                        onValueChange={(local) => {
                          const next = {
                            ...value,
                            billingAddress: {
                              ...(value.billingAddress ?? blankBilling),
                              mobile: local,
                            },
                          };
                          draftWriterRef.current?.schedule(cacheKey, next);
                          setValue(next);
                          if (billingErrors.mobile) {
                            setBillingErrors((prev) => {
                              const updated = { ...prev };
                              delete updated.mobile;
                              return updated;
                            });
                          }
                          setDirty(true);
                        }}
                      />
                    </Field>
                  </div>
                  <Field
                    error={billingErrors.addressLine1}
                    id="checkout-billing-line1"
                    label="Billing address"
                    required
                  >
                    <Textarea
                      aria-required="true"
                      disabled={locked}
                      id="checkout-billing-line1"
                      maxLength={500}
                      placeholder="House, road, apartment or office address"
                      rows={2}
                      sizeVariant="compact"
                      value={value.billingAddress?.addressLine1 ?? ''}
                      onChange={(event) => {
                        const next = {
                          ...value,
                          billingAddress: {
                            ...(value.billingAddress ?? blankBilling),
                            addressLine1: event.target.value,
                          },
                        };
                        draftWriterRef.current?.schedule(cacheKey, next);
                        setValue(next);
                        if (billingErrors.addressLine1) {
                          setBillingErrors((prev) => {
                            const updated = { ...prev };
                            delete updated.addressLine1;
                            return updated;
                          });
                        }
                        setDirty(true);
                      }}
                    />
                  </Field>
                  <Field id="checkout-billing-line2" label="Apartment or suite" optional>
                    <Input
                      disabled={locked}
                      id="checkout-billing-line2"
                      maxLength={300}
                      placeholder="e.g. Level 4, Suite B"
                      sizeVariant="md"
                      value={value.billingAddress?.addressLine2 ?? ''}
                      onChange={(event) => {
                        const next = {
                          ...value,
                          billingAddress: {
                            ...(value.billingAddress ?? blankBilling),
                            addressLine2: event.target.value,
                          },
                        };
                        draftWriterRef.current?.schedule(cacheKey, next);
                        setValue(next);
                        setDirty(true);
                      }}
                    />
                  </Field>
                </div>
              )}
          </div>
          {review.partition !== 'guest' && stepMode && (dirty || !confirmed?.savedAddress) && (
            <div className="space-y-3 rounded-2xl border border-border-subtle bg-surface-container-low/55 px-4 py-3">
              <Checkbox
                checked={saveToAccount}
                disabled={locked}
                id="checkout-save-address-to-account"
                label={
                  value.isGift
                    ? 'Save this recipient address to my account'
                    : 'Save this address to my account'
                }
                description={
                  value.isGift
                    ? 'Saved separately as a gift recipient (never replaces your home address).'
                    : 'Reuse it for faster checkout next time.'
                }
                onChange={(event) => {
                  const checked = event.target.checked;
                  setSaveToAccount(checked);
                  if (!checked) {
                    setAddressLabel('');
                    setMakeDefault(false);
                  }
                }}
              />
              {saveToAccount && (
                <div className="space-y-3 border-t border-border-subtle pt-3 pl-8">
                  <Field
                    id="checkout-save-address-label"
                    label="Address label"
                    optional
                  >
                    <Input
                      disabled={locked}
                      id="checkout-save-address-label"
                      maxLength={60}
                      placeholder={value.isGift ? "e.g. Mom's House, Nadia" : 'e.g. Home, Office'}
                      sizeVariant="md"
                      value={addressLabel}
                      onChange={(event) => setAddressLabel(event.target.value)}
                    />
                  </Field>
                  {!value.isGift && (
                    <Checkbox
                      checked={makeDefault}
                      disabled={locked}
                      id="checkout-save-address-default"
                      label="Set as my default address"
                      onChange={(event) => setMakeDefault(event.target.checked)}
                    />
                  )}
                </div>
              )}
            </div>
          )}
          {stepMode ? (
            <CheckoutStepFooter
              {...(onBack ? { onBack } : {})}
              backDisabled={busy || pending}
              hidePrimaryOnMobile={hidePrimaryOnMobile}
              primary={
                <Button
                  className="min-h-12 w-full rounded-full px-8 sm:w-auto"
                  type="submit"
                  size="lg"
                  disabled={locked}
                  loading={projection.phase === 'saving'}
                  loadingLabel="Saving address"
                >
                  Continue to payment
                </Button>
              }
            />
          ) : (
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <Button
                className="min-h-12 w-full rounded-full px-8 sm:w-auto"
                type="submit"
                size="lg"
                disabled={locked}
                loading={projection.phase === 'saving'}
                loadingLabel="Saving address"
              >
                Save &amp; continue
              </Button>
              {dirty && (
                <Button
                  className="rounded-full"
                  size="sm"
                  variant="ghost"
                  disabled={busy || pending}
                  onClick={resetFromServer}
                >
                  Discard changes
                </Button>
              )}
            </div>
          )}
        </form>
      </div>
    </section>
  );
}
